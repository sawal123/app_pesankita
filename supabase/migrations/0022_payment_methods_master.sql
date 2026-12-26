-- ============================================================================
-- 0022: Master Metode Pembayaran (Midtrans & Manual) untuk Top-Up Saldo Driver
-- 1) Tabel public.payment_methods (kode, nama, provider, midtrans_payment_type,
--    fee_type percent/fixed, fee_value, min/max amount, urutan, status aktif)
-- 2) Seed awal: QRIS (Midtrans, 0.7%) & GoPay (Midtrans, 2%)
-- 3) Kolom pendukung Midtrans pada driver_topup_requests (siap integrasi webhook)
-- ============================================================================

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  provider text not null default 'midtrans' check (provider in ('midtrans', 'manual')),
  midtrans_payment_type text,
  fee_type text not null default 'percent' check (fee_type in ('percent', 'fixed')),
  fee_value numeric not null default 0 check (fee_value >= 0),
  min_amount numeric not null default 10000 check (min_amount >= 0),
  max_amount numeric check (max_amount is null or max_amount >= min_amount),
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_methods_code_not_empty check (length(trim(code)) > 0),
  constraint payment_methods_name_not_empty check (length(trim(name)) > 0),
  constraint payment_methods_percent_range check (fee_type <> 'percent' or fee_value <= 100)
);

create index if not exists payment_methods_active_sort_idx
  on public.payment_methods (is_active, sort_order, created_at);

alter table public.payment_methods enable row level security;

drop policy if exists "Public can read active payment methods" on public.payment_methods;
create policy "Public can read active payment methods"
  on public.payment_methods
  for select
  using (is_active = true or public.is_admin_user());

drop policy if exists "Admin manages payment methods" on public.payment_methods;
create policy "Admin manages payment methods"
  on public.payment_methods
  for all
  to authenticated
  using (public.is_admin_user())
  with check (public.is_admin_user());

-- Kolom pendukung integrasi Midtrans pada pengajuan top-up driver
alter table public.driver_topup_requests
  add column if not exists payment_method_id uuid references public.payment_methods(id) on delete set null,
  add column if not exists fee_amount numeric not null default 0,
  add column if not exists total_payable numeric,
  add column if not exists provider_order_id text,
  add column if not exists payment_url text;

-- Seed awal sesuai kebutuhan: GoPay & QRIS (Midtrans)
insert into public.payment_methods (
  code, name, provider, midtrans_payment_type,
  fee_type, fee_value, min_amount, max_amount,
  description, sort_order, is_active
)
values
  (
    'qris',
    'QRIS (Midtrans)',
    'midtrans',
    'qris',
    'percent',
    0.7,
    10000,
    5000000,
    'Scan QRIS dari semua e-wallet & mobile banking via Midtrans.',
    1,
    true
  ),
  (
    'gopay',
    'GoPay (Midtrans)',
    'midtrans',
    'gopay',
    'percent',
    2,
    10000,
    5000000,
    'Bayar instan menggunakan saldo GoPay via Midtrans.',
    2,
    true
  )
on conflict (code) do nothing;
