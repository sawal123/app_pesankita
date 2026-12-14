-- ============================================================================
-- 0010: Hero slider beranda yang dikelola admin
-- Kolom: name (nama), image_url (url gambar), sort_order (sort), is_active
-- ============================================================================

create table if not exists public.hero_slides (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  image_url text not null,
  link_url text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists hero_slides_order_idx
  on public.hero_slides (is_active, sort_order, created_at);

alter table public.hero_slides enable row level security;

drop policy if exists "Public can view active hero slides" on public.hero_slides;
create policy "Public can view active hero slides" on public.hero_slides
  for select using (is_active = true);

drop policy if exists "Admins manage hero slides" on public.hero_slides;
create policy "Admins manage hero slides" on public.hero_slides
  for all using (public.is_admin_user())
  with check (public.is_admin_user());
