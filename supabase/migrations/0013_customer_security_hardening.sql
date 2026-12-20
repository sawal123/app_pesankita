-- ============================================================================
-- 0013: Hardening keamanan role customer/user
-- 1) Trigger penjaga kolom sensitif (profiles, drivers, orders)
-- 2) RLS orders/order_items: hapus INSERT/UPDATE langsung customer, semua
--    transisi lewat RPC security definer
-- 3) RLS support_tickets & storage menu-images diperketat
-- 4) Kolom sensitif tabel drivers tidak lagi bisa dibaca via REST
--    (diakses lewat RPC security definer untuk driver/admin)
-- 5) create_customer_order: validasi ekstra (promo wajib valid, extra_price
--    divalidasi, metode pembayaran aktif, radius layanan, kode order retry)
-- 6) RPC cancel_customer_order baru
-- ============================================================================

-- ---------------------------------------------------------------------------
-- A. CHECK constraint status order
-- ---------------------------------------------------------------------------
alter table public.orders
  drop constraint if exists orders_status_check;
alter table public.orders
  add constraint orders_status_check
  check (status in ('pending', 'cooking', 'ready', 'delivering', 'completed', 'cancelled'));

-- ---------------------------------------------------------------------------
-- B. Helper: cek profil sudah dihapus (security definer, anti rekursi RLS)
-- ---------------------------------------------------------------------------
create or replace function public.profile_is_deleted(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select deleted_at is not null from public.profiles where id = p_user_id),
    true
  );
$$;

-- ---------------------------------------------------------------------------
-- C. Trigger penjaga kolom profiles (role tidak bisa diubah user biasa)
-- ---------------------------------------------------------------------------
create or replace function public.protect_profiles_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon')
     and not public.is_admin_user() then
    if tg_op = 'UPDATE' then
      if old.deleted_at is not null then
        raise exception 'Akun sudah dihapus.';
      end if;
      if new.deleted_at is not null then
        raise exception 'Tidak dapat mengubah status penghapusan akun.';
      end if;
      if new.is_admin is distinct from old.is_admin
         or new.is_merchant is distinct from old.is_merchant
         or new.is_driver is distinct from old.is_driver
         or new.is_customer is distinct from old.is_customer
         or new.is_blocked is distinct from old.is_blocked then
        raise exception 'Perubahan hak akses akun tidak diizinkan.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_column_guard on public.profiles;
create trigger profiles_column_guard
  before update on public.profiles
  for each row execute function public.protect_profiles_columns();

-- ---------------------------------------------------------------------------
-- D. Trigger penjaga kolom drivers (status & saldo tidak bisa diubah user)
-- ---------------------------------------------------------------------------
create or replace function public.protect_drivers_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon')
     and not public.is_admin_user() then
    if tg_op = 'INSERT' then
      new.status := 'pending';
      new.wallet_balance := 0;
      new.verified_at := null;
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
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists drivers_column_guard on public.drivers;
create trigger drivers_column_guard
  before insert or update on public.drivers
  for each row execute function public.protect_drivers_columns();

-- ---------------------------------------------------------------------------
-- E. Trigger penjaga kolom orders (kolom finansial aman dari REST langsung)
-- ---------------------------------------------------------------------------
create or replace function public.protect_orders_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon')
     and not public.is_admin_user() then
    if new.order_code is distinct from old.order_code
       or new.service_type is distinct from old.service_type
       or new.customer_id is distinct from old.customer_id
       or new.branch_id is distinct from old.branch_id
       or new.driver_id is distinct from old.driver_id
       or new.payment_status is distinct from old.payment_status
       or new.paid_at is distinct from old.paid_at
       or new.subtotal_amount is distinct from old.subtotal_amount
       or new.delivery_fee is distinct from old.delivery_fee
       or new.app_fee is distinct from old.app_fee
       or new.discount_amount is distinct from old.discount_amount
       or new.total_amount is distinct from old.total_amount
       or new.distance_km is distinct from old.distance_km then
      raise exception 'Perubahan data order ini tidak diizinkan.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_column_guard on public.orders;
create trigger orders_column_guard
  before update on public.orders
  for each row execute function public.protect_orders_columns();

-- ---------------------------------------------------------------------------
-- F. RLS orders: hapus INSERT & UPDATE langsung untuk customer
-- ---------------------------------------------------------------------------
drop policy if exists "Customer can create order" on public.orders;
drop policy if exists "Involved parties or admin can update order" on public.orders;

create policy "Drivers can update assigned orders" on public.orders
  for update using (
    exists (
      select 1 from public.drivers d
      where d.id = driver_id and d.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.drivers d
      where d.id = driver_id and d.user_id = auth.uid()
    )
  );

create policy "Merchants can update branch orders" on public.orders
  for update using (
    exists (
      select 1 from public.merchant_branches b
      join public.merchants m on m.id = b.merchant_id
      where b.id = branch_id and m.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.merchant_branches b
      join public.merchants m on m.id = b.merchant_id
      where b.id = branch_id and m.owner_id = auth.uid()
    )
  );

create policy "Admins can update orders" on public.orders
  for update using (public.is_admin_user())
  with check (public.is_admin_user());

-- order_items: hanya dibuat lewat RPC security definer
drop policy if exists "Customer inserts order items" on public.order_items;

-- ---------------------------------------------------------------------------
-- G. RLS profiles & saved_addresses & support_tickets: tambah guard deleted
-- ---------------------------------------------------------------------------
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles
  for update
  using (auth.uid() = id or public.is_admin_user())
  with check (auth.uid() = id or public.is_admin_user());

drop policy if exists "User can register as driver" on public.drivers;
create policy "User can register as driver" on public.drivers
  for insert with check (auth.uid() = user_id or public.is_admin_user());

drop policy if exists "Users manage own addresses" on public.saved_addresses;
create policy "Users manage own addresses" on public.saved_addresses
  for all
  using (
    public.is_admin_user()
    or (auth.uid() = user_id and not public.profile_is_deleted(auth.uid()))
  )
  with check (
    public.is_admin_user()
    or (auth.uid() = user_id and not public.profile_is_deleted(auth.uid()))
  );

drop policy if exists "Users manage own support tickets" on public.support_tickets;
create policy "Users view own support tickets" on public.support_tickets
  for select using (auth.uid() = user_id or public.is_admin_user());
create policy "Users insert own support tickets" on public.support_tickets
  for insert with check (
    auth.uid() = user_id and not public.profile_is_deleted(auth.uid())
  );
create policy "Admins update support tickets" on public.support_tickets
  for update using (public.is_admin_user());
create policy "Users delete own support tickets" on public.support_tickets
  for delete using (auth.uid() = user_id or public.is_admin_user());

-- ---------------------------------------------------------------------------
-- H. Storage menu-images: hanya pemilik warung / admin
--    (buang juga policy lama dari 0002 & 0006 dengan nama berbeda)
-- ---------------------------------------------------------------------------
drop policy if exists "Authenticated users can upload menu images" on storage.objects;
drop policy if exists "Authenticated users can update menu images" on storage.objects;
drop policy if exists "Authenticated users can delete menu images" on storage.objects;
drop policy if exists "Authenticated users can upload menu-images" on storage.objects;
drop policy if exists "Authenticated users can update own menu-images" on storage.objects;
drop policy if exists "Authenticated users can delete own menu-images" on storage.objects;

create policy "Owners upload menu images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'menu-images'
    and (
      public.is_admin_user()
      or (
        (storage.foldername(name))[1] = 'merchants'
        and exists (
          select 1 from public.merchants m
          where m.id = ((storage.foldername(name))[2])::uuid
            and m.owner_id = auth.uid()
        )
      )
      or (
        (storage.foldername(name))[1] = 'branches'
        and exists (
          select 1 from public.merchant_branches b
          join public.merchants m on m.id = b.merchant_id
          where b.id = ((storage.foldername(name))[2])::uuid
            and m.owner_id = auth.uid()
        )
      )
    )
  );

create policy "Owners update menu images" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'menu-images'
    and (
      public.is_admin_user()
      or (
        (storage.foldername(name))[1] = 'merchants'
        and exists (
          select 1 from public.merchants m
          where m.id = ((storage.foldername(name))[2])::uuid
            and m.owner_id = auth.uid()
        )
      )
      or (
        (storage.foldername(name))[1] = 'branches'
        and exists (
          select 1 from public.merchant_branches b
          join public.merchants m on m.id = b.merchant_id
          where b.id = ((storage.foldername(name))[2])::uuid
            and m.owner_id = auth.uid()
        )
      )
    )
  );

create policy "Owners delete menu images" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'menu-images'
    and (
      public.is_admin_user()
      or (
        (storage.foldername(name))[1] = 'merchants'
        and exists (
          select 1 from public.merchants m
          where m.id = ((storage.foldername(name))[2])::uuid
            and m.owner_id = auth.uid()
        )
      )
      or (
        (storage.foldername(name))[1] = 'branches'
        and exists (
          select 1 from public.merchant_branches b
          join public.merchants m on m.id = b.merchant_id
          where b.id = ((storage.foldername(name))[2])::uuid
            and m.owner_id = auth.uid()
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- I. Kolom sensitif tabel drivers tidak terbaca via REST
--    (diakses driver via get_my_driver_full, admin via admin_get_drivers)
-- ---------------------------------------------------------------------------
revoke select on public.drivers from anon, authenticated;
grant select (
  id, user_id, status, rejection_reason,
  vehicle_type, vehicle_brand, vehicle_year, plate_number,
  is_online, verified_at
) on public.drivers to authenticated;

create or replace function public.get_my_driver_full(p_user_id uuid)
returns public.drivers
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_driver public.drivers;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then
    raise exception 'Akses ditolak.';
  end if;

  select * into v_driver
  from public.drivers
  where user_id = p_user_id
  limit 1;

  return v_driver;
end;
$$;

create or replace function public.admin_get_drivers()
returns json
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(json_agg(row_to_json(t)), '[]'::json)
  from (
    select
      d.*,
      jsonb_build_object('full_name', p.full_name, 'phone', p.phone) as profiles
    from public.drivers d
    left join public.profiles p on p.id = d.user_id
    where public.is_admin_user()
    order by d.verified_at asc nulls first
  ) t;
$$;

create or replace function public.admin_get_pending_topups()
returns json
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(json_agg(row_to_json(t)), '[]'::json)
  from (
    select
      r.*,
      jsonb_build_object(
        'id', d.id,
        'plate_number', d.plate_number,
        'wallet_balance', d.wallet_balance,
        'profiles', jsonb_build_object('full_name', p.full_name, 'phone', p.phone)
      ) as drivers
    from public.driver_topup_requests r
    join public.drivers d on d.id = r.driver_id
    left join public.profiles p on p.id = d.user_id
    where public.is_admin_user() and r.status = 'pending'
    order by r.created_at asc
  ) t;
$$;

-- ---------------------------------------------------------------------------
-- J. handle_new_user: baca phone dari metadata + aman terhadap duplikat
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.phone, new.raw_user_meta_data->>'phone'),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
exception
  when unique_violation then
    -- Nomor HP sudah dipakai pengguna lain: daftarkan profil tanpa HP
    insert into public.profiles (id, full_name, avatar_url)
    values (
      new.id,
      coalesce(new.raw_user_meta_data->>'full_name', ''),
      new.raw_user_meta_data->>'avatar_url'
    )
    on conflict (id) do nothing;
    return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- K. create_customer_order (hardened): promo wajib valid, extra_price
--    divalidasi, metode pembayaran aktif, radius layanan, retry kode order
-- ---------------------------------------------------------------------------
create or replace function public.create_customer_order(
  p_branch_id uuid,
  p_dropoff_address text,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision,
  p_customer_note text default null,
  p_payment_method text default 'cod',
  p_promo_id uuid default null,
  p_items jsonb default '[]'::jsonb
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
  v_distance_km numeric := 1;
  v_delivery_fee numeric := 5000;
  v_app_fee numeric := 2000;
  v_discount numeric := 0;
  v_total numeric := 0;
  v_promo public.merchant_promos;
  v_order_code text;
  v_order public.orders;
  v_attempt int := 0;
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

  -- Hitung subtotal dari harga menu resmi + validasi opsi tambahan
  for v_item in select * from jsonb_array_elements(p_items)
  loop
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
      and is_available = true;

    if v_menu.id is null then
      raise exception 'Salah satu menu sudah habis atau tidak tersedia.';
    end if;

    -- Extra price dihitung ulang dari menus.options (otoritas server).
    -- Bila merchant belum mengisi options, hanya mengizinkan konvensi lama:
    -- Rp 0 atau Rp 2.000 (level pedas), untuk mencegah inflasi subtotal.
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

    v_unit_price := v_menu.price + greatest(0, coalesce(v_extra, 0));
    v_subtotal := v_subtotal + (v_unit_price * v_qty);
    v_price_map := v_price_map || jsonb_build_object(v_menu.id::text, v_unit_price);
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

  v_app_fee := 2000;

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
        customer_note, distance_km, subtotal_amount, delivery_fee,
        app_fee, discount_amount, total_amount, payment_method, payment_status
      )
      values (
        v_order_code, 'food', v_user_id, p_branch_id, 'pending',
        v_branch.address_text, v_branch.lat, v_branch.lng,
        p_dropoff_address, p_dropoff_lat, p_dropoff_lng,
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
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::int;
    select * into v_menu
    from public.menus
    where id = (v_item->>'menu_id')::uuid;

    if v_menu.id is null then
      raise exception 'Menu tidak ditemukan. Silakan coba lagi.';
    end if;

    v_unit_price := coalesce((v_price_map->>(v_menu.id::text))::numeric, v_menu.price);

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

-- ---------------------------------------------------------------------------
-- L. RPC pembatalan order oleh customer (hanya status pending)
-- ---------------------------------------------------------------------------
create or replace function public.cancel_customer_order(
  p_order_id uuid,
  p_reason text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null then
    raise exception 'Order tidak ditemukan.';
  end if;

  if v_order.customer_id <> auth.uid() then
    raise exception 'Anda tidak dapat membatalkan order ini.';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'Order tidak dapat dibatalkan pada status saat ini.';
  end if;

  update public.orders
  set status = 'cancelled',
      cancel_reason = coalesce(nullif(trim(p_reason), ''), 'Dibatalkan oleh Pelanggan')
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- M. Guard deleted_at pada RPC claim & konfirmasi pembayaran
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
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and deleted_at is null
  ) then
    raise exception 'Akun sudah dihapus.';
  end if;

  select * into v_driver
  from public.drivers
  where user_id = auth.uid() and status = 'active'
  limit 1;

  if v_driver.id is null then
    raise exception 'Akun driver belum aktif atau tidak ditemukan.';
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

  return v_order;
end;
$$;

create or replace function public.mark_order_paid(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver_id uuid;
  v_order public.orders;
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and deleted_at is null
  ) then
    raise exception 'Akun sudah dihapus.';
  end if;

  select id into v_driver_id
  from public.drivers
  where user_id = auth.uid()
  limit 1;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null then
    raise exception 'Order tidak ditemukan.';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'Order sudah dibatalkan.';
  end if;

  if not (
    public.is_admin_user()
    or (v_driver_id is not null and v_order.driver_id = v_driver_id)
  ) then
    raise exception 'Hanya driver yang ditugaskan atau admin yang dapat mengonfirmasi pembayaran.';
  end if;

  if v_order.payment_status = 'paid' then
    return v_order;
  end if;

  update public.orders
  set payment_status = 'paid',
      paid_at = now()
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- N. Anonimisasi data customer (transaksional, dipakai edge function)
-- ---------------------------------------------------------------------------
create or replace function public.anonymize_customer_orders(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.orders
  set dropoff_address = 'Alamat dihapus',
      dropoff_lat = 0,
      dropoff_lng = 0,
      customer_note = null
  where customer_id = p_user_id;

  update public.order_items
  set item_note = null
  where order_id in (
    select id from public.orders where customer_id = p_user_id
  );
end;
$$;
