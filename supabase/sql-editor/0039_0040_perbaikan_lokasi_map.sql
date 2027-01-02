-- PERBAIKAN LOKASI DAN MAP - GABUNGAN MIGRASI 0039 + 0040
-- Buka file ini, salin seluruh isinya, tempel ke Supabase SQL Editor, lalu Run.
-- Prasyarat: migrasi aplikasi hingga 0038 sudah diterapkan.
-- Jalankan sekali. Jangan jalankan ulang 0039/0040 terpisah setelah file ini sukses.
-- Seluruh perubahan dalam satu transaksi: jika gagal, tidak ada bagian yang tersimpan.
-- File ini tidak men-deploy Edge Functions, frontend, atau APK.

begin;

do $location_preflight$
begin
 if to_regclass('public.driver_location_sessions') is not null
    or exists(select 1 from information_schema.columns where table_schema='public' and table_name='drivers' and column_name='location_updated_at') then
   raise exception 'Migrasi 0039/0040 sudah atau sebagian sudah diterapkan. Jangan jalankan paket ini ulang; periksa migrasi yang sudah terpasang.';
 end if;
 if to_regclass('public.push_jobs') is null
    or to_regprocedure('public.can_manage_merchant_branch(uuid)') is null
    or to_regprocedure('public.notify_driver_revalidation()') is null then
   raise exception 'Prasyarat belum lengkap. Terapkan migrasi aplikasi 0032 sampai 0038 terlebih dahulu.';
 end if;
 if to_regprocedure('cron.schedule(text,text,text)') is null
    or to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
   raise exception 'Supabase Cron atau Realtime belum siap. Lengkapi prasyarat migrasi sebelum menjalankan paket ini.';
 end if;
end;
$location_preflight$;

-- ============================================================================
-- 0039_location_integrity.sql
-- ============================================================================
-- Koordinat, kesegaran GPS, alamat atomik, dan kuota geocoding.
create or replace function public.valid_coordinates(p_lat double precision,p_lng double precision)
returns boolean language sql immutable as $$
 select coalesce(p_lat between -90 and 90 and p_lng between -180 and 180,false);
$$;
alter table public.drivers add column location_updated_at timestamptz, add column location_accuracy_m double precision;

alter table public.merchant_branches add constraint branches_coordinates_valid check(public.valid_coordinates(lat,lng)) not valid;



create function public.guard_location_coordinates()
returns trigger language plpgsql set search_path=public as $$
begin
 if tg_table_name='orders' then
  if tg_op='INSERT' or (new.pickup_lat,new.pickup_lng,new.dropoff_lat,new.dropoff_lng) is distinct from (old.pickup_lat,old.pickup_lng,old.dropoff_lat,old.dropoff_lng) then
   if not public.valid_coordinates(new.pickup_lat,new.pickup_lng) or not public.valid_coordinates(new.dropoff_lat,new.dropoff_lng) then raise exception 'Koordinat pesanan tidak valid.'; end if;
  end if;
 else
  if tg_op='INSERT' or (new.lat,new.lng) is distinct from (old.lat,old.lng) or new.is_default then
   if not public.valid_coordinates(new.lat,new.lng) then raise exception 'Titik alamat tidak valid. Pilih ulang pin peta.'; end if;
  end if;
 end if;
 return new;
end;
$$;
create trigger orders_coordinates_guard before insert or update on public.orders for each row execute function public.guard_location_coordinates();
create trigger addresses_coordinates_guard before insert or update on public.saved_addresses for each row execute function public.guard_location_coordinates();
-- Tidak menebak koordinat data lama; data salah tetap perlu diperbaiki pemilik/admin.
with ranked as (select id,row_number() over(partition by user_id order by id) n from public.saved_addresses where is_default)
update public.saved_addresses a set is_default=false from ranked r where r.id=a.id and r.n>1;
create unique index saved_addresses_one_default on public.saved_addresses(user_id) where is_default;
revoke insert,update,delete on public.saved_addresses from anon,authenticated;

create or replace function public.save_my_address(p_id uuid,p_label text,p_address text,p_landmark text,p_lat double precision,p_lng double precision,p_default boolean default false)
returns public.saved_addresses language plpgsql security definer set search_path=public as $$
declare v_user uuid:=auth.uid(); v_result public.saved_addresses; v_default boolean;
begin
 perform 1 from public.profiles where id=v_user and not is_blocked and deleted_at is null for update;
 if not found then raise exception 'Silakan masuk dengan akun aktif.'; end if;
 if nullif(trim(p_label),'') is null or nullif(trim(p_address),'') is null or not public.valid_coordinates(p_lat,p_lng) then raise exception 'Label, alamat, dan titik peta wajib valid.'; end if;
 if p_id is not null and not exists(select 1 from saved_addresses where id=p_id and user_id=v_user) then raise exception 'Alamat tidak dapat diakses.'; end if;
 v_default:=coalesce(p_default,false) or not exists(select 1 from saved_addresses where user_id=v_user and is_default and public.valid_coordinates(lat,lng) and id is distinct from p_id);
 if v_default then update saved_addresses set is_default=false where user_id=v_user and is_default; end if;
 insert into saved_addresses(id,user_id,label,address_text,landmark,lat,lng,is_default)
 values(coalesce(p_id,gen_random_uuid()),v_user,trim(p_label),trim(p_address),nullif(trim(p_landmark),''),p_lat,p_lng,v_default)
 on conflict(id) do update set label=excluded.label,address_text=excluded.address_text,landmark=excluded.landmark,lat=excluded.lat,lng=excluded.lng,is_default=excluded.is_default
 returning * into v_result;
 return v_result;
end;
$$;
create or replace function public.set_my_default_address(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 perform 1 from profiles where id=auth.uid() and not is_blocked and deleted_at is null for update;
 if not found then raise exception 'Akun tidak aktif.'; end if;
 if not exists(select 1 from saved_addresses where id=p_id and user_id=auth.uid() and public.valid_coordinates(lat,lng)) then raise exception 'Alamat tidak dapat diakses atau titiknya tidak valid.'; end if;
 update saved_addresses set is_default=false where user_id=auth.uid() and is_default;
 update saved_addresses set is_default=true where id=p_id and user_id=auth.uid();
end;
$$;
create or replace function public.delete_my_address(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_default boolean;
begin
 perform 1 from profiles where id=auth.uid() and not is_blocked and deleted_at is null for update;
 if not found then raise exception 'Akun tidak aktif.'; end if;
 delete from saved_addresses where id=p_id and user_id=auth.uid() returning is_default into v_default;
 if not found then raise exception 'Alamat tidak ditemukan.'; end if;
 if v_default then update saved_addresses set is_default=true where id=(select id from saved_addresses where user_id=auth.uid() and public.valid_coordinates(lat,lng) order by id limit 1); end if;
end;
$$;
revoke all on function public.save_my_address(uuid,text,text,text,double precision,double precision,boolean), public.set_my_default_address(uuid),public.delete_my_address(uuid) from public,anon;
grant execute on function public.save_my_address(uuid,text,text,text,double precision,double precision,boolean), public.set_my_default_address(uuid),public.delete_my_address(uuid) to authenticated;

create or replace function public.stamp_driver_location()
returns trigger language plpgsql set search_path=public as $$
begin
 if (new.current_lat is not null or new.current_lng is not null) and not public.valid_coordinates(new.current_lat,new.current_lng) and (tg_op='INSERT' or (new.current_lat,new.current_lng) is distinct from (old.current_lat,old.current_lng)) then raise exception 'Koordinat GPS tidak valid.'; end if;
 if tg_op='INSERT' or new.location_accuracy_m is distinct from old.location_accuracy_m or new.current_lat is distinct from old.current_lat or new.current_lng is distinct from old.current_lng or new.location_updated_at is distinct from old.location_updated_at then
  if current_user in ('authenticated','anon') then raise exception 'Perbarui lokasi melalui GPS aplikasi.'; end if;
 end if;
 if new.is_online and (tg_op='INSERT' or not old.is_online) and current_user in ('authenticated','anon') then
  if new.location_updated_at is null or new.location_updated_at<clock_timestamp()-interval '2 minutes' or new.location_accuracy_m is null or new.location_accuracy_m>100 then raise exception 'Perbarui GPS yang akurat sebelum Online.'; end if;
 end if;
 return new;
end;
$$;
create trigger drivers_location_guard before insert or update on public.drivers for each row execute function public.stamp_driver_location();
drop function public.update_driver_location(double precision,double precision);
create function public.update_driver_location(p_lat double precision,p_lng double precision,p_accuracy_m double precision default null,p_observed_at timestamptz default null,p_tracking boolean default false)
returns void language plpgsql security definer set search_path=public as $$
declare v_driver uuid; v_order record;
begin
 if not public.valid_coordinates(p_lat,p_lng) or p_accuracy_m is null or not(p_accuracy_m between 0 and 100) or p_observed_at is null or p_observed_at<clock_timestamp()-interval '2 minutes' or p_observed_at>clock_timestamp()+interval '10 seconds' then raise exception 'GPS belum akurat atau sudah kedaluwarsa. Ambil lokasi baru.'; end if;
 if not exists(select 1 from profiles where id=auth.uid() and not is_blocked and deleted_at is null) then raise exception 'Akun tidak aktif.'; end if;
 if p_tracking and not exists(select 1 from drivers d where d.user_id=auth.uid() and (d.is_online or exists(select 1 from orders o where o.driver_id=d.id and o.status in ('pending','cooking','ready','delivering')))) then raise exception 'Pelacakan driver sudah dihentikan.'; end if;
 update drivers set current_lat=p_lat,current_lng=p_lng,location_accuracy_m=p_accuracy_m,location_updated_at=least(p_observed_at,clock_timestamp())
 where user_id=auth.uid() and status='active' and (location_updated_at is null or location_updated_at<=p_observed_at) returning id into v_driver;
 if v_driver is null then
  if exists(select 1 from drivers where user_id=auth.uid() and status='active') then return; end if;
  raise exception 'Driver tidak aktif.';
 end if;
 for v_order in select id from orders where driver_id=v_driver and status in ('cooking','ready','delivering') loop
  begin perform realtime.send(jsonb_build_object('source','gps','ts',extract(epoch from least(p_observed_at,clock_timestamp()))*1000),'driver_location','order-tracking-'||v_order.id,true);
  exception when others then raise warning 'Broadcast lokasi tertunda: %',sqlerrm; end;
 end loop;
end;
$$;
revoke all on function public.update_driver_location(double precision,double precision,double precision,timestamptz,boolean) from public,anon;
grant execute on function public.update_driver_location(double precision,double precision,double precision,timestamptz,boolean) to authenticated;
create or replace function public.get_order_driver_location(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_result jsonb;
begin
 if not exists(select 1 from profiles where id=auth.uid() and not is_blocked and deleted_at is null) then return null; end if;
 select jsonb_build_object('lat',d.current_lat,'lng',d.current_lng,'accuracy',d.location_accuracy_m,'ts',extract(epoch from d.location_updated_at)*1000) into v_result
 from orders o join drivers d on d.id=o.driver_id
 where o.id=p_order_id and (o.customer_id=auth.uid() or public.is_admin_user()) and o.status in ('cooking','ready','delivering')
 and public.valid_coordinates(d.current_lat,d.current_lng) and d.location_updated_at>=now()-interval '2 minutes' and d.location_accuracy_m between 0 and 100;
 return v_result;
end;
$$;
revoke all on function public.get_order_driver_location(uuid) from public,anon;
grant execute on function public.get_order_driver_location(uuid) to authenticated;
create function public.get_my_driver_state()
returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
 if not exists(select 1 from profiles where id=auth.uid() and not is_blocked and deleted_at is null) then raise exception 'Akun tidak aktif.'; end if;
 return(select to_jsonb(d)||jsonb_build_object('has_active_order',exists(select 1 from orders o where o.driver_id=d.id and o.status in ('pending','cooking','ready','delivering'))) from drivers d where user_id=auth.uid());
end;
$$;
revoke all on function public.get_my_driver_state() from public,anon;
grant execute on function public.get_my_driver_state() to authenticated;

create or replace function public.complete_driver_delivery(
  p_order_id uuid,
  p_driver_lat double precision default null,
  p_driver_lng double precision default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_order public.orders;
  v_settings public.platform_settings;
  v_commission_pct numeric := 10;
  v_commission numeric := 0;
  v_app_fee numeric := 0;
  v_max_radius_m integer := 20;
  v_lat double precision;
  v_lng double precision;
  v_distance_m integer;
begin
  if (p_driver_lat is not null or p_driver_lng is not null) and not public.valid_coordinates(p_driver_lat,p_driver_lng) then raise exception 'Koordinat GPS tidak valid.'; end if;
  if not exists(select 1 from profiles where id=auth.uid() and not is_blocked and deleted_at is null) then raise exception 'Akun tidak aktif.'; end if;
  select * into v_driver
  from public.drivers
  where user_id = auth.uid()
  limit 1;

  if v_driver.id is null or v_driver.status<>'active' then
    raise exception 'Data driver tidak ditemukan.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
    and driver_id = v_driver.id
  for update;

  if v_order.id is null then
    raise exception 'Order tidak ditemukan atau bukan milik Anda.';
  end if;

  if v_order.status = 'completed' then
    return v_order;
  end if;

  if v_order.status <> 'delivering' then
    raise exception 'Order harus dalam status diantar sebelum diselesaikan.';
  end if;

  if not public.valid_coordinates(v_order.dropoff_lat,v_order.dropoff_lng) then raise exception 'Titik pengantaran tidak valid. Hubungi admin.'; end if;
  if v_order.payment_status <> 'paid' then
    raise exception 'Konfirmasi pembayaran diterima terlebih dahulu sebelum menyelesaikan order.';
  end if;

  select * into v_settings
  from public.platform_settings
  where id = 1;

  v_commission_pct := coalesce(v_settings.commission_percent, 10);
  v_max_radius_m := coalesce(v_settings.driver_complete_radius_meters, 20);

  -- Validasi radius penyelesaian pengantaran dari titik lokasi pembeli
  if v_max_radius_m > 0
     and v_order.dropoff_lat is not null
     and v_order.dropoff_lng is not null then
    if v_driver.location_updated_at is null or v_driver.location_updated_at<clock_timestamp()-interval '30 seconds' or v_driver.location_accuracy_m is null or v_driver.location_accuracy_m>greatest(50,v_max_radius_m) then raise exception 'Ambil GPS baru yang akurat untuk menyelesaikan pengantaran.'; end if;
    -- Radius memakai sampel terakhir yang sudah dicatat RPC GPS, bukan parameter bebas.
    v_lat := v_driver.current_lat;
    v_lng := v_driver.current_lng;

    if not public.valid_coordinates(v_lat,v_lng) then
      raise exception 'Lokasi GPS Anda belum terdeteksi. Aktifkan GPS untuk menyelesaikan pesanan.';
    end if;

    v_distance_m := round(
      public.haversine_km(v_lat, v_lng, v_order.dropoff_lat, v_order.dropoff_lng) * 1000.0
    )::integer;

    if v_distance_m > v_max_radius_m then
      raise exception 'Anda masih berjarak % meter dari lokasi pembeli. Dekati hingga radius maksimal % meter untuk menyelesaikan pesanan.',
        v_distance_m, v_max_radius_m;
    end if;

    -- Perbarui posisi terakhir driver dengan koordinat saat tiba
    update public.drivers
    set current_lat = v_lat,
        current_lng = v_lng
    where id = v_driver.id;
  end if;

  v_commission := round(coalesce(v_order.delivery_fee, 0) * v_commission_pct / 100.0);

  -- app_fee hanya dipotong untuk COD: driver memegang uang tunai platform.
  if v_order.payment_method = 'cod' then
    v_app_fee := coalesce(v_order.app_fee, 0);
  end if;

  update public.orders
  set status = 'completed',
      completed_at = now()
  where id = p_order_id
  returning * into v_order;

  if v_commission > 0 then
    update public.drivers
    set wallet_balance = wallet_balance - v_commission
    where id = v_driver.id;

    insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
    values (
      v_driver.id,
      v_order.id,
      'commission_cut',
      -v_commission,
      'Potongan Komisi (' || v_commission_pct || '%) Order ' || v_order.order_code
    );
  end if;

  if v_app_fee > 0 then
    update public.drivers
    set wallet_balance = wallet_balance - v_app_fee
    where id = v_driver.id;

    insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
    values (
      v_driver.id,
      v_order.id,
      'app_fee_cut',
      -v_app_fee,
      'Potongan Biaya Layanan Order ' || v_order.order_code
    );
  end if;

  return v_order;
end;
$$;

grant execute on function public.complete_driver_delivery(uuid, double precision, double precision) to authenticated;

revoke all on function public.complete_driver_delivery(uuid,double precision,double precision) from public,anon;

create or replace function public.dispatch_order_to_next_driver(p_order_id uuid)
returns public.order_offers language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders; v_branch public.merchant_branches; v_settings public.platform_settings;
  v_offer public.order_offers; v_driver_id uuid; v_expired record;
begin
  select * into v_order from public.orders where id = p_order_id for update skip locked;
  if v_order.id is null or v_order.driver_id is not null or v_order.status not in ('cooking','ready') then return null; end if;
  for v_expired in select id from public.order_offers where order_id = p_order_id
    and status = 'offered' and expires_at <= clock_timestamp()
  loop perform public.resolve_driver_offer(v_expired.id, 'expire'); end loop;
  select * into v_offer from public.order_offers where order_id = p_order_id and status = 'offered';
  if v_offer.id is not null then return v_offer; end if;
  select * into v_settings from public.platform_settings where id = 1;
  select * into v_branch from public.merchant_branches where id = v_order.branch_id;
  select d.id into v_driver_id from public.drivers d join public.profiles p on p.id = d.user_id
  left join public.order_offers previous on previous.order_id = p_order_id and previous.driver_id = d.id
  where public.valid_coordinates(d.current_lat,d.current_lng) and d.location_updated_at>=clock_timestamp()-interval '2 minutes' and d.location_accuracy_m between 0 and 100 and d.status = 'active' and d.is_online and not p.is_blocked and p.deleted_at is null
    and (d.cooldown_until is null or d.cooldown_until <= clock_timestamp())
    and d.wallet_balance >= coalesce(v_settings.driver_min_deposit, 0)
    and not exists (select 1 from public.orders o where o.driver_id = d.id and o.status in ('pending','cooking','ready','delivering'))
    and not exists (select 1 from public.order_offers f where f.driver_id = d.id and f.status = 'offered')
    and (previous.id is null or (previous.status in ('rejected','expired')
      and coalesce(previous.responded_at, previous.expires_at) <= clock_timestamp() - interval '10 seconds'))
  order by (previous.id is not null),
    case when public.haversine_km(d.current_lat,d.current_lng,v_branch.lat,v_branch.lng) <= 2 then 0
         when public.haversine_km(d.current_lat,d.current_lng,v_branch.lat,v_branch.lng) <= 5 then 1
         when public.haversine_km(d.current_lat,d.current_lng,v_branch.lat,v_branch.lng) <= 10 then 2 else 3 end,
    case when d.daily_reject_date = current_date then d.daily_reject_count else 0 end,
    (select count(*) from public.orders done where done.driver_id = d.id and done.status = 'completed'
      and done.completed_at >= date_trunc('day', now())),
    d.last_order_at nulls first,
    public.haversine_km(d.current_lat,d.current_lng,v_branch.lat,v_branch.lng), d.id
  limit 1 for update of d skip locked;
  if v_driver_id is null then return null; end if;
  insert into public.order_offers(order_id,driver_id,status,offered_at,expires_at,responded_at)
  values (p_order_id,v_driver_id,'offered',clock_timestamp(),
    clock_timestamp() + make_interval(secs => greatest(10,least(120,v_settings.offer_timeout_seconds))),null)
  on conflict (order_id,driver_id) do update set status = excluded.status,
    offered_at = excluded.offered_at, expires_at = excluded.expires_at, responded_at = null
  returning * into v_offer;
  return v_offer;
end;
$$;

-- Kuota bersama atomik; penghitung dan cache tidak dapat diakses publik.
create table public.geocode_usage(scope text not null,subject text not null,period timestamptz not null,hits integer not null,primary key(scope,subject,period));
alter table public.geocode_usage enable row level security;
revoke all on public.geocode_usage from anon,authenticated;
create function public.reserve_geocode_request(p_kind text)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid();v_period timestamptz;v_user_limit int;v_global_limit int;v_hits int;
begin
 if not exists(select 1 from profiles where id=v_uid and not is_blocked and deleted_at is null) then raise exception 'Akun tidak aktif.'; end if;
 if p_kind='google' then v_period:=date_trunc('day',now());v_user_limit:=10;v_global_limit:=100;
 elsif p_kind in ('search','reverse') then v_period:=date_trunc('minute',now());v_user_limit:=20;v_global_limit:=200;
 else raise exception 'Jenis pencarian tidak valid.'; end if;
 perform pg_advisory_xact_lock(hashtext('geocode-'||p_kind));
 insert into geocode_usage values(p_kind,v_uid::text,v_period,1) on conflict(scope,subject,period) do update set hits=geocode_usage.hits+1 where geocode_usage.hits<v_user_limit returning hits into v_hits;
 if v_hits is null then return false; end if;
 v_hits:=null;
 insert into geocode_usage values(p_kind,'global',v_period,1) on conflict(scope,subject,period) do update set hits=geocode_usage.hits+1 where geocode_usage.hits<v_global_limit returning hits into v_hits;
 return v_hits is not null;
end;
$$;
revoke all on function public.reserve_geocode_request(text) from public,anon;
grant execute on function public.reserve_geocode_request(text) to authenticated;
select cron.schedule('cleanup-geocode-usage','0 3 * * *',$cron$delete from public.geocode_usage where period<now()-interval '2 days'$cron$);
create or replace function public.notify_driver_revalidation()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid; v_wallet boolean := false;
begin
  if tg_table_name = 'drivers' then
    if tg_op = 'UPDATE' and (to_jsonb(new) - array['current_lat','current_lng','location_updated_at','location_accuracy_m'])
      is not distinct from (to_jsonb(old) - array['current_lat','current_lng','location_updated_at','location_accuracy_m']) then return new; end if;
    v_uid := new.user_id;
    v_wallet := tg_op = 'UPDATE' and new.wallet_balance is distinct from old.wallet_balance;
    perform realtime.send(jsonb_build_object('source','drivers'),'driver_changed','driver-state-' || v_uid::text,true);
  else
    if tg_op = 'DELETE' then
      select user_id into v_uid from public.drivers where id = old.driver_id;
    else
      select user_id into v_uid from public.drivers where id = new.driver_id;
    end if;
    v_wallet := true;
  end if;
  if v_wallet and v_uid is not null then
    perform realtime.send(jsonb_build_object('source',tg_table_name),'wallet_changed','driver-wallet-' || v_uid::text,true);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
exception when others then
  -- Realtime yang gagal tidak boleh menggagalkan pendaftaran atau transaksi saldo.
  raise warning 'Sinyal driver tertunda pada %: %',tg_table_name,sqlerrm;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create or replace function public.get_available_driver_count()
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_min_deposit numeric := 0;
  v_count integer := 0;
begin
  select coalesce(driver_min_deposit, 0)
  into v_min_deposit
  from public.platform_settings
  where id = 1;

  select count(*)::integer
  into v_count
  from public.drivers d
  join public.profiles p on p.id = d.user_id
  where public.valid_coordinates(d.current_lat,d.current_lng) and d.location_updated_at>=now()-interval '2 minutes' and d.location_accuracy_m between 0 and 100 and d.status = 'active'
    and d.is_online = true
    and coalesce(d.wallet_balance, 0) >= v_min_deposit
    and coalesce(p.is_blocked, false) = false
    and p.deleted_at is null;

  return coalesce(v_count, 0);
end;
$$;
create or replace function public.create_customer_order(
  p_branch_id uuid,
  p_dropoff_address text,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision,
  p_customer_note text default null,
  p_payment_method text default 'cod',
  p_promo_id uuid default null,
  p_items jsonb default '[]'::jsonb,
  p_recipient_name text default null,
  p_recipient_phone text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles;
  v_branch public.merchant_branches;
  v_settings public.platform_settings;
  v_item jsonb;
  v_menu public.menus;
  v_qty int;
  v_extra numeric;
  v_unit_price numeric;
  v_subtotal numeric := 0;
  v_price_map jsonb := '{}'::jsonb;
  v_item_index integer := 0;
  v_distance_km numeric := 1;
  v_delivery_fee numeric := 5000;
  v_app_fee numeric := 0;
  v_discount numeric := 0;
  v_total numeric := 0;
  v_promo public.merchant_promos;
  v_order_code text;
  v_order public.orders;
  v_attempt int := 0;
  v_recipient_name text;
  v_recipient_phone text;
begin
  if v_user_id is null then
    raise exception 'Silakan masuk terlebih dahulu untuk membuat pesanan.';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_user_id;

  if v_profile.id is null or coalesce(v_profile.is_blocked, false) then
    raise exception 'Akun Anda sedang dibatasi. Hubungi admin.';
  end if;

  if v_profile.deleted_at is not null then
    raise exception 'Akun sudah dihapus.';
  end if;

  if p_payment_method not in ('cod', 'qris') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;

  if not public.valid_coordinates(p_dropoff_lat,p_dropoff_lng) then
    raise exception 'Lokasi pengantaran tidak valid. Pilih titik pada peta.';
  end if;

  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'Keranjang belanja masih kosong.';
  end if;

  select * into v_branch
  from public.merchant_branches
  where id = p_branch_id and is_active = true;

  if v_branch.id is null then
    raise exception 'Cabang warung tidak ditemukan.';
  end if;

  if not v_branch.is_open then
    raise exception 'Maaf, cabang warung sedang tutup.';
  end if;

  select * into v_settings
  from public.platform_settings
  where id = 1;

  if p_payment_method = 'cod' and v_settings.enable_cod = false then
    raise exception 'Pembayaran tunai (COD) sedang dinonaktifkan.';
  end if;

  if p_payment_method = 'qris' and v_settings.enable_qris = false then
    raise exception 'Pembayaran QRIS sedang dinonaktifkan.';
  end if;

  v_recipient_name := coalesce(
    nullif(trim(coalesce(p_recipient_name, '')), ''),
    nullif(trim(coalesce(v_profile.full_name, '')), ''),
    'Pelanggan'
  );
  v_recipient_phone := coalesce(
    nullif(trim(coalesce(p_recipient_phone, '')), ''),
    nullif(trim(coalesce(v_profile.phone, '')), '')
  );

  -- Hitung subtotal dari harga menu resmi + validasi opsi tambahan
  v_item_index := 0;
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_item_index := v_item_index + 1;
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_qty <= 0 then
      raise exception 'Jumlah item harus minimal 1.';
    end if;
    if v_qty > 99 then
      raise exception 'Jumlah item per menu maksimal 99.';
    end if;

    select * into v_menu
    from public.menus
    where id = (v_item->>'menu_id')::uuid
      and branch_id = p_branch_id
      and is_available = true for share;

    if v_menu.id is null then
      raise exception 'Salah satu menu sudah habis atau tidak tersedia.';
    end if;

    -- Tolak juga katalog lama yang belum tersentuh trigger validasi 0037.
    if v_menu.price::text in ('NaN','Infinity','-Infinity') or v_menu.price < 0
      or v_menu.price <> trunc(v_menu.price) then
      raise exception 'Harga menu tidak valid. Hubungi warung untuk memperbarui menu.';
    end if;

    if v_menu.options is not null and jsonb_array_length(v_menu.options) > 0 then
      select coalesce(sum(coalesce((o.value->>'add_price')::numeric, 0)), 0)
      into v_extra
      from jsonb_array_elements(v_menu.options) o
      where (o.value->>'name') = coalesce(v_item->'selected_options'->>'spice_level', '');
    else
      v_extra := coalesce((v_item->'selected_options'->>'extra_price')::numeric, 0);
      if v_extra not in (0, 2000) then
        raise exception 'Data opsi menu tidak valid. Muat ulang halaman menu lalu coba lagi.';
      end if;
    end if;

    if v_extra::text in ('NaN','Infinity','-Infinity') or v_extra < 0 or v_extra <> trunc(v_extra) then
      raise exception 'Harga opsi menu tidak valid. Hubungi warung untuk memperbarui menu.';
    end if;
    v_unit_price := v_menu.price + greatest(0, coalesce(v_extra, 0));
    v_subtotal := v_subtotal + (v_unit_price * v_qty);
    v_price_map := v_price_map || jsonb_build_object(v_item_index::text, v_unit_price);
  end loop;

  -- Jarak haversine (km)
  v_distance_km := round((
    6371 * acos(
      least(1.0, greatest(-1.0,
        cos(radians(v_branch.lat)) * cos(radians(p_dropoff_lat)) *
        cos(radians(p_dropoff_lng) - radians(v_branch.lng)) +
        sin(radians(v_branch.lat)) * sin(radians(p_dropoff_lat))
      ))
    )
  )::numeric, 1);

  if v_distance_km < 0.2 then
    v_distance_km := 0.5;
  end if;

  if coalesce(v_settings.max_driver_radius_km, 0) > 0
     and v_distance_km > v_settings.max_driver_radius_km then
    raise exception 'Alamat pengantaran berada di luar area layanan.';
  end if;

  v_delivery_fee := coalesce(v_settings.base_delivery_fee, 5000) +
    greatest(0, ceil(v_distance_km - coalesce(v_settings.base_distance_km, 2))) *
    coalesce(v_settings.per_km_fee, 2500);

  -- Biaya layanan dihitung dari persentase ongkos kirim
  v_app_fee := round(v_delivery_fee * coalesce(v_settings.app_fee_percent, 10) / 100.0);

  -- Promo: bila dikirim tapi tidak valid/tidak memenuhi syarat, TOLAK
  if p_promo_id is not null then
    select * into v_promo
    from public.merchant_promos
    where id = p_promo_id
      and branch_id = p_branch_id
      and is_active = true;

    if v_promo.id is null then
      raise exception 'Promo tidak valid atau sudah tidak aktif. Muat ulang halaman checkout.';
    end if;

    if v_promo.discount_value::text in ('NaN','Infinity','-Infinity') or v_promo.discount_value < 0
      or v_promo.min_order_amount::text in ('NaN','Infinity','-Infinity') or v_promo.min_order_amount < 0
      or v_promo.min_order_amount <> trunc(v_promo.min_order_amount)
      or (v_promo.discount_type='percent' and v_promo.discount_value>100)
      or (v_promo.discount_type='fixed' and v_promo.discount_value<>trunc(v_promo.discount_value)) then
      raise exception 'Promo tidak valid. Hubungi warung untuk memperbarui promo.';
    end if;

    if v_subtotal < v_promo.min_order_amount then
      raise exception 'Total belanja belum memenuhi syarat minimum promo.';
    end if;

    if v_promo.discount_type = 'percent' then
      v_discount := round(v_subtotal * v_promo.discount_value / 100.0);
    else
      v_discount := v_promo.discount_value;
    end if;
    v_discount := least(v_discount, v_subtotal);
  end if;

  v_total := greatest(0, v_subtotal + v_delivery_fee + v_app_fee - v_discount);

  -- Kode order unik dengan retry (anti collision)
  loop
    v_order_code := '#RK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));
    begin
      insert into public.orders (
        order_code, service_type, customer_id, branch_id, status,
        pickup_address, pickup_lat, pickup_lng,
        dropoff_address, dropoff_lat, dropoff_lng,
        recipient_name, recipient_phone,
        customer_note, distance_km, subtotal_amount, delivery_fee,
        app_fee, discount_amount, total_amount, payment_method, payment_status
      )
      values (
        v_order_code, 'food', v_user_id, p_branch_id, 'pending',
        v_branch.address_text, v_branch.lat, v_branch.lng,
        p_dropoff_address, p_dropoff_lat, p_dropoff_lng,
        v_recipient_name, v_recipient_phone,
        nullif(trim(coalesce(p_customer_note, '')), ''),
        v_distance_km, v_subtotal, v_delivery_fee,
        v_app_fee, v_discount, v_total, p_payment_method, 'unpaid'
      )
      returning * into v_order;
      exit;
    exception
      when unique_violation then
        v_attempt := v_attempt + 1;
        if v_attempt >= 5 then
          raise exception 'Gagal membuat kode pesanan. Silakan coba lagi.';
        end if;
    end;
  end loop;

  -- Snapshot item memakai harga yang sudah divalidasi di loop pertama
  v_item_index := 0;
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_item_index := v_item_index + 1;
    v_qty := (v_item->>'quantity')::int;
    select * into v_menu
    from public.menus
    where id = (v_item->>'menu_id')::uuid;

    if v_menu.id is null then
      raise exception 'Menu tidak ditemukan. Silakan coba lagi.';
    end if;

    v_unit_price := coalesce((v_price_map->>(v_item_index::text))::numeric, v_menu.price);

    insert into public.order_items (
      order_id, menu_id, menu_name_snapshot, unit_price_snapshot,
      quantity, selected_options, item_note
    )
    values (
      v_order.id, v_menu.id, v_menu.name, v_unit_price, v_qty,
      v_item->'selected_options',
      nullif(trim(coalesce(v_item->>'item_note', '')), '')
    );
  end loop;

  return v_order;
end;
$$;

grant execute on function public.create_customer_order(
  uuid, text, double precision, double precision, text, text, uuid, jsonb, text, text
) to authenticated;


select cron.schedule('cleanup-geocode-cache','30 3 * * *',$cron$delete from public.geocode_cache where created_at<now()-interval '30 days'$cron$);

-- ============================================================================
-- 0040_native_location_sessions.sql
-- ============================================================================
-- Native GPS memakai izin khusus GPS, bukan refresh token akun.
create table public.driver_location_sessions (
  driver_id uuid primary key references public.drivers(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null
);
alter table public.driver_location_sessions enable row level security;
revoke all on public.driver_location_sessions from anon,authenticated;

create function public.start_native_location_session()
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_driver uuid;v_token text:=gen_random_uuid()::text||gen_random_uuid()::text;v_until timestamptz:=now()+interval '8 hours';
begin
 select d.id into v_driver from drivers d join profiles p on p.id=d.user_id
 where d.user_id=auth.uid() and d.status='active' and not p.is_blocked and p.deleted_at is null
 and (d.is_online or exists(select 1 from orders o where o.driver_id=d.id and o.status in ('pending','cooking','ready','delivering')));
 if v_driver is null then raise exception 'Pelacakan hanya tersedia saat Online atau mengantar.'; end if;
 insert into driver_location_sessions values(v_driver,sha256(convert_to(v_token,'UTF8')),v_until)
 on conflict(driver_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
 return jsonb_build_object('token',v_token,'expires_at',v_until);
end;
$$;
create function public.end_native_location_session(p_token text default null)
returns void language sql security definer set search_path=public as $$
 delete from driver_location_sessions s using drivers d where s.driver_id=d.id and d.user_id=auth.uid()
 and (p_token is null or s.token_hash=sha256(convert_to(p_token,'UTF8')));
$$;
revoke all on function public.start_native_location_session(),public.end_native_location_session(text) from public,anon;
grant execute on function public.start_native_location_session(),public.end_native_location_session(text) to authenticated;

create function public.publish_native_driver_location(p_token text,p_lat double precision,p_lng double precision,p_accuracy_m double precision,p_observed_at timestamptz)
returns void language plpgsql security definer set search_path=public as $$
declare v_driver uuid;v_order record;
begin
 if length(p_token)>200 or not public.valid_coordinates(p_lat,p_lng) or p_accuracy_m is null or not(p_accuracy_m between 0 and 100) or p_observed_at is null or p_observed_at<clock_timestamp()-interval '2 minutes' or p_observed_at>clock_timestamp()+interval '10 seconds' then raise exception 'Sampel GPS tidak valid.'; end if;
 select d.id into v_driver from driver_location_sessions s join drivers d on d.id=s.driver_id join profiles p on p.id=d.user_id
 where s.token_hash=sha256(convert_to(p_token,'UTF8')) and s.expires_at>clock_timestamp()
 and d.status='active' and not p.is_blocked and p.deleted_at is null
 and (d.is_online or exists(select 1 from orders o where o.driver_id=d.id and o.status in ('pending','cooking','ready','delivering')))
 for update of s;
 if v_driver is null then raise exception 'Izin pelacakan sudah berakhir.'; end if;
 update drivers set current_lat=p_lat,current_lng=p_lng,location_accuracy_m=p_accuracy_m,location_updated_at=least(p_observed_at,clock_timestamp())
 where id=v_driver and (location_updated_at is null or location_updated_at<=p_observed_at);
 if not found then return; end if;
 for v_order in select id from orders where driver_id=v_driver and status in ('cooking','ready','delivering') loop
  begin perform realtime.send(jsonb_build_object('source','gps','ts',extract(epoch from least(p_observed_at,clock_timestamp()))*1000),'driver_location','order-tracking-'||v_order.id,true);
  exception when others then raise warning 'Broadcast GPS tertunda: %',sqlerrm; end;
 end loop;
end;
$$;
revoke all on function public.publish_native_driver_location(text,double precision,double precision,double precision,timestamptz) from public,anon,authenticated;
grant execute on function public.publish_native_driver_location(text,double precision,double precision,double precision,timestamptz) to service_role;
select cron.schedule('cleanup-native-location-sessions','15 * * * *',$cron$delete from public.driver_location_sessions where expires_at<now()$cron$);

commit;

select 'Berhasil: migrasi lokasi 0039 dan 0040 sudah diterapkan.' as status;
