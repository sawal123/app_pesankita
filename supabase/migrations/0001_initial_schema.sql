-- ============================================================================
-- Kita Pesan / RasaKita - Initial Database Schema (Phase 1 & Phase 2 Ready)
-- Sesuai docs/SCHEMA.md & AGENTS.md (RLS aktif di semua tabel)
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. PROFILES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text unique,
  avatar_url text,
  is_customer boolean not null default true,
  is_merchant boolean not null default false,
  is_driver boolean not null default false,
  is_admin boolean not null default false,
  is_blocked boolean not null default false,
  created_at timestamptz not null default now()
);

-- Helper function untuk cek admin di RLS
create or replace function public.is_admin_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_admin = true
  );
$$;

-- Trigger otomatis buat profile saat user baru mendaftar via Supabase Auth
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
    new.phone,
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. SAVED ADDRESSES
create table if not exists public.saved_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null,
  address_text text not null,
  landmark text,
  lat double precision not null,
  lng double precision not null,
  is_default boolean not null default false
);

-- 3. DRIVERS
create table if not exists public.drivers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'rejected', 'suspended')),
  rejection_reason text,
  address_domicile text,
  vehicle_type text not null default 'motor' check (vehicle_type in ('motor', 'mobil')),
  vehicle_brand text not null,
  vehicle_year int,
  plate_number text not null unique,
  ktp_url text,
  sim_url text,
  stnk_url text,
  selfie_ktp_url text,
  is_online boolean not null default false,
  current_lat double precision,
  current_lng double precision,
  wallet_balance numeric not null default 0,
  verified_at timestamptz
);

-- 4. MERCHANTS
create table if not exists public.merchants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  slug text not null unique,
  description text,
  logo_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 5. MERCHANT BRANCHES
create table if not exists public.merchant_branches (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  branch_name text not null,
  phone_wa text not null,
  address_text text not null,
  district text,
  lat double precision not null,
  lng double precision not null,
  open_time text not null default '08:00',
  close_time text not null default '22:00',
  is_open boolean not null default true,
  is_active boolean not null default true
);

-- 6. MENUS
create table if not exists public.menus (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.merchant_branches(id) on delete cascade,
  category text not null,
  name text not null,
  description text,
  price numeric not null check (price >= 0),
  image_url text,
  options jsonb,
  is_available boolean not null default true,
  created_at timestamptz not null default now()
);

-- 7. ORDERS
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null unique,
  service_type text not null default 'food' check (service_type in ('food', 'ride')),
  customer_id uuid not null references public.profiles(id),
  branch_id uuid references public.merchant_branches(id),
  driver_id uuid references public.drivers(id),
  status text not null default 'pending',
  pickup_address text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  dropoff_address text not null,
  dropoff_lat double precision not null,
  dropoff_lng double precision not null,
  customer_note text,
  distance_km numeric not null default 0,
  subtotal_amount numeric not null default 0,
  delivery_fee numeric not null default 0,
  app_fee numeric not null default 0,
  discount_amount numeric not null default 0,
  total_amount numeric not null default 0,
  payment_method text not null default 'cod' check (payment_method in ('cod', 'qris')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  cancel_reason text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- 8. ORDER ITEMS
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_id uuid references public.menus(id) on delete set null,
  menu_name_snapshot text not null,
  unit_price_snapshot numeric not null,
  quantity int not null check (quantity > 0),
  selected_options jsonb,
  item_note text
);

-- 9. PLATFORM SETTINGS (Singleton ID = 1)
create table if not exists public.platform_settings (
  id int primary key default 1 check (id = 1),
  base_distance_km numeric not null default 2,
  base_delivery_fee numeric not null default 5000,
  per_km_fee numeric not null default 2500,
  max_driver_radius_km numeric not null default 5,
  commission_percent numeric not null default 10,
  enable_cod boolean not null default true,
  enable_qris boolean not null default true,
  service_food_active boolean not null default true,
  service_ride_active boolean not null default false
);

insert into public.platform_settings (id) values (1)
on conflict (id) do nothing;

-- 10. DRIVER WALLET LOGS
create table if not exists public.driver_wallet_logs (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  type text not null check (type in ('topup', 'commission_cut', 'bonus', 'withdraw')),
  amount numeric not null,
  description text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.saved_addresses enable row level security;
alter table public.drivers enable row level security;
alter table public.merchants enable row level security;
alter table public.merchant_branches enable row level security;
alter table public.menus enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.platform_settings enable row level security;
alter table public.driver_wallet_logs enable row level security;

-- Profiles
create policy "Users can view own profile or admin" on public.profiles
  for select using (auth.uid() = id or public.is_admin_user());
create policy "Users can update own profile" on public.profiles
  for update using (auth.uid() = id or public.is_admin_user());

-- Saved Addresses
create policy "Users manage own addresses" on public.saved_addresses
  for all using (auth.uid() = user_id or public.is_admin_user());

-- Drivers
create policy "Driver views own record or admin" on public.drivers
  for select using (auth.uid() = user_id or public.is_admin_user());
create policy "User can register as driver" on public.drivers
  for insert with check (auth.uid() = user_id);
create policy "Driver updates own online/location or admin" on public.drivers
  for update using (auth.uid() = user_id or public.is_admin_user());

-- Public Catalog (Merchants, Branches, Menus)
create policy "Public can read active merchants" on public.merchants
  for select using (is_active = true or owner_id = auth.uid() or public.is_admin_user());
create policy "Owners or admin manage merchants" on public.merchants
  for all using (owner_id = auth.uid() or public.is_admin_user());

create policy "Public can read active branches" on public.merchant_branches
  for select using (
    is_active = true
    or exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_id = auth.uid())
    or public.is_admin_user()
  );
create policy "Owners or admin manage branches" on public.merchant_branches
  for all using (
    exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_id = auth.uid())
    or public.is_admin_user()
  );

create policy "Public can read menus" on public.menus
  for select using (true);
create policy "Owners or admin manage menus" on public.menus
  for all using (
    exists (
      select 1 from public.merchant_branches b
      join public.merchants m on m.id = b.merchant_id
      where b.id = branch_id and m.owner_id = auth.uid()
    )
    or public.is_admin_user()
  );

-- Orders & Order Items
create policy "Customer, merchant, driver, or admin can view orders" on public.orders
  for select using (
    auth.uid() = customer_id
    or exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid())
    or exists (
      select 1 from public.merchant_branches b
      join public.merchants m on m.id = b.merchant_id
      where b.id = branch_id and m.owner_id = auth.uid()
    )
    or public.is_admin_user()
  );
create policy "Customer can create order" on public.orders
  for insert with check (auth.uid() = customer_id);
create policy "Involved parties or admin can update order" on public.orders
  for update using (
    auth.uid() = customer_id
    or exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid())
    or exists (
      select 1 from public.merchant_branches b
      join public.merchants m on m.id = b.merchant_id
      where b.id = branch_id and m.owner_id = auth.uid()
    )
    or public.is_admin_user()
  );

create policy "View order items for accessible orders" on public.order_items
  for select using (
    exists (select 1 from public.orders o where o.id = order_id)
  );
create policy "Customer inserts order items" on public.order_items
  for insert with check (
    exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid())
  );

-- Platform Settings
create policy "Public can read platform settings" on public.platform_settings
  for select using (true);
create policy "Only admin updates platform settings" on public.platform_settings
  for update using (public.is_admin_user());

-- Driver Wallet Logs
create policy "Driver views own wallet logs or admin" on public.driver_wallet_logs
  for select using (
    exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid())
    or public.is_admin_user()
  );

-- ============================================================================
-- STORAGE BUCKETS
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('menu-images', 'menu-images', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('driver-documents', 'driver-documents', false)
on conflict (id) do nothing;
