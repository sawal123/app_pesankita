-- PAKET LENGKAP PERBAIKAN APLIKASI 0032-0040
-- Salin SELURUH file ini ke Supabase SQL Editor, lalu klik Run.
-- Untuk skema dasar aplikasi yang telah memakai migrasi 0001-0031.
-- Melengkapi prasyarat dan menerapkan perbaikan lokasi sampai 0040.
-- Objek yang sudah ada dipertahankan; definisi fungsi/policy/trigger diperbarui
-- berurutan agar versi akhirnya tetap versi terbaru. Saldo/order tidak dihapus.
-- Paket juga dapat dipakai jika sebagian migrasi 0032-0040 sudah diterapkan.
-- Satu transaksi: bila ada error, seluruh perubahan paket dibatalkan.
-- Deploy Edge Functions, frontend dan APK dilakukan terpisah.

begin;
select pg_advisory_xact_lock(hashtext('kitapesan-sql-editor-0032-0040'));

do $kp_base_check$
declare v_name text; v_missing text[] := array[]::text[];
begin
 foreach v_name in array array['profiles','drivers','orders','order_items','merchant_branches','merchants','merchant_promos','merchant_categories','driver_wallet_logs','driver_topup_requests','driver_withdraw_requests','payment_methods','platform_settings','order_offers','internal_push_config','geocode_cache'] loop
  if to_regclass('public.'||v_name) is null then v_missing:=array_append(v_missing,v_name); end if;
 end loop;
 if cardinality(v_missing)>0 then
  raise exception 'Skema dasar aplikasi (0001-0031) belum lengkap. Tabel yang belum ada: %',array_to_string(v_missing,', ');
 end if;
 if to_regprocedure('public.is_admin_user()') is null or to_regprocedure('public.profile_is_deleted(uuid)') is null then
  raise exception 'Fungsi keamanan skema dasar belum lengkap. Terapkan migrasi dasar aplikasi sampai 0031.';
 end if;
 if exists(select 1 from public.orders where driver_id is not null and status in ('pending','cooking','ready','delivering') group by driver_id having count(*)>1) then
  raise exception 'Ada driver dengan lebih dari satu pesanan aktif. Selesaikan konflik penugasan melalui admin terlebih dahulu; paket tidak membatalkan pesanan otomatis.';
 end if;
end;
$kp_base_check$;

-- ============================================================================
-- 0032_order_authorization_and_tracking.sql
-- ============================================================================
-- Production hardening: akses RPC, state machine, dan broadcast lokasi privat.
-- Migrasi lama sengaja tidak diubah.
revoke all on function public.anonymize_customer_orders(uuid) from public, anon, authenticated;
grant execute on function public.anonymize_customer_orders(uuid) to service_role;

create or replace function public.cancel_customer_order(p_order_id uuid, p_reason text default null)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is null and not is_blocked
  ) then
    raise exception 'Silakan masuk dengan akun yang aktif.';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or v_order.customer_id is distinct from auth.uid() then
    raise exception 'Pesanan tidak ditemukan atau tidak dapat diakses.';
  end if;
  if v_order.status <> 'pending' then
    raise exception 'Pesanan hanya dapat dibatalkan sebelum diterima warung.';
  end if;
  update public.orders set status = 'cancelled',
    cancel_reason = coalesce(nullif(trim(p_reason), ''), 'Dibatalkan oleh Pelanggan')
  where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;
revoke all on function public.cancel_customer_order(uuid, text) from public, anon;
grant execute on function public.cancel_customer_order(uuid, text) to authenticated;

-- Semua mutasi order oleh aplikasi wajib melalui RPC, termasuk akun admin.
revoke update on public.orders from public, anon, authenticated;
drop policy if exists "Drivers can update assigned orders" on public.orders;
drop policy if exists "Merchants can update branch orders" on public.orders;
drop policy if exists "Admins can update orders" on public.orders;

create or replace function public.enforce_order_transition()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and not exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is null and not is_blocked
  ) then raise exception 'Akun tidak aktif.'; end if;
  if new.status is distinct from old.status then
    if not (
      (old.status = 'pending' and new.status in ('cooking', 'cancelled')) or
      (old.status = 'cooking' and new.status in ('ready', 'cancelled')) or
      (old.status = 'ready' and new.status in ('delivering', 'cancelled')) or
      (old.status = 'delivering' and new.status in ('completed', 'cancelled'))
    ) then
      raise exception 'Perubahan status pesanan dari % ke % tidak diizinkan.', old.status, new.status;
    end if;
    if new.status in ('delivering', 'completed') and new.driver_id is null then
      raise exception 'Pesanan harus memiliki driver terlebih dahulu.';
    end if;
    if new.status = 'completed' and new.payment_status <> 'paid' then
      raise exception 'Pembayaran harus dikonfirmasi sebelum pesanan selesai.';
    end if;
    if new.status in ('delivering','completed') and not public.is_admin_user() and not exists (
      select 1 from public.drivers where id = new.driver_id and user_id = auth.uid() and status = 'active'
    ) and auth.uid() is not null then raise exception 'Driver tidak aktif.'; end if;
  end if;
  if old.status in ('completed', 'cancelled') and new.driver_id is distinct from old.driver_id then
    raise exception 'Driver pesanan yang sudah ditutup tidak dapat diubah.';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_transition_guard on public.orders;
create trigger orders_transition_guard before update on public.orders
for each row execute function public.enforce_order_transition();

create or replace function public.update_merchant_order_status(
  p_order_id uuid, p_status text, p_cancel_reason text default null
)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is null and not is_blocked
  ) then raise exception 'Silakan masuk dengan akun yang aktif.'; end if;
  if p_status is null or p_status not in ('cooking', 'ready', 'cancelled') then
    raise exception 'Status pesanan tidak valid.';
  end if;
  select o.* into v_order from public.orders o
  join public.merchant_branches b on b.id = o.branch_id
  join public.merchants m on m.id = b.merchant_id
  where o.id = p_order_id and m.owner_id = auth.uid()
  for update of o;
  if v_order.id is null then raise exception 'Pesanan tidak ditemukan atau tidak dapat diakses.'; end if;
  if v_order.status = p_status then return v_order; end if;
  if not ((v_order.status = 'pending' and p_status in ('cooking', 'cancelled')) or
          (v_order.status = 'cooking' and p_status = 'ready')) then
    raise exception 'Pesanan tidak dapat diubah pada status saat ini.';
  end if;
  update public.orders set status = p_status,
    cancel_reason = case when p_status = 'cancelled'
      then coalesce(nullif(trim(p_cancel_reason), ''), 'Dibatalkan oleh warung') else cancel_reason end
  where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;
revoke all on function public.update_merchant_order_status(uuid, text, text) from public, anon;
grant execute on function public.update_merchant_order_status(uuid, text, text) to authenticated;

create or replace function public.start_driver_delivery(p_order_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is null and not is_blocked
  ) then raise exception 'Silakan masuk dengan akun yang aktif.'; end if;
  select o.* into v_order from public.orders o join public.drivers d on d.id = o.driver_id
  where o.id = p_order_id and d.user_id = auth.uid() and d.status = 'active'
  for update of o;
  if v_order.id is null then raise exception 'Pesanan tidak ditemukan atau tidak dapat diakses.'; end if;
  if v_order.status = 'delivering' then return v_order; end if;
  if v_order.status <> 'ready' then raise exception 'Tunggu warung menyiapkan pesanan terlebih dahulu.'; end if;
  update public.orders set status = 'delivering' where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;
revoke all on function public.start_driver_delivery(uuid) from public, anon;
grant execute on function public.start_driver_delivery(uuid) to authenticated;

-- Fail closed jika data lama memiliki penugasan ganda; jangan otomatis membatalkan transaksi.
create unique index if not exists orders_one_active_per_driver on public.orders(driver_id)
where driver_id is not null and status in ('pending', 'cooking', 'ready', 'delivering');

-- Otorisasi diperiksa saat JOIN dan pengiriman broadcast oleh Realtime.
create or replace function public.can_access_order_tracking(p_topic text, p_write boolean default false)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.orders o
    join public.drivers d on d.id = o.driver_id
    join public.profiles viewer on viewer.id = auth.uid()
    where 'order-tracking-' || o.id::text = p_topic
      and o.status in ('cooking', 'ready', 'delivering')
      and viewer.deleted_at is null and not viewer.is_blocked
      and not p_write
      and (o.customer_id = auth.uid() or public.is_admin_user())
  );
$$;
revoke all on function public.can_access_order_tracking(text, boolean) from public, anon;
grant execute on function public.can_access_order_tracking(text, boolean) to authenticated;
drop policy if exists "Order parties receive private tracking" on realtime.messages;
create policy "Order parties receive private tracking" on realtime.messages
for select to authenticated using (
  extension = 'broadcast' and public.can_access_order_tracking((select realtime.topic()), false)
);
-- Tidak ada INSERT policy untuk klien. Publikasi lokasi dilakukan oleh RPC agar
-- izin menulis tidak bergantung pada cache otorisasi WebSocket ketika driver diganti.
create or replace function public.update_driver_location(p_lat double precision,p_lng double precision)
returns void language plpgsql security definer set search_path = public as $$
declare v_driver_id uuid; v_order record;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then raise exception 'Akun tidak aktif.'; end if;
  if p_lat is null or p_lng is null or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'Koordinat GPS tidak valid.';
  end if;
  update public.drivers set current_lat = p_lat,current_lng = p_lng
  where user_id = auth.uid() and status = 'active' returning id into v_driver_id;
  if v_driver_id is null then raise exception 'Driver tidak aktif.'; end if;
  for v_order in select id from public.orders where driver_id = v_driver_id and status in ('cooking','ready','delivering')
  loop
    begin
      perform realtime.send(jsonb_build_object('lat',p_lat,'lng',p_lng,
        'ts',floor(extract(epoch from clock_timestamp()) * 1000)),
        'driver_location','order-tracking-' || v_order.id::text,true);
    exception when others then
      -- Posisi tersimpan tetap bisa diambil melalui RPC polling yang terotorisasi.
      raise warning 'Broadcast lokasi tertunda untuk order %: %',v_order.id,sqlerrm;
    end;
  end loop;
end;
$$;
revoke all on function public.update_driver_location(double precision,double precision) from public,anon;
grant execute on function public.update_driver_location(double precision,double precision) to authenticated;

-- ============================================================================
-- 0033_reliable_driver_dispatch.sql
-- ============================================================================
-- Antrean berjalan di server; browser tidak lagi menjadi scheduler.
create extension if not exists pg_cron with schema pg_catalog;

-- Bersihkan lease kedaluwarsa; konflik tawaran aktif lama memerlukan rekonsiliasi manual.
update public.order_offers set status = 'expired', responded_at = clock_timestamp()
where status = 'offered' and expires_at <= clock_timestamp();
update public.order_offers f
set status = case when f.driver_id = o.driver_id then 'accepted' else 'expired' end,
    responded_at = clock_timestamp()
from public.orders o where o.id = f.order_id and f.status = 'offered'
  and (o.driver_id is not null or o.status in ('completed','cancelled'));
create unique index if not exists order_offers_one_per_order on public.order_offers(order_id) where status = 'offered';
create unique index if not exists order_offers_one_per_driver on public.order_offers(driver_id) where status = 'offered';

create table if not exists public.push_jobs (
  id uuid primary key default gen_random_uuid(),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 hour',
  lease_token uuid,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
alter table public.push_jobs enable row level security;
revoke all on public.push_jobs from public, anon, authenticated;
grant all on public.push_jobs to service_role;
create index if not exists push_jobs_pending_idx on public.push_jobs(available_at) where status in ('pending', 'processing');

create or replace function public.notify_order_push_events()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status
     and new.driver_id is not distinct from old.driver_id then return new; end if;
  insert into public.push_jobs(payload) values (jsonb_build_object(
    'event', case when tg_op = 'INSERT' then 'order_created' else 'order_updated' end,
    'order_id', new.id, 'order_code', new.order_code, 'status', new.status,
    'old_status', case when tg_op = 'UPDATE' then old.status else null end,
    'branch_id', new.branch_id, 'customer_id', new.customer_id, 'driver_id', new.driver_id,
    'old_driver_id', case when tg_op = 'UPDATE' then old.driver_id else null end
  ));
  return new;
end;
$$;

create or replace function public.notify_driver_offer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'offered' and (tg_op = 'INSERT' or new.offered_at is distinct from old.offered_at) then
    insert into public.push_jobs(payload, expires_at) values (
      jsonb_build_object('event', 'offer_created', 'offer_id', new.id,
        'offered_at', new.offered_at, 'order_id', new.order_id, 'driver_id', new.driver_id),
      new.expires_at
    );
  end if;
  return new;
end;
$$;
drop trigger if exists order_offers_push_trigger on public.order_offers;
create trigger order_offers_push_trigger after insert or update on public.order_offers
for each row execute function public.notify_driver_offer();

-- Helper internal. Urutan penguncian selalu order -> driver -> offer.
create or replace function public.resolve_driver_offer(p_offer_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_offer public.order_offers; v_order public.orders; v_driver public.drivers;
  v_settings public.platform_settings; v_others integer; v_consecutive integer; v_daily integer;
  v_offline boolean := false; v_until timestamptz; v_reason text;
begin
  if p_action is null or p_action not in ('reject', 'expire') then raise exception 'Aksi tidak valid.'; end if;
  select * into v_offer from public.order_offers where id = p_offer_id;
  if v_offer.id is null then raise exception 'Tawaran tidak ditemukan.'; end if;
  select * into v_order from public.orders where id = v_offer.order_id for update;
  select * into v_driver from public.drivers where id = v_offer.driver_id for update;
  select * into v_offer from public.order_offers where id = p_offer_id for update;
  if v_offer.status <> 'offered' then
    return jsonb_build_object('accepted', v_offer.status = 'accepted', 'already_handled', true,
      'auto_offline', false, 'cooldown_until', v_driver.cooldown_until);
  end if;
  if p_action = 'expire' and v_offer.expires_at > clock_timestamp() then
    raise exception 'Waktu tawaran belum habis.';
  end if;
  update public.order_offers set status = case when p_action = 'reject' then 'rejected' else 'expired' end,
    responded_at = clock_timestamp() where id = p_offer_id;
  -- Jangan menghukum driver untuk order yang sudah dibatalkan/ditugaskan admin.
  if v_order.driver_id is not null or v_order.status not in ('cooking', 'ready') then
    return jsonb_build_object('accepted', false, 'auto_offline', false, 'cooldown_until', v_driver.cooldown_until);
  end if;
  select * into v_settings from public.platform_settings where id = 1;
  select count(*) into v_others from public.drivers d join public.profiles p on p.id = d.user_id
  where d.id <> v_driver.id and d.status = 'active' and d.is_online
    and (d.cooldown_until is null or d.cooldown_until <= clock_timestamp())
    and d.wallet_balance >= coalesce(v_settings.driver_min_deposit, 0)
    and not p.is_blocked and p.deleted_at is null
    and not exists (select 1 from public.orders o where o.driver_id = d.id and o.status in ('pending','cooking','ready','delivering'));
  v_consecutive := v_driver.consecutive_rejects + 1;
  v_daily := case when v_driver.daily_reject_date = current_date then v_driver.daily_reject_count + 1 else 1 end;
  v_offline := v_others = 0 or v_consecutive >= greatest(1, v_settings.max_consecutive_rejects);
  if v_offline then
    v_until := clock_timestamp() + make_interval(mins => greatest(1, v_settings.reject_cooldown_minutes));
    v_reason := 'Tawaran dilewatkan/ditolak. Status Offline sementara sampai masa jeda berakhir.';
    v_consecutive := 0;
  end if;
  update public.drivers set consecutive_rejects = v_consecutive, daily_reject_count = v_daily,
    daily_reject_date = current_date, is_online = case when v_offline then false else is_online end,
    cooldown_until = case when v_offline then v_until else cooldown_until end where id = v_driver.id;
  return jsonb_build_object('accepted', false, 'auto_offline', v_offline,
    'cooldown_until', case when v_offline then v_until else v_driver.cooldown_until end,
    'consecutive_rejects', v_consecutive, 'daily_reject_count', v_daily, 'reason', v_reason);
end;
$$;
revoke all on function public.resolve_driver_offer(uuid, text) from public, anon, authenticated;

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
  where d.status = 'active' and d.is_online and not p.is_blocked and p.deleted_at is null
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
revoke all on function public.dispatch_order_to_next_driver(uuid) from public, anon, authenticated;

create or replace function public.claim_driver_order(p_order_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders; v_driver public.drivers; v_offer public.order_offers; v_min numeric;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then
    raise exception 'Silakan masuk dengan akun yang aktif.';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  select * into v_driver from public.drivers where user_id = auth.uid() for update;
  if v_driver.id is null or v_driver.status <> 'active' or not v_driver.is_online
     or v_driver.cooldown_until > clock_timestamp() then raise exception 'Driver belum siap menerima pesanan.'; end if;
  if v_order.id is null then raise exception 'Pesanan tidak ditemukan.'; end if;
  if v_order.driver_id = v_driver.id and v_order.status in ('cooking','ready','delivering') then return v_order; end if;
  if v_order.driver_id is not null or v_order.status not in ('cooking','ready') then
    raise exception 'Pesanan sudah tidak tersedia.';
  end if;
  if exists (select 1 from public.orders where driver_id = v_driver.id
    and status in ('pending','cooking','ready','delivering')) then raise exception 'Selesaikan pesanan aktif terlebih dahulu.'; end if;
  select driver_min_deposit into v_min from public.platform_settings where id = 1;
  if v_driver.wallet_balance < coalesce(v_min,0) then raise exception 'Saldo deposit tidak mencukupi.'; end if;
  select * into v_offer from public.order_offers where order_id = p_order_id
    and driver_id = v_driver.id and status = 'offered' for update;
  if v_offer.id is null or v_offer.expires_at <= clock_timestamp() then
    raise exception 'Tawaran tidak tersedia atau waktunya sudah habis.';
  end if;
  update public.orders set driver_id = v_driver.id where id = p_order_id returning * into v_order;
  update public.order_offers set status = 'accepted',responded_at = clock_timestamp() where id = v_offer.id;
  update public.drivers set last_order_at = clock_timestamp(),consecutive_rejects = 0 where id = v_driver.id;
  return v_order;
end;
$$;
revoke all on function public.claim_driver_order(uuid) from public, anon;
grant execute on function public.claim_driver_order(uuid) to authenticated;

create or replace function public.respond_driver_offer(p_offer_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_offer public.order_offers; v_order public.orders; v_result jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then raise exception 'Akun tidak aktif.'; end if;
  if p_action is null or p_action not in ('accept','reject','expire') then raise exception 'Aksi tidak valid.'; end if;
  select f.* into v_offer from public.order_offers f join public.drivers d on d.id = f.driver_id
  where f.id = p_offer_id and d.user_id = auth.uid() and d.status = 'active';
  if v_offer.id is null then raise exception 'Tawaran tidak ditemukan.'; end if;
  if p_action = 'accept' then
    v_order := public.claim_driver_order(v_offer.order_id);
    return jsonb_build_object('accepted',true,'order_id',v_order.id,'auto_offline',false,'cooldown_until',null);
  end if;
  v_result := public.resolve_driver_offer(p_offer_id,p_action);
  perform public.dispatch_order_to_next_driver(v_offer.order_id);
  return v_result;
end;
$$;
revoke all on function public.respond_driver_offer(uuid,text) from public, anon;
grant execute on function public.respond_driver_offer(uuid,text) to authenticated;

-- Penugasan admin atau penutupan order harus membebaskan semua lease tawaran.
create or replace function public.close_obsolete_order_offers()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.driver_id is not null or new.status in ('completed','cancelled') then
    update public.order_offers set status = case when driver_id = new.driver_id then 'accepted' else 'expired' end,
      responded_at = clock_timestamp() where order_id = new.id and status = 'offered';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_close_offers on public.orders;
create trigger orders_close_offers after update of driver_id,status on public.orders
for each row execute function public.close_obsolete_order_offers();

create or replace function public.claim_push_job(p_job_id uuid)
returns public.push_jobs language plpgsql security definer set search_path = public as $$
declare v_job public.push_jobs;
begin
  update public.push_jobs set status = 'processing', attempts = attempts + 1,
    lease_token = gen_random_uuid(), locked_until = clock_timestamp() + interval '45 seconds'
  where id = p_job_id and expires_at > clock_timestamp() and attempts < 8
    and available_at <= clock_timestamp()
    and (status = 'pending' or (status = 'processing' and locked_until <= clock_timestamp()))
  returning * into v_job;
  return v_job;
end;
$$;
create or replace function public.finish_push_job(p_job_id uuid,p_lease_token uuid,p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.push_jobs set
    status = case when p_error is null then 'sent' when attempts >= 8 or expires_at <= clock_timestamp() then 'failed' else 'pending' end,
    last_error = left(p_error,1000), locked_until = null, lease_token = null,
    available_at = clock_timestamp() + make_interval(secs => least(300,power(2,attempts)::integer))
  where id = p_job_id and status = 'processing' and lease_token = p_lease_token;
end;
$$;
revoke all on function public.claim_push_job(uuid) from public,anon,authenticated;
revoke all on function public.finish_push_job(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_push_job(uuid) to service_role;
grant execute on function public.finish_push_job(uuid,uuid,text) to service_role;

create or replace function public.run_dispatch_maintenance()
returns void language plpgsql security definer set search_path = public,extensions as $$
declare v_order record; v_job record; v_config public.internal_push_config;
begin
  if not pg_try_advisory_xact_lock(70332026) then return; end if;
  for v_order in select id from public.orders where driver_id is null and status in ('cooking','ready')
    order by created_at limit 100 for update skip locked
  loop perform public.dispatch_order_to_next_driver(v_order.id); end loop;
  update public.push_jobs set status = 'failed',last_error = coalesce(last_error,'Notifikasi kedaluwarsa.')
  where status in ('pending','processing') and (expires_at <= clock_timestamp() or attempts >= 8)
    and (locked_until is null or locked_until <= clock_timestamp());
  select * into v_config from public.internal_push_config where id = 1;
  if nullif(v_config.edge_function_url,'') is null or nullif(v_config.push_webhook_secret,'') is null then return; end if;
  for v_job in select id from public.push_jobs where available_at <= clock_timestamp()
    and expires_at > clock_timestamp() and (status = 'pending' or (status = 'processing' and locked_until <= clock_timestamp()))
    order by created_at limit 50
  loop
    begin
      perform net.http_post(url := v_config.edge_function_url,
        headers := jsonb_build_object('Content-Type','application/json','x-push-secret',v_config.push_webhook_secret),
        body := jsonb_build_object('job_id',v_job.id));
    exception when others then
      -- Kegagalan transport push tidak boleh me-rollback rotasi antrean driver.
      raise warning 'Push transport tertunda untuk job %: %',v_job.id,sqlerrm;
    end;
  end loop;
end;
$$;
revoke all on function public.run_dispatch_maintenance() from public,anon,authenticated;
grant execute on function public.run_dispatch_maintenance() to service_role;
-- Polling klien hanya membaca tawaran. Expiry dan sanksi sepenuhnya ditangani server.
create or replace function public.get_my_active_order_offers()
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(row_to_json(t)), '[]'::json) from (
    select f.id as offer_id,f.order_id,f.driver_id,f.status as offer_status,f.offered_at,f.expires_at,
      now() as server_now,
      jsonb_build_object('id',o.id,'order_code',o.order_code,'status',o.status,
        'pickup_address',o.pickup_address,'dropoff_address',o.dropoff_address,
        'delivery_fee',o.delivery_fee,'distance_km',o.distance_km,'total_amount',o.total_amount,
        'payment_method',o.payment_method,'created_at',o.created_at,
        'branch',jsonb_build_object('branch_name',b.branch_name,'address_text',b.address_text,
          'lat',b.lat,'lng',b.lng,'phone_wa',b.phone_wa,'merchants',jsonb_build_object('name',m.name))) as "order"
    from public.order_offers f join public.drivers d on d.id = f.driver_id
    join public.profiles p on p.id = d.user_id join public.orders o on o.id = f.order_id
    left join public.merchant_branches b on b.id = o.branch_id left join public.merchants m on m.id = b.merchant_id
    where d.user_id = auth.uid() and d.status = 'active' and d.is_online
      and not p.is_blocked and p.deleted_at is null and f.status = 'offered' and f.expires_at > now()
      and o.driver_id is null and o.status in ('cooking','ready') order by f.offered_at
  ) t;
$$;
revoke all on function public.get_my_active_order_offers() from public,anon;
grant execute on function public.get_my_active_order_offers() to authenticated;
select cron.schedule('kitapesan-dispatch-maintenance','5 seconds','select public.run_dispatch_maintenance()');

-- ============================================================================
-- 0034_midtrans_durable_payments.sql
-- ============================================================================
-- Catat intent sebelum memanggil provider, lalu rekonsiliasi melalui status API.
alter table public.driver_topup_requests
  add column if not exists request_key uuid,
  add column if not exists provider_status text,
  add column if not exists provider_transaction_id text,
  add column if not exists provider_error text,
  add column if not exists reconciliation_after timestamptz not null default now(),
  add column if not exists reconciliation_attempts integer not null default 0;
create unique index if not exists driver_topup_idempotency_key on public.driver_topup_requests(driver_id,request_key)
where request_key is not null;

drop policy if exists "Drivers create own topup requests" on public.driver_topup_requests;
drop policy if exists "Drivers create manual topup requests" on public.driver_topup_requests;
create policy "Drivers create manual topup requests" on public.driver_topup_requests
for insert to authenticated with check (
  driver_id in (select id from public.drivers where user_id = auth.uid())
  and status = 'pending' and provider_order_id is null and request_key is null
  and provider_status is null and provider_transaction_id is null and payment_url is null
  and reviewed_by is null and reviewed_at is null and review_note is null
  and fee_amount = 0 and (total_payable is null or total_payable = amount)
  and (payment_method_id is null or exists (
    select 1 from public.payment_methods m where m.id = payment_method_id and m.provider = 'manual' and m.is_active
  ))
);

create or replace function public.begin_midtrans_topup(
  p_user_id uuid,p_method_id uuid,p_amount numeric,p_request_key uuid,p_note text default null
)
returns public.driver_topup_requests language plpgsql security definer set search_path = public as $$
declare v_driver public.drivers; v_method public.payment_methods; v_req public.driver_topup_requests; v_fee numeric;
begin
  if p_request_key is null or p_amount is null or p_amount <= 0 or p_amount <> trunc(p_amount) then
    raise exception 'Data top-up tidak valid.';
  end if;
  select d.* into v_driver from public.drivers d join public.profiles p on p.id = d.user_id
  where d.user_id = p_user_id and not p.is_blocked and p.deleted_at is null for update of d;
  if v_driver.id is null then raise exception 'Akun driver tidak aktif.'; end if;
  select * into v_req from public.driver_topup_requests where driver_id = v_driver.id and request_key = p_request_key;
  if v_req.id is not null then
    if v_req.amount <> p_amount or v_req.payment_method_id is distinct from p_method_id then
      raise exception 'Kunci permintaan sudah digunakan untuk transaksi berbeda.';
    end if;
    return v_req;
  end if;
  select * into v_method from public.payment_methods where id = p_method_id and provider = 'midtrans' and is_active;
  if v_method.id is null or p_amount < v_method.min_amount or (v_method.max_amount is not null and p_amount > v_method.max_amount) then
    raise exception 'Metode atau nominal top-up tidak valid.';
  end if;
  if (select count(*) from public.driver_topup_requests where driver_id = v_driver.id and status = 'pending') >= 10 then
    raise exception 'Terlalu banyak top-up menunggu pembayaran. Selesaikan transaksi sebelumnya.';
  end if;
  v_fee := round(case when v_method.fee_type = 'percent' then p_amount * v_method.fee_value / 100 else v_method.fee_value end);
  insert into public.driver_topup_requests(driver_id,amount,fee_amount,total_payable,payment_method_id,
    provider_order_id,request_key,provider_status,note,status,reconciliation_after)
  values (v_driver.id,p_amount,v_fee,p_amount + v_fee,v_method.id,
    'TOPUP-' || gen_random_uuid()::text,p_request_key,'creating',left(p_note,500),'pending',now() + interval '2 minutes')
  returning * into v_req;
  return v_req;
end;
$$;

create or replace function public.apply_midtrans_topup_status(
  p_provider_order_id text,p_gross_amount numeric,p_status text,p_fraud_status text,p_transaction_id text
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_req public.driver_topup_requests; v_paid boolean;
begin
  select * into v_req from public.driver_topup_requests where provider_order_id = p_provider_order_id for update;
  if v_req.id is null then return jsonb_build_object('found',false,'applied',false); end if;
  if p_gross_amount is null or p_gross_amount <> coalesce(v_req.total_payable,v_req.amount + v_req.fee_amount) then
    raise exception 'Nominal pembayaran provider tidak cocok dengan transaksi.';
  end if;
  if nullif(p_transaction_id,'') is null then raise exception 'ID transaksi provider tidak tersedia.'; end if;
  if v_req.provider_transaction_id is not null and v_req.provider_transaction_id <> p_transaction_id then
    raise exception 'ID transaksi provider berubah.';
  end if;
  v_paid := p_status = 'settlement' or (p_status = 'capture' and p_fraud_status = 'accept');
  if v_req.status = 'approved' then return jsonb_build_object('found',true,'applied',true,'status','approved'); end if;
  if v_req.status = 'rejected' and v_req.reviewed_by is not null then
    raise exception 'Top-up sudah ditolak admin. Rekonsiliasi manual diperlukan.';
  end if;
  if v_paid then
    update public.drivers set wallet_balance = wallet_balance + v_req.amount where id = v_req.driver_id;
    insert into public.driver_wallet_logs(driver_id,type,amount,description)
    values(v_req.driver_id,'topup',v_req.amount,'Top-Up Midtrans ' || p_provider_order_id);
    update public.driver_topup_requests set status = 'approved',provider_status = p_status,
      provider_transaction_id = p_transaction_id,provider_error = null,reviewed_at = now(),
      review_note = 'Lunas terverifikasi melalui status API Midtrans' where id = v_req.id;
    return jsonb_build_object('found',true,'applied',true,'status','approved');
  end if;
  update public.driver_topup_requests set provider_status = p_status,
    provider_transaction_id = p_transaction_id, provider_error = null,
    status = case when p_status in ('deny','cancel','expire','failure') then 'rejected' else status end,
    reviewed_at = case when p_status in ('deny','cancel','expire','failure') then now() else reviewed_at end,
    reconciliation_after = now() + interval '5 minutes'
  where id = v_req.id;
  return jsonb_build_object('found',true,'applied',true,'status',
    case when p_status in ('deny','cancel','expire','failure') then 'rejected' else v_req.status end);
end;
$$;

-- Endpoint lama tidak boleh dipakai untuk melewati validasi nominal provider.
revoke all on function public.complete_midtrans_topup(text,text) from public,anon,authenticated,service_role;
revoke all on function public.begin_midtrans_topup(uuid,uuid,numeric,uuid,text) from public,anon,authenticated;
revoke all on function public.apply_midtrans_topup_status(text,numeric,text,text,text) from public,anon,authenticated;
grant execute on function public.begin_midtrans_topup(uuid,uuid,numeric,uuid,text) to service_role;
grant execute on function public.apply_midtrans_topup_status(text,numeric,text,text,text) to service_role;

create or replace function public.claim_midtrans_reconciliation()
returns setof public.driver_topup_requests language sql security definer set search_path = public as $$
  update public.driver_topup_requests r set reconciliation_after = now() + interval '5 minutes',
    reconciliation_attempts = reconciliation_attempts + 1
  where r.id in (
    select id from public.driver_topup_requests where provider_order_id is not null and status = 'pending'
      and reconciliation_after <= now() order by reconciliation_after limit 25 for update skip locked
  ) returning r.*;
$$;
revoke all on function public.claim_midtrans_reconciliation() from public,anon,authenticated;
grant execute on function public.claim_midtrans_reconciliation() to service_role;

alter table public.internal_push_config add column if not exists topup_reconcile_url text;
create or replace function public.schedule_midtrans_reconciliation()
returns void language plpgsql security definer set search_path = public,extensions as $$
declare v_config public.internal_push_config; v_url text;
begin
  select * into v_config from public.internal_push_config where id = 1;
  v_url := coalesce(nullif(v_config.topup_reconcile_url,''),
    regexp_replace(v_config.edge_function_url,'/send-push-notification/?$','/reconcile-midtrans-topups'));
  if v_url is null or v_url = v_config.edge_function_url or nullif(v_config.push_webhook_secret,'') is null then return; end if;
  if exists (select 1 from public.driver_topup_requests where provider_order_id is not null
    and status = 'pending' and reconciliation_after <= now()) then
    perform net.http_post(url := v_url,headers := jsonb_build_object('Content-Type','application/json',
      'x-push-secret',v_config.push_webhook_secret),body := '{}'::jsonb);
  end if;
end;
$$;
revoke all on function public.schedule_midtrans_reconciliation() from public,anon,authenticated;
select cron.schedule('kitapesan-midtrans-reconciliation','* * * * *','select public.schedule_midtrans_reconciliation()');

-- ============================================================================
-- 0035_browser_push_subscriptions.sql
-- ============================================================================
create table if not exists public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  updated_at timestamptz not null default now()
);
alter table public.web_push_subscriptions enable row level security;
revoke all on public.web_push_subscriptions from public,anon,authenticated;
grant all on public.web_push_subscriptions to service_role;
create index if not exists web_push_subscriptions_user_idx on public.web_push_subscriptions(user_id);

create or replace function public.register_web_push(p_endpoint text,p_p256dh text,p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then raise exception 'Akun tidak aktif.'; end if;
  if length(p_endpoint) > 2048 or p_endpoint is null or p_endpoint !~
    '^https://(fcm[.]googleapis[.]com|([a-z0-9-]+[.])*push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com|web[.]push[.]apple[.]com)/'
    or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}=?$'
    or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}(==)?$' then
    raise exception 'Langganan notifikasi browser tidak valid.';
  end if;
  insert into public.web_push_subscriptions(user_id,endpoint,p256dh,auth_key)
  values(auth.uid(),p_endpoint,p_p256dh,p_auth)
  on conflict(endpoint) do update set user_id = excluded.user_id,p256dh = excluded.p256dh,
    auth_key = excluded.auth_key,updated_at = now();
end;
$$;
create or replace function public.unregister_web_push(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.web_push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke all on function public.register_web_push(text,text,text) from public,anon;
revoke all on function public.unregister_web_push(text) from public,anon;
grant execute on function public.register_web_push(text,text,text) to authenticated;
grant execute on function public.unregister_web_push(text) to authenticated;

-- ============================================================================
-- 0036_driver_operations_hardening.sql
-- ============================================================================
-- Perbaikan operasional driver: pendaftaran atomik, jalur dompet tunggal,
-- serta sinyal revalidasi privat tanpa menyiarkan saldo/dokumen lewat tabel publik.
create or replace function public.guard_driver_application_changes()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') and not public.is_admin_user() then
    if row(new.status,new.address_domicile,new.vehicle_type,new.vehicle_brand,new.vehicle_year,
           new.plate_number,new.ktp_url,new.sim_url,new.stnk_url,new.selfie_ktp_url,new.rejection_reason)
       is distinct from
       row(old.status,old.address_domicile,old.vehicle_type,old.vehicle_brand,old.vehicle_year,
           old.plate_number,old.ktp_url,old.sim_url,old.stnk_url,old.selfie_ktp_url,old.rejection_reason) then
      raise exception 'Perubahan pendaftaran driver harus melalui formulir resmi.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists driver_application_guard on public.drivers;
create trigger driver_application_guard before update on public.drivers
for each row execute function public.guard_driver_application_changes();

create or replace function public.submit_driver_application(
  p_full_name text,p_phone text,p_address_domicile text,p_vehicle_type text,
  p_vehicle_brand text,p_vehicle_year integer,p_plate_number text,
  p_ktp_url text,p_sim_url text,p_stnk_url text,p_selfie_ktp_url text
)
returns public.drivers language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_driver public.drivers; v_doc text;
begin
  if v_uid is null or not exists (select 1 from public.profiles
    where id = v_uid and deleted_at is null and not is_blocked) then raise exception 'Silakan masuk dengan akun yang aktif.'; end if;
  -- Serialisasi dua pengiriman pertama dari akun yang sama sebelum baris driver ada.
  perform pg_advisory_xact_lock(hashtextextended('driver-application:' || v_uid::text,0));
  select * into v_driver from public.drivers where user_id = v_uid for update;
  if v_driver.id is not null and v_driver.status not in ('pending','rejected') then
    raise exception 'Driver aktif atau ditangguhkan tidak dapat mendaftar ulang. Hubungi admin.';
  end if;
  if exists (select 1 from public.orders where driver_id = v_driver.id
    and status in ('pending','cooking','ready','delivering')) then
    raise exception 'Selesaikan pesanan aktif sebelum mengubah pendaftaran.';
  end if;
  if nullif(trim(p_full_name),'') is null or nullif(trim(p_address_domicile),'') is null
    or length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g')) not between 8 and 20
    or p_vehicle_type is null or p_vehicle_type not in ('motor','mobil')
    or nullif(trim(p_vehicle_brand),'') is null or nullif(trim(p_plate_number),'') is null
    or (p_vehicle_year is not null and (p_vehicle_year < 1900 or p_vehicle_year > extract(year from now())::int + 1)) then
    raise exception 'Data diri atau kendaraan belum valid.';
  end if;
  p_ktp_url := coalesce(nullif(trim(p_ktp_url),''),v_driver.ktp_url);
  p_sim_url := coalesce(nullif(trim(p_sim_url),''),v_driver.sim_url);
  p_stnk_url := coalesce(nullif(trim(p_stnk_url),''),v_driver.stnk_url);
  p_selfie_ktp_url := coalesce(nullif(trim(p_selfie_ktp_url),''),v_driver.selfie_ktp_url);
  foreach v_doc in array array[p_ktp_url,p_sim_url,p_stnk_url,p_selfie_ktp_url] loop
    if v_doc is null or split_part(v_doc,'/',1) <> v_uid::text or nullif(split_part(v_doc,'/',2),'') is null then
      raise exception 'Keempat dokumen harus diunggah ke akun Anda sendiri.';
    end if;
  end loop;
  update public.profiles set full_name = trim(p_full_name),phone = trim(p_phone) where id = v_uid;
  if v_driver.id is null then
    insert into public.drivers(user_id,status,address_domicile,vehicle_type,vehicle_brand,vehicle_year,
      plate_number,ktp_url,sim_url,stnk_url,selfie_ktp_url,is_online)
    values(v_uid,'pending',trim(p_address_domicile),p_vehicle_type,trim(p_vehicle_brand),p_vehicle_year,
      upper(trim(p_plate_number)),p_ktp_url,p_sim_url,p_stnk_url,p_selfie_ktp_url,false)
    returning * into v_driver;
  else
    update public.drivers set status = 'pending',rejection_reason = null,is_online = false,
      address_domicile = trim(p_address_domicile),vehicle_type = p_vehicle_type,
      vehicle_brand = trim(p_vehicle_brand),vehicle_year = p_vehicle_year,plate_number = upper(trim(p_plate_number)),
      ktp_url = p_ktp_url,sim_url = p_sim_url,stnk_url = p_stnk_url,selfie_ktp_url = p_selfie_ktp_url
    where id = v_driver.id returning * into v_driver;
  end if;
  return v_driver;
end;
$$;
revoke all on function public.submit_driver_application(text,text,text,text,text,integer,text,text,text,text,text) from public,anon;
grant execute on function public.submit_driver_application(text,text,text,text,text,integer,text,text,text,text,text) to authenticated;

-- Tutup fungsi lama, termasuk jika masih dipanggil kode/perangkat lama.
create or replace function public.driver_wallet_transaction(p_type text,p_amount numeric,p_description text default null)
returns numeric language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Penarikan langsung sudah dinonaktifkan. Gunakan pengajuan penarikan untuk persetujuan admin.';
end;
$$;
revoke all on function public.driver_wallet_transaction(text,numeric,text) from public,anon,authenticated,service_role;

-- Harga/fee metode manual dihitung di database; jangan percaya payload nominal fee dari browser.
drop policy if exists "Drivers create manual topup requests" on public.driver_topup_requests;
revoke insert on public.driver_topup_requests from public,anon,authenticated;
grant insert on public.driver_topup_requests to service_role;
create or replace function public.request_driver_manual_topup(
  p_amount numeric,p_payment_method_id uuid,p_note text default null
)
returns public.driver_topup_requests language plpgsql security definer set search_path = public as $$
declare v_driver public.drivers; v_method public.payment_methods; v_fee numeric; v_req public.driver_topup_requests;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then raise exception 'Silakan masuk dengan akun yang aktif.'; end if;
  if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount <= 0 or p_amount <> trunc(p_amount) then
    raise exception 'Nominal top-up harus berupa rupiah utuh dan lebih dari nol.';
  end if;
  select * into v_driver from public.drivers where user_id = auth.uid() for update;
  if v_driver.id is null then raise exception 'Data driver tidak ditemukan.'; end if;
  select * into v_method from public.payment_methods where id = p_payment_method_id
    and provider = 'manual' and is_active for share;
  if v_method.id is null then raise exception 'Pilih metode pembayaran manual yang aktif.'; end if;
  if p_amount < v_method.min_amount or (v_method.max_amount is not null and p_amount > v_method.max_amount) then
    raise exception 'Nominal top-up di luar batas metode pembayaran.';
  end if;
  v_fee := round(case when v_method.fee_type = 'percent' then p_amount * v_method.fee_value / 100 else v_method.fee_value end);
  insert into public.driver_topup_requests(driver_id,amount,payment_method_id,fee_amount,total_payable,note,status)
  values(v_driver.id,p_amount,v_method.id,v_fee,p_amount + v_fee,nullif(trim(p_note),''),'pending')
  returning * into v_req;
  return v_req;
end;
$$;
revoke all on function public.request_driver_manual_topup(numeric,uuid,text) from public,anon;
grant execute on function public.request_driver_manual_topup(numeric,uuid,text) to authenticated;

-- Sinyal privat hanya berisi sumber perubahan, bukan informasi rekening/dokumen/saldo.
drop policy if exists "Drivers receive own state and wallet signals" on realtime.messages;
create policy "Drivers receive own state and wallet signals" on realtime.messages
for select to authenticated using (
  extension = 'broadcast' and (select auth.uid()) is not null
  and (select realtime.topic()) in (
    'driver-state-' || (select auth.uid())::text,
    'driver-wallet-' || (select auth.uid())::text
  )
);
create or replace function public.notify_driver_revalidation()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid; v_wallet boolean := false;
begin
  if tg_table_name = 'drivers' then
    if tg_op = 'UPDATE' and (to_jsonb(new) - array['current_lat','current_lng'])
      is not distinct from (to_jsonb(old) - array['current_lat','current_lng']) then return new; end if;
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
drop trigger if exists drivers_revalidation on public.drivers;
create trigger drivers_revalidation after insert or update on public.drivers
for each row execute function public.notify_driver_revalidation();
drop trigger if exists driver_topups_revalidation on public.driver_topup_requests;
create trigger driver_topups_revalidation after insert or update or delete on public.driver_topup_requests
for each row execute function public.notify_driver_revalidation();
drop trigger if exists driver_withdraws_revalidation on public.driver_withdraw_requests;
create trigger driver_withdraws_revalidation after insert or update or delete on public.driver_withdraw_requests
for each row execute function public.notify_driver_revalidation();
drop trigger if exists driver_wallet_logs_revalidation on public.driver_wallet_logs;
create trigger driver_wallet_logs_revalidation after insert or update or delete on public.driver_wallet_logs
for each row execute function public.notify_driver_revalidation();

-- ============================================================================
-- 0037_merchant_operations.sql
-- ============================================================================
-- Akses merchant, antrean lengkap, agregasi laporan, dan kategori atomik.
create or replace function public.can_manage_merchant(p_merchant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user() or exists (
    select 1 from public.merchants m join public.profiles p on p.id = m.owner_id
    where m.id = p_merchant_id and m.owner_id = auth.uid() and m.is_active
      and not p.is_blocked and p.deleted_at is null
  );
$$;
create or replace function public.can_view_merchant_branch(p_branch_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user() or exists (
    select 1 from public.merchant_branches b join public.merchants m on m.id = b.merchant_id
    join public.profiles p on p.id = m.owner_id
    where b.id = p_branch_id and m.owner_id = auth.uid() and not p.is_blocked and p.deleted_at is null
  );
$$;
create or replace function public.can_manage_merchant_branch(p_branch_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user() or exists (
    select 1 from public.merchant_branches b
    where b.id = p_branch_id and b.is_active and public.can_manage_merchant(b.merchant_id)
  );
$$;
revoke all on function public.can_manage_merchant(uuid),public.can_view_merchant_branch(uuid),public.can_manage_merchant_branch(uuid) from public,anon;
grant execute on function public.can_manage_merchant(uuid),public.can_view_merchant_branch(uuid),public.can_manage_merchant_branch(uuid) to authenticated;

drop policy if exists "Owners or admin manage merchants" on public.merchants;
drop policy if exists "Admins manage merchants" on public.merchants;
create policy "Admins manage merchants" on public.merchants for all to authenticated
using(public.is_admin_user()) with check(public.is_admin_user());
drop policy if exists "Owners update active merchant profile" on public.merchants;
create policy "Owners update active merchant profile" on public.merchants for update to authenticated
using(public.can_manage_merchant(id)) with check(public.can_manage_merchant(id));
drop policy if exists "Owners or admin manage branches" on public.merchant_branches;
drop policy if exists "Admins manage branches" on public.merchant_branches;
create policy "Admins manage branches" on public.merchant_branches for all to authenticated
using(public.is_admin_user()) with check(public.is_admin_user());
drop policy if exists "Owners update active branches" on public.merchant_branches;
create policy "Owners update active branches" on public.merchant_branches for update to authenticated
using(public.can_manage_merchant_branch(id)) with check(public.can_manage_merchant_branch(id));
drop policy if exists "Owners or admin manage menus" on public.menus;
drop policy if exists "Owners manage active branch menus" on public.menus;
create policy "Owners manage active branch menus" on public.menus for all to authenticated
using(public.can_manage_merchant_branch(branch_id)) with check(public.can_manage_merchant_branch(branch_id));
drop policy if exists "Owners or admin manage merchant promos" on public.merchant_promos;
drop policy if exists "Owners manage active branch promos" on public.merchant_promos;
create policy "Owners manage active branch promos" on public.merchant_promos for all to authenticated
using(public.can_manage_merchant_branch(branch_id)) with check(public.can_manage_merchant_branch(branch_id));
drop policy if exists "Owners or admin manage merchant categories" on public.merchant_categories;
drop policy if exists "Owners manage active merchant categories" on public.merchant_categories;
create policy "Owners manage active merchant categories" on public.merchant_categories for all to authenticated
using(public.can_manage_merchant(merchant_id)) with check(public.can_manage_merchant(merchant_id));

create or replace function public.guard_merchant_catalog()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and current_user in ('authenticated','anon') and not public.is_admin_user() then
    if new.id is distinct from old.id then raise exception 'Identitas data tidak dapat diubah.'; end if;
    if tg_table_name = 'merchants' then
      if new.owner_id is distinct from old.owner_id or new.is_active is distinct from old.is_active or new.slug is distinct from old.slug then raise exception 'Pemilik, slug, dan status aktif warung hanya dapat diubah admin.'; end if;
    elsif tg_table_name = 'merchant_branches' then
      if new.merchant_id is distinct from old.merchant_id or new.is_active is distinct from old.is_active then raise exception 'Warung induk dan status aktif cabang hanya dapat diubah admin.'; end if;
    elsif tg_table_name in ('menus','merchant_promos') then
      if new.branch_id is distinct from old.branch_id then raise exception 'Data tidak dapat dipindahkan ke cabang lain.'; end if;
    elsif tg_table_name = 'merchant_categories' then
      if new.merchant_id is distinct from old.merchant_id then raise exception 'Kategori tidak dapat dipindahkan ke warung lain.'; end if;
    end if;
  end if;
  if tg_table_name in ('merchants','menus','merchant_categories') then
    new.name := trim(new.name);
    if new.name = '' then raise exception 'Nama tidak boleh kosong.'; end if;
  elsif tg_table_name = 'merchant_branches' then
    new.branch_name := trim(new.branch_name);
    if new.branch_name = '' or nullif(trim(new.address_text),'') is null then raise exception 'Nama dan alamat cabang wajib diisi.'; end if;
    if new.lat is null or new.lng is null or new.lat < -90 or new.lat > 90 or new.lng < -180 or new.lng > 180 then raise exception 'Koordinat cabang tidak valid.'; end if;
    if new.open_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or new.close_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Jam operasional tidak valid.'; end if;
  end if;
  if tg_table_name = 'menus' then
    new.category := trim(new.category);
    if new.category = '' or new.price::text in ('NaN','Infinity','-Infinity') or new.price < 0 or new.price <> trunc(new.price) then
      raise exception 'Kategori dan harga menu harus valid dalam rupiah utuh.';
    end if;
  elsif tg_table_name = 'merchant_promos' then
    new.title := trim(new.title);
    if new.title = '' or new.discount_value::text in ('NaN','Infinity','-Infinity')
      or new.min_order_amount::text in ('NaN','Infinity','-Infinity') or new.discount_value < 0
      or new.min_order_amount < 0 or new.min_order_amount <> trunc(new.min_order_amount)
      or (new.discount_type = 'percent' and new.discount_value > 100)
      or (new.discount_type = 'fixed' and new.discount_value <> trunc(new.discount_value)) then
      raise exception 'Promo tidak valid. Diskon persen maksimal 100 dan nominal rupiah harus utuh.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists merchant_catalog_guard on public.merchants;
create trigger merchant_catalog_guard before insert or update on public.merchants for each row execute function public.guard_merchant_catalog();
drop trigger if exists branch_catalog_guard on public.merchant_branches;
create trigger branch_catalog_guard before insert or update on public.merchant_branches for each row execute function public.guard_merchant_catalog();
drop trigger if exists menu_catalog_guard on public.menus;
create trigger menu_catalog_guard before insert or update on public.menus for each row execute function public.guard_merchant_catalog();
drop trigger if exists promo_catalog_guard on public.merchant_promos;
create trigger promo_catalog_guard before insert or update on public.merchant_promos for each row execute function public.guard_merchant_catalog();
drop trigger if exists category_catalog_guard on public.merchant_categories;
create trigger category_catalog_guard before insert or update on public.merchant_categories for each row execute function public.guard_merchant_catalog();

create or replace function public.require_active_food_merchant()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.service_type = 'food' and not exists (
    select 1 from public.merchant_branches b join public.merchants m on m.id = b.merchant_id
    join public.profiles p on p.id = m.owner_id
    where b.id = new.branch_id and b.is_active and m.is_active and not p.is_blocked and p.deleted_at is null
  ) then raise exception 'Warung atau cabang sedang dinonaktifkan.'; end if;
  return new;
end;
$$;
drop trigger if exists orders_active_merchant_guard on public.orders;
create trigger orders_active_merchant_guard before insert on public.orders for each row execute function public.require_active_food_merchant();

create or replace function public.sync_merchant_category_name()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name then
    update public.menus mn set category = new.name from public.merchant_branches b
    where b.id = mn.branch_id and b.merchant_id = old.merchant_id
      and lower(trim(mn.category)) = lower(trim(old.name));
  end if;
  return new;
end;
$$;
drop trigger if exists categories_sync_names on public.merchant_categories;
create trigger categories_sync_names after update of name on public.merchant_categories for each row execute function public.sync_merchant_category_name();
create or replace function public.rename_merchant_category(p_category_id uuid,p_name text)
returns public.merchant_categories language plpgsql security definer set search_path = public as $$
declare v_category public.merchant_categories;
begin
  if auth.uid() is null then raise exception 'Silakan masuk terlebih dahulu.'; end if;
  select * into v_category from public.merchant_categories where id = p_category_id for update;
  if v_category.id is null or not public.can_manage_merchant(v_category.merchant_id) then raise exception 'Kategori tidak dapat diakses.'; end if;
  if nullif(trim(p_name),'') is null then raise exception 'Nama kategori tidak boleh kosong.'; end if;
  update public.merchant_categories set name = trim(p_name) where id = p_category_id returning * into v_category;
  return v_category;
end;
$$;
revoke all on function public.rename_merchant_category(uuid,text) from public,anon;
grant execute on function public.rename_merchant_category(uuid,text) to authenticated;

create or replace function public.merchant_get_context()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and not is_blocked and deleted_at is null) then raise exception 'Akun tidak aktif. Silakan masuk kembali atau hubungi admin.'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('merchant_branches',
    (select coalesce(jsonb_agg(to_jsonb(b) order by b.id),'[]'::jsonb) from public.merchant_branches b where b.merchant_id = m.id)
  ) order by m.created_at,m.id),'[]'::jsonb) from public.merchants m where m.owner_id = auth.uid());
end;
$$;

create or replace function public.merchant_get_orders(p_branch_id uuid,p_history_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.can_view_merchant_branch(p_branch_id) then raise exception 'Cabang tidak dapat diakses.'; end if;
  return (
    with visible as (
      select * from public.orders where branch_id = p_branch_id and status in ('pending','cooking','ready')
      union all
      (select * from public.orders where branch_id = p_branch_id and status in ('delivering','completed','cancelled')
        order by created_at desc,id desc limit greatest(0,least(500,coalesce(p_history_limit,50))))
    )
    select coalesce(jsonb_agg(to_jsonb(o) || jsonb_build_object(
      'order_items',(select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]'::jsonb) from public.order_items i where i.order_id = o.id),
      'customer',(select jsonb_build_object('full_name',p.full_name,'phone',p.phone) from public.profiles p where p.id = o.customer_id),
      'driver',(select jsonb_build_object('id',d.id,'plate_number',d.plate_number,'vehicle_brand',d.vehicle_brand,
        'profiles',jsonb_build_object('full_name',p.full_name,'phone',p.phone)) from public.drivers d join public.profiles p on p.id = d.user_id where d.id = o.driver_id)
    ) order by o.created_at desc,o.id desc),'[]'::jsonb) from visible o
  );
end;
$$;

create or replace function public.merchant_get_dashboard_stats(p_branch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today timestamptz := date_trunc('day',now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta';
  v_today_sales numeric; v_yesterday_sales numeric; v_today_orders bigint; v_active bigint; v_completed bigint;
begin
  if auth.uid() is null or not public.can_view_merchant_branch(p_branch_id) then raise exception 'Cabang tidak dapat diakses.'; end if;
  select coalesce(sum(greatest(0,subtotal_amount-greatest(0,discount_amount))) filter(where status='completed' and payment_status='paid' and completed_at>=v_today and completed_at<v_today+interval '1 day'),0),
    coalesce(sum(greatest(0,subtotal_amount-greatest(0,discount_amount))) filter(where status='completed' and payment_status='paid' and completed_at>=v_today-interval '1 day' and completed_at<v_today),0),
    count(*) filter(where created_at>=v_today and created_at<v_today+interval '1 day'),
    count(*) filter(where status in ('pending','cooking','ready')),
    count(*) filter(where status='completed' and payment_status='paid' and completed_at>=v_today and completed_at<v_today+interval '1 day')
  into v_today_sales,v_yesterday_sales,v_today_orders,v_active,v_completed
  from public.orders where branch_id=p_branch_id;
  return jsonb_build_object('todaySales',v_today_sales,'yesterdaySales',v_yesterday_sales,
    'growthPercent',case when v_yesterday_sales>0 then round((v_today_sales-v_yesterday_sales)*100/v_yesterday_sales) else null end,
    'todayOrderCount',v_today_orders,'activeOrderCount',v_active,'completedTodayCount',v_completed);
end;
$$;

create or replace function public.merchant_get_report(p_branch_id uuid,p_period text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_days integer; v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_start timestamptz; v_previous timestamptz; v_end timestamptz; v_current numeric; v_prev numeric; v_count bigint; v_top jsonb;
begin
  if auth.uid() is null or not public.can_view_merchant_branch(p_branch_id) then raise exception 'Cabang tidak dapat diakses.'; end if;
  v_days := case p_period when 'hari' then 1 when 'minggu' then 7 when 'bulan' then 30 else null end;
  if v_days is null then raise exception 'Periode laporan tidak valid.'; end if;
  v_start := (v_today-v_days+1)::timestamp at time zone 'Asia/Jakarta';
  v_previous := (v_today-2*v_days+1)::timestamp at time zone 'Asia/Jakarta';
  v_end := (v_today+1)::timestamp at time zone 'Asia/Jakarta';
  select coalesce(sum(greatest(0,subtotal_amount-greatest(0,discount_amount))) filter(where completed_at>=v_start),0),
    coalesce(sum(greatest(0,subtotal_amount-greatest(0,discount_amount))) filter(where completed_at<v_start),0),
    count(*) filter(where completed_at>=v_start)
  into v_current,v_prev,v_count from public.orders where branch_id=p_branch_id and status='completed' and payment_status='paid'
    and completed_at>=v_previous and completed_at<v_end;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.sold desc,t.name),'[]'::jsonb) into v_top from (
    select i.menu_name_snapshot as name,sum(i.quantity) as sold,sum(i.quantity*i.unit_price_snapshot) as revenue
    from public.order_items i join public.orders o on o.id=i.order_id where o.branch_id=p_branch_id
      and o.status='completed' and o.payment_status='paid' and o.completed_at>=v_start and o.completed_at<v_end
    group by i.menu_name_snapshot order by sold desc,name limit 5
  ) t;
  return jsonb_build_object('totalRevenue',v_current,'prevRevenue',v_prev,
    'growthPercent',case when v_prev>0 then round((v_current-v_prev)*100/v_prev) else null end,
    'completedCount',v_count,'topMenus',v_top);
end;
$$;

create or replace function public.merchant_get_menu_sold_counts(p_branch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.can_view_merchant_branch(p_branch_id) then raise exception 'Cabang tidak dapat diakses.'; end if;
  return (select coalesce(jsonb_object_agg(t.menu_id,t.sold),'{}'::jsonb) from (
    select i.menu_id,sum(i.quantity) as sold from public.order_items i join public.orders o on o.id=i.order_id
    where o.branch_id=p_branch_id and o.status='completed' and o.payment_status='paid' and i.menu_id is not null group by i.menu_id
  ) t);
end;
$$;
revoke all on function public.merchant_get_context(),public.merchant_get_orders(uuid,integer),public.merchant_get_dashboard_stats(uuid),public.merchant_get_report(uuid,text),public.merchant_get_menu_sold_counts(uuid) from public,anon;
grant execute on function public.merchant_get_context(),public.merchant_get_orders(uuid,integer),public.merchant_get_dashboard_stats(uuid),public.merchant_get_report(uuid,text),public.merchant_get_menu_sold_counts(uuid) to authenticated;
create index if not exists orders_branch_completed_idx on public.orders(branch_id,completed_at) where status='completed' and payment_status='paid';
create index if not exists orders_branch_queue_idx on public.orders(branch_id,created_at) where status in ('pending','cooking','ready');

create or replace function public.can_manage_menu_image(p_object_name text)
returns boolean language plpgsql stable security definer set search_path = public,storage as $$
declare v_parts text[]; v_id uuid;
begin
  if auth.uid() is null then return false; end if;
  if public.is_admin_user() then return true; end if;
  v_parts := storage.foldername(p_object_name);
  begin v_id := v_parts[2]::uuid; exception when invalid_text_representation then return false; end;
  if v_parts[1] = 'merchants' then return public.can_manage_merchant(v_id);
  elsif v_parts[1] = 'branches' then return public.can_manage_merchant_branch(v_id); end if;
  return false;
end;
$$;

-- Metadata dan katalog hanya mengirim sinyal invalidasi, bukan data pelanggan.
drop policy if exists "Merchant receives own metadata signals" on realtime.messages;
create policy "Merchant receives own metadata signals" on realtime.messages for select to authenticated
using(extension='broadcast' and (select auth.uid()) is not null and (select realtime.topic())='merchant-state-' || (select auth.uid())::text);
drop policy if exists "Owner receives branch signals" on realtime.messages;
create policy "Owner receives branch signals" on realtime.messages for select to authenticated
using(extension='broadcast' and exists (select 1 from public.merchant_branches b
  where (select realtime.topic())='merchant-branch-' || b.id::text and public.can_view_merchant_branch(b.id)));
create or replace function public.notify_merchant_revalidation()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_row jsonb; v_owner uuid; v_merchant uuid; v_branch uuid; v_record record;
begin
  if tg_op='DELETE' then v_row:=to_jsonb(old); else v_row:=to_jsonb(new); end if;
  if tg_table_name='merchants' then v_merchant:=(v_row->>'id')::uuid; v_owner:=(v_row->>'owner_id')::uuid;
  elsif tg_table_name='merchant_branches' then v_branch:=(v_row->>'id')::uuid; v_merchant:=(v_row->>'merchant_id')::uuid;
  elsif tg_table_name='merchant_categories' then v_merchant:=(v_row->>'merchant_id')::uuid;
  elsif tg_table_name='profiles' then
    if new.is_blocked is not distinct from old.is_blocked and new.deleted_at is not distinct from old.deleted_at then return new; end if;
    v_owner:=new.id;
  else v_branch:=(v_row->>'branch_id')::uuid;
  end if;
  if v_merchant is null and v_branch is not null then select merchant_id into v_merchant from public.merchant_branches where id=v_branch; end if;
  if v_owner is null and v_merchant is not null then select owner_id into v_owner from public.merchants where id=v_merchant; end if;
  if v_owner is not null and tg_table_name in ('merchants','merchant_branches','profiles') then
    perform realtime.send(jsonb_build_object('source',tg_table_name),'merchant_changed','merchant-state-' || v_owner::text,true);
  end if;
  if v_branch is not null then
    perform realtime.send(jsonb_build_object('source',tg_table_name),'catalog_changed','merchant-branch-' || v_branch::text,true);
  elsif v_merchant is not null then
    for v_record in select id from public.merchant_branches where merchant_id=v_merchant loop
      perform realtime.send(jsonb_build_object('source',tg_table_name),'catalog_changed','merchant-branch-' || v_record.id::text,true);
    end loop;
  end if;
  if tg_op='DELETE' then return old; end if; return new;
exception when others then
  raise warning 'Sinyal merchant tertunda pada %: %',tg_table_name,sqlerrm;
  if tg_op='DELETE' then return old; end if; return new;
end;
$$;
drop trigger if exists merchants_revalidation on public.merchants;
create trigger merchants_revalidation after insert or update or delete on public.merchants for each row execute function public.notify_merchant_revalidation();
drop trigger if exists branches_revalidation on public.merchant_branches;
create trigger branches_revalidation after insert or update or delete on public.merchant_branches for each row execute function public.notify_merchant_revalidation();
drop trigger if exists menus_revalidation on public.menus;
create trigger menus_revalidation after insert or update or delete on public.menus for each row execute function public.notify_merchant_revalidation();
drop trigger if exists promos_revalidation on public.merchant_promos;
create trigger promos_revalidation after insert or update or delete on public.merchant_promos for each row execute function public.notify_merchant_revalidation();
drop trigger if exists categories_revalidation on public.merchant_categories;
create trigger categories_revalidation after insert or update or delete on public.merchant_categories for each row execute function public.notify_merchant_revalidation();
drop trigger if exists merchant_profile_revalidation on public.profiles;
create trigger merchant_profile_revalidation after update of is_blocked,deleted_at on public.profiles for each row execute function public.notify_merchant_revalidation();

create or replace function public.update_merchant_order_status(
  p_order_id uuid, p_status text, p_cancel_reason text default null
)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is null and not is_blocked
  ) then raise exception 'Silakan masuk dengan akun yang aktif.'; end if;
  if p_status is null or p_status not in ('cooking', 'ready', 'cancelled') then
    raise exception 'Status pesanan tidak valid.';
  end if;
  select o.* into v_order from public.orders o
  join public.merchant_branches b on b.id = o.branch_id
  join public.merchants m on m.id = b.merchant_id
  where o.id = p_order_id and m.owner_id = auth.uid()
  for update of o;
  if v_order.id is null then raise exception 'Pesanan tidak ditemukan atau tidak dapat diakses.'; end if;
  if not public.can_manage_merchant_branch(v_order.branch_id) then raise exception 'Warung atau cabang sedang dinonaktifkan.'; end if;
  if v_order.status = p_status then return v_order; end if;
  if not ((v_order.status = 'pending' and p_status in ('cooking', 'cancelled')) or
          (v_order.status = 'cooking' and p_status = 'ready')) then
    raise exception 'Pesanan tidak dapat diubah pada status saat ini.';
  end if;
  update public.orders set status = p_status,
    cancel_reason = case when p_status = 'cancelled'
      then coalesce(nullif(trim(p_cancel_reason), ''), 'Dibatalkan oleh warung') else cancel_reason end
  where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;
revoke all on function public.update_merchant_order_status(uuid, text, text) from public, anon;
grant execute on function public.update_merchant_order_status(uuid, text, text) to authenticated;

-- ============================================================================
-- 0038_order_item_price_snapshots.sql
-- ============================================================================
-- Simpan harga per baris keranjang, termasuk opsi berbeda untuk menu yang sama.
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

  if p_dropoff_lat is null or p_dropoff_lng is null then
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

-- ============================================================================
-- 0039_location_integrity.sql
-- ============================================================================
-- Koordinat, kesegaran GPS, alamat atomik, dan kuota geocoding.
create or replace function public.valid_coordinates(p_lat double precision,p_lng double precision)
returns boolean language sql immutable as $$
 select coalesce(p_lat between -90 and 90 and p_lng between -180 and 180,false);
$$;
alter table public.drivers add column if not exists location_updated_at timestamptz, add column if not exists location_accuracy_m double precision;

do $kp_constraint$ begin
 if not exists(select 1 from pg_constraint where conname='branches_coordinates_valid' and conrelid='public.merchant_branches'::regclass) then
  alter table public.merchant_branches add constraint branches_coordinates_valid check(public.valid_coordinates(lat,lng)) not valid;
 end if;
end; $kp_constraint$;



create or replace function public.guard_location_coordinates()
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
drop trigger if exists orders_coordinates_guard on public.orders;
create trigger orders_coordinates_guard before insert or update on public.orders for each row execute function public.guard_location_coordinates();
drop trigger if exists addresses_coordinates_guard on public.saved_addresses;
create trigger addresses_coordinates_guard before insert or update on public.saved_addresses for each row execute function public.guard_location_coordinates();
-- Tidak menebak koordinat data lama; data salah tetap perlu diperbaiki pemilik/admin.
with ranked as (select id,row_number() over(partition by user_id order by id) n from public.saved_addresses where is_default)
update public.saved_addresses a set is_default=false from ranked r where r.id=a.id and r.n>1;
create unique index if not exists saved_addresses_one_default on public.saved_addresses(user_id) where is_default;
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
drop trigger if exists drivers_location_guard on public.drivers;
create trigger drivers_location_guard before insert or update on public.drivers for each row execute function public.stamp_driver_location();
drop function if exists public.update_driver_location(double precision,double precision);
create or replace function public.update_driver_location(p_lat double precision,p_lng double precision,p_accuracy_m double precision default null,p_observed_at timestamptz default null,p_tracking boolean default false)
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
create or replace function public.get_my_driver_state()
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
create table if not exists public.geocode_usage(scope text not null,subject text not null,period timestamptz not null,hits integer not null,primary key(scope,subject,period));
alter table public.geocode_usage enable row level security;
revoke all on public.geocode_usage from anon,authenticated;
create or replace function public.reserve_geocode_request(p_kind text)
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
create table if not exists public.driver_location_sessions (
  driver_id uuid primary key references public.drivers(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null
);
alter table public.driver_location_sessions enable row level security;
revoke all on public.driver_location_sessions from anon,authenticated;

create or replace function public.start_native_location_session()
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
create or replace function public.end_native_location_session(p_token text default null)
returns void language sql security definer set search_path=public as $$
 delete from driver_location_sessions s using drivers d where s.driver_id=d.id and d.user_id=auth.uid()
 and (p_token is null or s.token_hash=sha256(convert_to(p_token,'UTF8')));
$$;
revoke all on function public.start_native_location_session(),public.end_native_location_session(text) from public,anon;
grant execute on function public.start_native_location_session(),public.end_native_location_session(text) to authenticated;

create or replace function public.publish_native_driver_location(p_token text,p_lat double precision,p_lng double precision,p_accuracy_m double precision,p_observed_at timestamptz)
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

select 'Berhasil: paket perbaikan 0032 sampai 0040 sudah diterapkan.' as status;
