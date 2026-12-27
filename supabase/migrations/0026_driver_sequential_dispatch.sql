-- ============================================================================
-- 0026: Sistem Antrean Bergilir (Sequential Dispatch) & Sanksi Cooldown Driver
-- 1) Pengaturan dispatch di platform_settings (timer 20 dtk, batas tolak 3x, cooldown 15 mnt)
-- 2) Kolom performa & cooldown di drivers (last_order_at, consecutive_rejects, daily_reject_count, cooldown_until)
-- 3) Tabel order_offers (tawaran eksklusif 1 per 1 dengan timer) + RLS + Realtime
-- 4) RPC dispatch_order_to_next_driver (prioritas adil: zona jarak, penolakan sedikit, trip sedikit, idle terlama)
-- 5) RPC get_my_active_order_offers & respond_driver_offer (accept / reject / expire + auto-offline & cooldown)
-- 6) RPC admin_clear_driver_cooldown
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Kolom pengaturan dispatch di platform_settings
-- ---------------------------------------------------------------------------
alter table public.platform_settings
  add column if not exists offer_timeout_seconds integer not null default 20,
  add column if not exists max_consecutive_rejects integer not null default 3,
  add column if not exists reject_cooldown_minutes integer not null default 15;

-- ---------------------------------------------------------------------------
-- 2. Kolom pemerataan & sanksi penolakan di drivers
-- ---------------------------------------------------------------------------
alter table public.drivers
  add column if not exists last_order_at timestamptz,
  add column if not exists consecutive_rejects integer not null default 0,
  add column if not exists daily_reject_count integer not null default 0,
  add column if not exists daily_reject_date date,
  add column if not exists cooldown_until timestamptz;

-- Perbarui guard kolom drivers: cegah manipulasi kolom sanksi & larang online saat cooldown
create or replace function public.protect_drivers_columns()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_remaining_min integer;
begin
  if current_user in ('authenticated', 'anon')
     and not public.is_admin_user() then
    if tg_op = 'INSERT' then
      new.status := 'pending';
      new.wallet_balance := 0;
      new.verified_at := null;
      new.last_order_at := null;
      new.consecutive_rejects := 0;
      new.daily_reject_count := 0;
      new.daily_reject_date := null;
      new.cooldown_until := null;
    elsif tg_op = 'UPDATE' then
      if new.user_id is distinct from old.user_id then
        raise exception 'user_id tidak dapat diubah.';
      end if;
      if new.status is distinct from old.status and new.status <> 'pending' then
        raise exception 'Status driver hanya dapat diubah oleh admin.';
      end if;
      if new.wallet_balance is distinct from old.wallet_balance then
        raise exception 'Saldo dompet hanya dapat diubah lewat proses resmi.';
      end if;
      if new.verified_at is distinct from old.verified_at then
        raise exception 'Verifikasi driver hanya dapat dilakukan admin.';
      end if;
      if new.last_order_at is distinct from old.last_order_at
         or new.consecutive_rejects is distinct from old.consecutive_rejects
         or new.daily_reject_count is distinct from old.daily_reject_count
         or new.daily_reject_date is distinct from old.daily_reject_date
         or new.cooldown_until is distinct from old.cooldown_until then
        raise exception 'Data performa dan cooldown driver dikelola sistem.';
      end if;
      if new.is_online = true and coalesce(old.is_online, false) = false
         and old.cooldown_until is not null and old.cooldown_until > now() then
        v_remaining_min := greatest(1, ceil(extract(epoch from (old.cooldown_until - now())) / 60.0)::integer);
        raise exception 'Anda sedang dalam masa jeda (cooldown) akibat penolakan order. Silakan coba online lagi dalam % menit.', v_remaining_min;
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Perbarui get_available_driver_count: kecualikan driver yang sedang cooldown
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
  where d.status = 'active'
    and d.is_online = true
    and (d.cooldown_until is null or d.cooldown_until <= now())
    and coalesce(d.wallet_balance, 0) >= v_min_deposit
    and coalesce(p.is_blocked, false) = false
    and p.deleted_at is null;

  return coalesce(v_count, 0);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Tabel order_offers (tawaran eksklusif 1 driver per giliran)
-- ---------------------------------------------------------------------------
create table if not exists public.order_offers (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  status text not null default 'offered'
    check (status in ('offered', 'accepted', 'rejected', 'expired')),
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  unique (order_id, driver_id)
);

create index if not exists order_offers_driver_status_idx
  on public.order_offers (driver_id, status, expires_at);

create index if not exists order_offers_order_status_idx
  on public.order_offers (order_id, status, expires_at);

alter table public.order_offers enable row level security;

drop policy if exists "Drivers view own order offers" on public.order_offers;
create policy "Drivers view own order offers" on public.order_offers
  for select using (
    driver_id in (select id from public.drivers where user_id = auth.uid())
    or public.is_admin_user()
  );

-- Daftarkan ke Realtime agar HP driver langsung menerima tawaran eksklusif
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'order_offers'
  ) then
    alter publication supabase_realtime add table public.order_offers;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Helper jarak Haversine (km) di SQL
-- ---------------------------------------------------------------------------
create or replace function public.haversine_km(
  lat1 double precision,
  lng1 double precision,
  lat2 double precision,
  lng2 double precision
)
returns double precision
language sql
immutable
as $$
  select case
    when lat1 is null or lng1 is null or lat2 is null or lng2 is null then 9999.0
    else 6371.0 * 2.0 * asin(
      sqrt(
        least(
          1.0,
          power(sin(radians((lat2 - lat1) / 2.0)), 2) +
          cos(radians(lat1)) * cos(radians(lat2)) *
          power(sin(radians((lng2 - lng1) / 2.0)), 2)
        )
      )
    )
  end;
$$;

-- ---------------------------------------------------------------------------
-- 5. RPC: dispatch_order_to_next_driver (Antrean Bergilir Adil)
-- ---------------------------------------------------------------------------
create or replace function public.dispatch_order_to_next_driver(p_order_id uuid)
returns public.order_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_branch public.merchant_branches;
  v_settings public.platform_settings;
  v_existing public.order_offers;
  v_next_driver_id uuid;
  v_offer public.order_offers;
  v_timeout_sec integer := 20;
  v_min_deposit numeric := 0;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null or v_order.driver_id is not null or v_order.status not in ('cooking', 'ready') then
    return null;
  end if;

  -- Hanguskan tawaran yang sudah lewat waktu untuk order ini
  update public.order_offers
  set status = 'expired',
      responded_at = coalesce(responded_at, now())
  where order_id = p_order_id
    and status = 'offered'
    and expires_at <= now();

  -- Jika masih ada tawaran aktif yang belum habis waktunya, kembalikan tawaran itu
  select * into v_existing
  from public.order_offers
  where order_id = p_order_id
    and status = 'offered'
    and expires_at > now()
  order by offered_at desc
  limit 1;

  if v_existing.id is not null then
    return v_existing;
  end if;

  select * into v_settings
  from public.platform_settings
  where id = 1;

  v_timeout_sec := greatest(10, least(120, coalesce(v_settings.offer_timeout_seconds, 20)));
  v_min_deposit := coalesce(v_settings.driver_min_deposit, 0);

  select * into v_branch
  from public.merchant_branches
  where id = v_order.branch_id;

  -- Pilih 1 driver terbaik berdasarkan pemerataan & zona jarak:
  -- 1) Zona jarak (0-2km, 2-5km, 5-10km, >10km) -> 10 driver di lokasi sama masuk zona sama
  -- 2) Penolakan hari ini paling sedikit
  -- 3) Trip selesai hari ini paling sedikit (pemerataan pendapatan)
  -- 4) Paling lama menunggu / idle (last_order_at terlama duluan)
  -- 5) Jarak persis terdekat sebagai tie-breaker
  select d.id
  into v_next_driver_id
  from public.drivers d
  join public.profiles p on p.id = d.user_id
  where d.status = 'active'
    and d.is_online = true
    and (d.cooldown_until is null or d.cooldown_until <= now())
    and coalesce(d.wallet_balance, 0) >= v_min_deposit
    and coalesce(p.is_blocked, false) = false
    and p.deleted_at is null
    -- Tidak sedang mengantar order aktif
    and not exists (
      select 1 from public.orders o_act
      where o_act.driver_id = d.id
        and o_act.status in ('cooking', 'ready', 'delivering')
    )
    -- Tidak sedang memegang tawaran aktif untuk order lain
    and not exists (
      select 1 from public.order_offers of_act
      where of_act.driver_id = d.id
        and of_act.status = 'offered'
        and of_act.expires_at > now()
    )
    -- Belum pernah ditawari order ini (menolak/expired tidak akan ditawari lagi)
    and not exists (
      select 1 from public.order_offers of_prev
      where of_prev.order_id = p_order_id
        and of_prev.driver_id = d.id
    )
  order by
    case
      when public.haversine_km(d.current_lat, d.current_lng, v_branch.lat, v_branch.lng) <= 2.0 then 0
      when public.haversine_km(d.current_lat, d.current_lng, v_branch.lat, v_branch.lng) <= 5.0 then 1
      when public.haversine_km(d.current_lat, d.current_lng, v_branch.lat, v_branch.lng) <= 10.0 then 2
      else 3
    end asc,
    case when d.daily_reject_date = current_date then coalesce(d.daily_reject_count, 0) else 0 end asc,
    (
      select count(*)
      from public.orders o_done
      where o_done.driver_id = d.id
        and o_done.status = 'completed'
        and o_done.completed_at >= date_trunc('day', now())
    ) asc,
    d.last_order_at asc nulls first,
    public.haversine_km(d.current_lat, d.current_lng, v_branch.lat, v_branch.lng) asc
  limit 1;

  if v_next_driver_id is null then
    return null;
  end if;

  insert into public.order_offers (order_id, driver_id, status, offered_at, expires_at)
  values (
    p_order_id,
    v_next_driver_id,
    'offered',
    now(),
    now() + make_interval(secs => v_timeout_sec)
  )
  on conflict (order_id, driver_id) do nothing
  returning * into v_offer;

  return v_offer;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Trigger otomatis: tawarkan order saat status masuk cooking/ready
--    dan saat driver baru berubah menjadi online
-- ---------------------------------------------------------------------------
create or replace function public.trigger_dispatch_order_on_ready()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.driver_id is null and new.status in ('cooking', 'ready') then
    if tg_op = 'INSERT' or (tg_op = 'UPDATE' and old.status is distinct from new.status) then
      perform public.dispatch_order_to_next_driver(new.id);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_auto_dispatch_trigger on public.orders;
create trigger orders_auto_dispatch_trigger
  after insert or update of status on public.orders
  for each row execute function public.trigger_dispatch_order_on_ready();

create or replace function public.trigger_dispatch_when_driver_online()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending_order_id uuid;
begin
  if new.status = 'active'
     and new.is_online = true
     and coalesce(old.is_online, false) = false
     and (new.cooldown_until is null or new.cooldown_until <= now()) then
    -- Cari 1 order tertua yang belum punya driver & belum punya tawaran aktif
    select o.id
    into v_pending_order_id
    from public.orders o
    where o.driver_id is null
      and o.status in ('cooking', 'ready')
      and not exists (
        select 1 from public.order_offers of_act
        where of_act.order_id = o.id
          and of_act.status = 'offered'
          and of_act.expires_at > now()
      )
      and not exists (
        select 1 from public.order_offers of_prev
        where of_prev.order_id = o.id
          and of_prev.driver_id = new.id
      )
    order by o.created_at asc
    limit 1;

    if v_pending_order_id is not null then
      perform public.dispatch_order_to_next_driver(v_pending_order_id);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists drivers_online_dispatch_trigger on public.drivers;
create trigger drivers_online_dispatch_trigger
  after update of is_online on public.drivers
  for each row execute function public.trigger_dispatch_when_driver_online();

-- ---------------------------------------------------------------------------
-- 7. Perbarui claim_driver_order: catat last_order_at, reset consecutive_rejects
-- ---------------------------------------------------------------------------
create or replace function public.claim_driver_order(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_order public.orders;
  v_min_deposit numeric := 0;
begin
  select * into v_driver
  from public.drivers
  where user_id = auth.uid() and status = 'active'
  limit 1;

  if v_driver.id is null then
    raise exception 'Akun driver belum aktif atau tidak ditemukan.';
  end if;

  if v_driver.cooldown_until is not null and v_driver.cooldown_until > now() then
    raise exception 'Anda sedang dalam masa jeda (cooldown) dan belum dapat mengambil order.';
  end if;

  select coalesce(driver_min_deposit, 0) into v_min_deposit
  from public.platform_settings
  where id = 1;

  if coalesce(v_driver.wallet_balance, 0) < v_min_deposit then
    raise exception 'Saldo deposit tidak mencukupi. Minimal Rp %. Silakan ajukan top-up terlebih dahulu.',
      trim(to_char(v_min_deposit, 'FM999G999G999'));
  end if;

  update public.orders
  set driver_id = v_driver.id
  where id = p_order_id
    and driver_id is null
    and status in ('cooking', 'ready')
  returning * into v_order;

  if v_order.id is null then
    raise exception 'Order sudah diambil driver lain atau tidak lagi tersedia.';
  end if;

  -- Perbarui waktu order terakhir & reset penolakan berturut-turut
  update public.drivers
  set last_order_at = now(),
      consecutive_rejects = 0
  where id = v_driver.id;

  -- Tandai tawaran untuk driver ini sebagai accepted, dan hanguskan tawaran lain jika ada
  update public.order_offers
  set status = case when driver_id = v_driver.id then 'accepted' else 'expired' end,
      responded_at = coalesce(responded_at, now())
  where order_id = p_order_id
    and status = 'offered';

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. RPC: get_my_active_order_offers (ambil tawaran eksklusif untuk driver)
--    Sekaligus membersihkan tawaran kadaluarsa & meneruskan antrean
-- ---------------------------------------------------------------------------
create or replace function public.get_my_active_order_offers()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_order_rec record;
  v_result json;
begin
  select * into v_driver
  from public.drivers
  where user_id = auth.uid() and status = 'active'
  limit 1;

  if v_driver.id is null then
    return '[]'::json;
  end if;

  -- 1) Hanguskan tawaran yang sudah lewat waktu & teruskan ke driver berikutnya
  for v_order_rec in
    select distinct o.id
    from public.orders o
    where o.driver_id is null
      and o.status in ('cooking', 'ready')
      and not exists (
        select 1 from public.order_offers of_act
        where of_act.order_id = o.id
          and of_act.status = 'offered'
          and of_act.expires_at > now()
      )
    order by o.created_at asc
    limit 10
  loop
    perform public.dispatch_order_to_next_driver(v_order_rec.id);
  end loop;

  -- 2) Kembalikan tawaran aktif milik driver ini
  select coalesce(json_agg(row_to_json(t)), '[]'::json)
  into v_result
  from (
    select
      of_row.id as offer_id,
      of_row.order_id,
      of_row.driver_id,
      of_row.status as offer_status,
      of_row.offered_at,
      of_row.expires_at,
      now() as server_now,
      jsonb_build_object(
        'id', o.id,
        'order_code', o.order_code,
        'status', o.status,
        'pickup_address', o.pickup_address,
        'dropoff_address', o.dropoff_address,
        'delivery_fee', o.delivery_fee,
        'distance_km', o.distance_km,
        'total_amount', o.total_amount,
        'payment_method', o.payment_method,
        'created_at', o.created_at,
        'branch', jsonb_build_object(
          'branch_name', b.branch_name,
          'address_text', b.address_text,
          'lat', b.lat,
          'lng', b.lng,
          'phone_wa', b.phone_wa,
          'merchants', jsonb_build_object('name', m.name)
        )
      ) as order
    from public.order_offers of_row
    join public.orders o on o.id = of_row.order_id
    left join public.merchant_branches b on b.id = o.branch_id
    left join public.merchants m on m.id = b.merchant_id
    where of_row.driver_id = v_driver.id
      and of_row.status = 'offered'
      and of_row.expires_at > now()
      and o.driver_id is null
      and o.status in ('cooking', 'ready')
    order by of_row.offered_at asc
  ) t;

  return v_result;
end;
$$;

grant execute on function public.get_my_active_order_offers() to authenticated;

-- ---------------------------------------------------------------------------
-- 9. RPC: respond_driver_offer (accept / reject / expire + sanksi cooldown)
-- ---------------------------------------------------------------------------
create or replace function public.respond_driver_offer(
  p_offer_id uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_offer public.order_offers;
  v_settings public.platform_settings;
  v_max_rejects integer := 3;
  v_cooldown_min integer := 15;
  v_min_deposit numeric := 0;
  v_other_drivers integer := 0;
  v_next_consecutive integer := 0;
  v_next_daily integer := 0;
  v_auto_offline boolean := false;
  v_cooldown_until timestamptz := null;
  v_reason text := null;
  v_claimed public.orders;
begin
  if p_action not in ('accept', 'reject', 'expire') then
    raise exception 'Aksi tawaran tidak valid.';
  end if;

  select * into v_driver
  from public.drivers
  where user_id = auth.uid() and status = 'active'
  for update;

  if v_driver.id is null then
    raise exception 'Akun driver belum aktif atau tidak ditemukan.';
  end if;

  select * into v_offer
  from public.order_offers
  where id = p_offer_id
    and driver_id = v_driver.id
  for update;

  if v_offer.id is null then
    raise exception 'Tawaran order tidak ditemukan.';
  end if;

  if v_offer.status <> 'offered' then
    return jsonb_build_object(
      'accepted', v_offer.status = 'accepted',
      'already_handled', true,
      'auto_offline', false,
      'cooldown_until', v_driver.cooldown_until
    );
  end if;

  -- Jika driver MENERIMA tawaran
  if p_action = 'accept' then
    v_claimed := public.claim_driver_order(v_offer.order_id);
    return jsonb_build_object(
      'accepted', true,
      'order_id', v_claimed.id,
      'auto_offline', false,
      'cooldown_until', null
    );
  end if;

  -- Jika driver MENOLAK atau WAKTU HABIS (expire)
  update public.order_offers
  set status = case when p_action = 'reject' then 'rejected' else 'expired' end,
      responded_at = now()
  where id = v_offer.id;

  select * into v_settings
  from public.platform_settings
  where id = 1;

  v_max_rejects := greatest(1, coalesce(v_settings.max_consecutive_rejects, 3));
  v_cooldown_min := greatest(1, coalesce(v_settings.reject_cooldown_minutes, 15));
  v_min_deposit := coalesce(v_settings.driver_min_deposit, 0);

  -- Hitung driver lain yang masih siap menerima order
  select count(*)::integer
  into v_other_drivers
  from public.drivers d
  join public.profiles p on p.id = d.user_id
  where d.id <> v_driver.id
    and d.status = 'active'
    and d.is_online = true
    and (d.cooldown_until is null or d.cooldown_until <= now())
    and coalesce(d.wallet_balance, 0) >= v_min_deposit
    and coalesce(p.is_blocked, false) = false
    and p.deleted_at is null
    and not exists (
      select 1 from public.orders o_act
      where o_act.driver_id = d.id
        and o_act.status in ('cooking', 'ready', 'delivering')
    );

  v_next_consecutive := coalesce(v_driver.consecutive_rejects, 0) + 1;
  v_next_daily := case
    when v_driver.daily_reject_date = current_date then coalesce(v_driver.daily_reject_count, 0) + 1
    else 1
  end;

  -- Sanksi: jika satu-satunya driver aktif ATAU sudah mencapai batas tolak berturut-turut
  if v_other_drivers = 0 then
    v_auto_offline := true;
    v_cooldown_until := now() + make_interval(mins => v_cooldown_min);
    v_next_consecutive := 0;
    v_reason := 'Anda menolak/melewatkan order saat menjadi satu-satunya driver aktif. Status diubah ke Offline selama ' || v_cooldown_min || ' menit.';
  elsif v_next_consecutive >= v_max_rejects then
    v_auto_offline := true;
    v_cooldown_until := now() + make_interval(mins => v_cooldown_min);
    v_next_consecutive := 0;
    v_reason := 'Anda telah melewatkan/menolak ' || v_max_rejects || ' order berturut-turut. Status diubah ke Offline selama ' || v_cooldown_min || ' menit.';
  end if;

  update public.drivers
  set consecutive_rejects = v_next_consecutive,
      daily_reject_count = v_next_daily,
      daily_reject_date = current_date,
      is_online = case when v_auto_offline then false else is_online end,
      cooldown_until = case when v_auto_offline then v_cooldown_until else cooldown_until end
  where id = v_driver.id;

  -- Langsung teruskan order ke driver berikutnya dalam antrean
  perform public.dispatch_order_to_next_driver(v_offer.order_id);

  return jsonb_build_object(
    'accepted', false,
    'auto_offline', v_auto_offline,
    'cooldown_until', v_cooldown_until,
    'consecutive_rejects', v_next_consecutive,
    'daily_reject_count', v_next_daily,
    'reason', v_reason
  );
end;
$$;

grant execute on function public.respond_driver_offer(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. RPC Admin: cabut cooldown driver secara manual
-- ---------------------------------------------------------------------------
create or replace function public.admin_clear_driver_cooldown(p_driver_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat mencabut masa jeda driver.';
  end if;

  update public.drivers
  set cooldown_until = null,
      consecutive_rejects = 0
  where id = p_driver_id;

  return true;
end;
$$;

grant execute on function public.admin_clear_driver_cooldown(uuid) to authenticated;
