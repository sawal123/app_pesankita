-- ============================================================================
-- 0014: Hardening role Admin & RPC operasional atomik
-- 1) is_admin_user() cek is_blocked = false & deleted_at is null
-- 2) CHECK constraint pada platform_settings
-- 3) Trigger cek service_food_active / service_ride_active saat insert order
-- 4) RPC admin_update_order_status (potong komisi & app_fee, cegah revert)
-- 5) RPC admin_assign_order_driver (validasi status, deposit, & kesibukan)
-- 6) RPC admin_verify_driver (sinkron is_online & profiles.is_driver)
-- 7) RPC admin_create_merchant_with_branch (atomik + aktifkan is_merchant)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- A. Hardening helper is_admin_user()
-- ---------------------------------------------------------------------------
create or replace function public.is_admin_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and is_admin = true
      and coalesce(is_blocked, false) = false
      and deleted_at is null
  );
$$;

-- ---------------------------------------------------------------------------
-- B. Constraint validitas pada platform_settings
-- ---------------------------------------------------------------------------
update public.platform_settings
set base_distance_km = greatest(0, base_distance_km),
    base_delivery_fee = greatest(0, base_delivery_fee),
    per_km_fee = greatest(0, per_km_fee),
    max_driver_radius_km = greatest(1, max_driver_radius_km),
    commission_percent = least(100, greatest(0, commission_percent)),
    driver_min_deposit = greatest(0, driver_min_deposit),
    enable_cod = case when not enable_cod and not enable_qris then true else enable_cod end
where id = 1;

alter table public.platform_settings
  drop constraint if exists platform_settings_values_check;
alter table public.platform_settings
  add constraint platform_settings_values_check
  check (
    base_distance_km >= 0
    and base_delivery_fee >= 0
    and per_km_fee >= 0
    and max_driver_radius_km > 0
    and commission_percent >= 0
    and commission_percent <= 100
    and driver_min_deposit >= 0
    and (enable_cod = true or enable_qris = true)
  );

-- ---------------------------------------------------------------------------
-- C. Trigger cek status layanan aktif sebelum order dibuat
-- ---------------------------------------------------------------------------
create or replace function public.check_service_active_before_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.platform_settings;
begin
  select * into v_settings
  from public.platform_settings
  where id = 1;

  if new.service_type = 'food' and coalesce(v_settings.service_food_active, true) = false then
    raise exception 'Layanan pesan antar makanan sedang dinonaktifkan sementara.';
  end if;

  if new.service_type = 'ride' and coalesce(v_settings.service_ride_active, false) = false then
    raise exception 'Layanan ojek belum diaktifkan.';
  end if;

  return new;
end;
$$;

drop trigger if exists orders_service_active_guard on public.orders;
create trigger orders_service_active_guard
  before insert on public.orders
  for each row execute function public.check_service_active_before_order();

-- ---------------------------------------------------------------------------
-- D. RPC: Admin ubah status order secara aman & atomik
-- ---------------------------------------------------------------------------
create or replace function public.admin_update_order_status(
  p_order_id uuid,
  p_status text,
  p_cancel_reason text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_commission_pct numeric := 10;
  v_commission numeric := 0;
  v_app_fee numeric := 0;
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat mengubah status pesanan.';
  end if;

  if p_status not in ('pending', 'cooking', 'ready', 'delivering', 'completed', 'cancelled') then
    raise exception 'Status pesanan tidak valid.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null then
    raise exception 'Pesanan tidak ditemukan.';
  end if;

  if v_order.status = p_status then
    return v_order;
  end if;

  if v_order.status in ('completed', 'cancelled') then
    raise exception 'Pesanan yang sudah selesai atau dibatalkan tidak dapat diubah statusnya.';
  end if;

  if p_status = 'completed' then
    if v_order.payment_status <> 'paid' then
      raise exception 'Konfirmasi pembayaran lunas terlebih dahulu sebelum menyelesaikan pesanan.';
    end if;

    update public.orders
    set status = 'completed',
        completed_at = now()
    where id = p_order_id
    returning * into v_order;

    if v_order.driver_id is not null then
      select coalesce(commission_percent, 10) into v_commission_pct
      from public.platform_settings
      where id = 1;

      v_commission := round(coalesce(v_order.delivery_fee, 0) * v_commission_pct / 100.0);

      if v_order.payment_method = 'cod' then
        v_app_fee := coalesce(v_order.app_fee, 0);
      end if;

      if v_commission > 0 and not exists (
        select 1 from public.driver_wallet_logs
        where order_id = v_order.id and type = 'commission_cut'
      ) then
        update public.drivers
        set wallet_balance = wallet_balance - v_commission
        where id = v_order.driver_id;

        insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
        values (
          v_order.driver_id,
          v_order.id,
          'commission_cut',
          -v_commission,
          'Potongan Komisi (' || v_commission_pct || '%) Order ' || v_order.order_code || ' (Admin)'
        );
      end if;

      if v_app_fee > 0 and not exists (
        select 1 from public.driver_wallet_logs
        where order_id = v_order.id and type = 'app_fee_cut'
      ) then
        update public.drivers
        set wallet_balance = wallet_balance - v_app_fee
        where id = v_order.driver_id;

        insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
        values (
          v_order.driver_id,
          v_order.id,
          'app_fee_cut',
          -v_app_fee,
          'Potongan Biaya Layanan Order ' || v_order.order_code || ' (Admin)'
        );
      end if;
    end if;
  elsif p_status = 'cancelled' then
    update public.orders
    set status = 'cancelled',
        cancel_reason = coalesce(nullif(trim(p_cancel_reason), ''), 'Dibatalkan oleh Admin')
    where id = p_order_id
    returning * into v_order;
  else
    update public.orders
    set status = p_status
    where id = p_order_id
    returning * into v_order;
  end if;

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- E. RPC: Admin tugaskan driver manual dengan validasi penuh
-- ---------------------------------------------------------------------------
create or replace function public.admin_assign_order_driver(
  p_order_id uuid,
  p_driver_id uuid
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_driver public.drivers;
  v_min_deposit numeric := 0;
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat menugaskan driver.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null then
    raise exception 'Pesanan tidak ditemukan.';
  end if;

  if v_order.status in ('completed', 'cancelled') then
    raise exception 'Tidak dapat menugaskan driver pada pesanan yang sudah selesai atau dibatalkan.';
  end if;

  select * into v_driver
  from public.drivers
  where id = p_driver_id
  for update;

  if v_driver.id is null or v_driver.status <> 'active' then
    raise exception 'Driver tidak ditemukan atau belum berstatus aktif.';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = v_driver.user_id
      and deleted_at is null
      and coalesce(is_blocked, false) = false
  ) then
    raise exception 'Akun driver sudah diblokir atau dihapus.';
  end if;

  select coalesce(driver_min_deposit, 0) into v_min_deposit
  from public.platform_settings
  where id = 1;

  if coalesce(v_driver.wallet_balance, 0) < v_min_deposit then
    raise exception 'Saldo deposit driver belum memenuhi minimal Rp %.',
      trim(to_char(v_min_deposit, 'FM999G999G999'));
  end if;

  if exists (
    select 1 from public.orders
    where driver_id = p_driver_id
      and id <> p_order_id
      and status not in ('completed', 'cancelled')
  ) then
    raise exception 'Driver masih menangani pesanan aktif lain.';
  end if;

  update public.orders
  set driver_id = p_driver_id
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- F. RPC: Admin verifikasi / suspend / reject driver secara atomik
-- ---------------------------------------------------------------------------
create or replace function public.admin_verify_driver(
  p_driver_id uuid,
  p_status text,
  p_rejection_reason text default null
)
returns public.drivers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_reason text := nullif(trim(coalesce(p_rejection_reason, '')), '');
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat memverifikasi driver.';
  end if;

  if p_status not in ('pending', 'active', 'rejected', 'suspended') then
    raise exception 'Status driver tidak valid.';
  end if;

  if p_status = 'rejected' and v_reason is null then
    raise exception 'Alasan penolakan wajib diisi.';
  end if;

  select * into v_driver
  from public.drivers
  where id = p_driver_id
  for update;

  if v_driver.id is null then
    raise exception 'Data driver tidak ditemukan.';
  end if;

  update public.drivers
  set status = p_status,
      rejection_reason = case when p_status = 'rejected' then v_reason else null end,
      verified_at = case when p_status = 'active' then coalesce(verified_at, now()) else verified_at end,
      is_online = case when p_status <> 'active' then false else is_online end
  where id = p_driver_id
  returning * into v_driver;

  update public.profiles
  set is_driver = (p_status = 'active')
  where id = v_driver.user_id;

  return v_driver;
end;
$$;

-- ---------------------------------------------------------------------------
-- G. RPC: Admin buat Warung + Cabang pertama secara atomik + aktifkan is_merchant
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_merchant_with_branch(
  p_owner_id uuid,
  p_name text,
  p_slug text,
  p_description text default null,
  p_branch_name text default 'Pusat',
  p_phone_wa text default '',
  p_address_text text default '',
  p_district text default null,
  p_lat double precision default -6.2607,
  p_lng double precision default 106.8131,
  p_open_time text default '08:00',
  p_close_time text default '22:00'
)
returns public.merchants
language plpgsql
security definer
set search_path = public
as $$
declare
  v_merchant public.merchants;
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat mendaftarkan warung.';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = p_owner_id and deleted_at is null
  ) then
    raise exception 'Akun pemilik warung tidak ditemukan.';
  end if;

  insert into public.merchants (owner_id, name, slug, description, is_active)
  values (
    p_owner_id,
    trim(p_name),
    trim(p_slug),
    nullif(trim(coalesce(p_description, '')), ''),
    true
  )
  returning * into v_merchant;

  insert into public.merchant_branches (
    merchant_id, branch_name, phone_wa, address_text, district,
    lat, lng, open_time, close_time, is_open, is_active
  )
  values (
    v_merchant.id,
    trim(p_branch_name),
    trim(p_phone_wa),
    trim(p_address_text),
    nullif(trim(coalesce(p_district, '')), ''),
    p_lat,
    p_lng,
    coalesce(nullif(trim(p_open_time), ''), '08:00'),
    coalesce(nullif(trim(p_close_time), ''), '22:00'),
    true,
    true
  );

  update public.profiles
  set is_merchant = true
  where id = p_owner_id;

  return v_merchant;
end;
$$;
