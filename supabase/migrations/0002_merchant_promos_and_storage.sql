-- ============================================================================
-- Migration 0002: Merchant Promos table + Storage policies for menu-images
-- ============================================================================

-- 1. MERCHANT PROMOS
create table if not exists public.merchant_promos (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.merchant_branches(id) on delete cascade,
  title text not null,
  description text,
  discount_type text not null default 'percent' check (discount_type in ('percent', 'fixed')),
  discount_value numeric not null default 0 check (discount_value >= 0),
  min_order_amount numeric not null default 0 check (min_order_amount >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.merchant_promos enable row level security;

drop policy if exists "Public can read active merchant promos" on public.merchant_promos;
create policy "Public can read active merchant promos" on public.merchant_promos
  for select using (
    is_active = true
    or exists (
      select 1 from public.merchant_branches b
      join public.merchants m on m.id = b.merchant_id
      where b.id = branch_id and m.owner_id = auth.uid()
    )
    or public.is_admin_user()
  );

drop policy if exists "Owners or admin manage merchant promos" on public.merchant_promos;
create policy "Owners or admin manage merchant promos" on public.merchant_promos
  for all using (
    exists (
      select 1 from public.merchant_branches b
      join public.merchants m on m.id = b.merchant_id
      where b.id = branch_id and m.owner_id = auth.uid()
    )
    or public.is_admin_user()
  )
  with check (
    exists (
      select 1 from public.merchant_branches b
      join public.merchants m on m.id = b.merchant_id
      where b.id = branch_id and m.owner_id = auth.uid()
    )
    or public.is_admin_user()
  );

-- 2. STORAGE POLICIES FOR menu-images BUCKET
drop policy if exists "Public can view menu images" on storage.objects;
create policy "Public can view menu images"
  on storage.objects for select
  using (bucket_id = 'menu-images');

drop policy if exists "Authenticated users can upload menu images" on storage.objects;
create policy "Authenticated users can upload menu images"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'menu-images');

drop policy if exists "Authenticated users can update menu images" on storage.objects;
create policy "Authenticated users can update menu images"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'menu-images');

drop policy if exists "Authenticated users can delete menu images" on storage.objects;
create policy "Authenticated users can delete menu images"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'menu-images');
