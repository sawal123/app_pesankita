-- ============================================================================
-- 0019: Master Kategori Menu per Merchant
-- Memungkinkan setiap mitra warung mengelola daftar kategori menunya sendiri.
-- ============================================================================

create table if not exists public.merchant_categories (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint merchant_categories_name_not_empty check (length(trim(name)) > 0)
);

create unique index if not exists merchant_categories_merchant_name_uidx
  on public.merchant_categories (merchant_id, lower(trim(name)));

create index if not exists merchant_categories_merchant_sort_idx
  on public.merchant_categories (merchant_id, sort_order, created_at);

alter table public.merchant_categories enable row level security;

drop policy if exists "Public can read merchant categories" on public.merchant_categories;
create policy "Public can read merchant categories"
  on public.merchant_categories
  for select
  using (true);

drop policy if exists "Owners or admin manage merchant categories" on public.merchant_categories;
create policy "Owners or admin manage merchant categories"
  on public.merchant_categories
  for all
  to authenticated
  using (
    exists (
      select 1 from public.merchants m
      where m.id = merchant_categories.merchant_id
        and m.owner_id = auth.uid()
    )
    or public.is_admin_user()
  )
  with check (
    exists (
      select 1 from public.merchants m
      where m.id = merchant_categories.merchant_id
        and m.owner_id = auth.uid()
    )
    or public.is_admin_user()
  );

-- Backfill kategori dari menu yang sudah ada agar warung lama langsung punya master kategori
insert into public.merchant_categories (merchant_id, name, sort_order)
select
  b.merchant_id,
  trim(mn.category) as name,
  row_number() over (partition by b.merchant_id order by min(mn.created_at)) - 1 as sort_order
from public.menus mn
join public.merchant_branches b on b.id = mn.branch_id
where length(trim(coalesce(mn.category, ''))) > 0
group by b.merchant_id, trim(mn.category)
on conflict (merchant_id, lower(trim(name))) do nothing;
