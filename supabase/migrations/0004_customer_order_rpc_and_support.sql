-- ============================================================================
-- Migration 0004: Customer Order RPC, Support Tickets, and Order-Party RLS
-- ============================================================================

-- 1. SUPPORT TICKETS TABLE
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  message text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);

alter table public.support_tickets enable row level security;

drop policy if exists "Users manage own support tickets" on public.support_tickets;
create policy "Users manage own support tickets" on public.support_tickets
  for all using (auth.uid() = user_id or public.is_admin_user())
  with check (auth.uid() = user_id or public.is_admin_user());

-- 2. RLS: Allow customers to view driver info for their own orders
drop policy if exists "Customers can view assigned driver for their orders" on public.drivers;
create policy "Customers can view assigned driver for their orders" on public.drivers
  for select using (
    exists (
      select 1 from public.orders o
      where o.driver_id = id and o.customer_id = auth.uid()
    )
  );

-- Allow order parties (customer, merchant, driver) to view basic profile info for shared orders
drop policy if exists "Order parties can view related profiles" on public.profiles;
create policy "Order parties can view related profiles" on public.profiles
  for select using (
    exists (
      select 1 from public.orders o
      left join public.drivers d on d.id = o.driver_id
      left join public.merchant_branches b on b.id = o.branch_id
      left join public.merchants m on m.id = b.merchant_id
      where (
        (o.customer_id = auth.uid() and d.user_id = profiles.id)
        or (d.user_id = auth.uid() and (o.customer_id = profiles.id or m.owner_id = profiles.id))
        or (m.owner_id = auth.uid() and (o.customer_id = profiles.id or d.user_id = profiles.id))
      )
    )
  );

-- 3. RPC: Create Customer Order (server-side price, fee, and promo validation)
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
  v_is_blocked boolean := false;
  v_branch public.merchant_branches;
  v_settings public.platform_settings;
  v_item jsonb;
  v_menu public.menus;
  v_qty int;
  v_extra numeric;
  v_unit_price numeric;
  v_subtotal numeric := 0;
  v_distance_km numeric := 1;
  v_delivery_fee numeric := 5000;
  v_app_fee numeric := 2000;
  v_discount numeric := 0;
  v_total numeric := 0;
  v_promo public.merchant_promos;
  v_order_code text;
  v_order public.orders;
begin
  if v_user_id is null then
    raise exception 'Silakan masuk terlebih dahulu untuk membuat pesanan.';
  end if;

  select is_blocked into v_is_blocked
  from public.profiles
  where id = v_user_id;

  if coalesce(v_is_blocked, false) then
    raise exception 'Akun Anda sedang dibatasi. Hubungi admin.';
  end if;

  if p_payment_method not in ('cod', 'qris') then
    raise exception 'Metode pembayaran tidak valid.';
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

  -- Calculate subtotal from authoritative menu prices
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_qty <= 0 then
      raise exception 'Jumlah item harus minimal 1.';
    end if;

    select * into v_menu
    from public.menus
    where id = (v_item->>'menu_id')::uuid
      and branch_id = p_branch_id
      and is_available = true;

    if v_menu.id is null then
      raise exception 'Salah satu menu sudah habis atau tidak tersedia.';
    end if;

    v_extra := coalesce((v_item->'selected_options'->>'extra_price')::numeric, 0);
    v_unit_price := v_menu.price + greatest(0, v_extra);
    v_subtotal := v_subtotal + (v_unit_price * v_qty);
  end loop;

  -- Haversine distance (km)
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

  v_delivery_fee := coalesce(v_settings.base_delivery_fee, 5000) +
    greatest(0, ceil(v_distance_km - coalesce(v_settings.base_distance_km, 2))) *
    coalesce(v_settings.per_km_fee, 2500);

  -- Validate promo if provided
  if p_promo_id is not null then
    select * into v_promo
    from public.merchant_promos
    where id = p_promo_id
      and branch_id = p_branch_id
      and is_active = true;

    if v_promo.id is not null and v_subtotal >= v_promo.min_order_amount then
      if v_promo.discount_type = 'percent' then
        v_discount := round(v_subtotal * v_promo.discount_value / 100.0);
      else
        v_discount := v_promo.discount_value;
      end if;
      v_discount := least(v_discount, v_subtotal);
    end if;
  end if;

  v_total := greatest(0, v_subtotal + v_delivery_fee + v_app_fee - v_discount);
  v_order_code := '#RK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.orders (
    order_code,
    service_type,
    customer_id,
    branch_id,
    status,
    pickup_address,
    pickup_lat,
    pickup_lng,
    dropoff_address,
    dropoff_lat,
    dropoff_lng,
    customer_note,
    distance_km,
    subtotal_amount,
    delivery_fee,
    app_fee,
    discount_amount,
    total_amount,
    payment_method,
    payment_status
  )
  values (
    v_order_code,
    'food',
    v_user_id,
    p_branch_id,
    'pending',
    v_branch.address_text,
    v_branch.lat,
    v_branch.lng,
    p_dropoff_address,
    p_dropoff_lat,
    p_dropoff_lng,
    nullif(trim(coalesce(p_customer_note, '')), ''),
    v_distance_km,
    v_subtotal,
    v_delivery_fee,
    v_app_fee,
    v_discount,
    v_total,
    p_payment_method,
    'unpaid'
  )
  returning * into v_order;

  -- Insert order_items snapshots
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::int;
    select * into v_menu
    from public.menus
    where id = (v_item->>'menu_id')::uuid;

    v_extra := coalesce((v_item->'selected_options'->>'extra_price')::numeric, 0);
    v_unit_price := v_menu.price + greatest(0, v_extra);

    insert into public.order_items (
      order_id,
      menu_id,
      menu_name_snapshot,
      unit_price_snapshot,
      quantity,
      selected_options,
      item_note
    )
    values (
      v_order.id,
      v_menu.id,
      v_menu.name,
      v_unit_price,
      v_qty,
      v_item->'selected_options',
      nullif(trim(coalesce(v_item->>'item_note', '')), '')
    );
  end loop;

  return v_order;
end;
$$;
