-- ============================================================================
-- 0002: Tambah kolom banner_url pada merchants & Storage RLS policies
-- ============================================================================

alter table public.merchants
  add column if not exists banner_url text;

-- Storage policies untuk bucket 'menu-images' (foto menu, logo, & banner warung)
drop policy if exists "Public can view menu-images" on storage.objects;
create policy "Public can view menu-images" on storage.objects
  for select using (bucket_id = 'menu-images');

drop policy if exists "Authenticated users can upload menu-images" on storage.objects;
create policy "Authenticated users can upload menu-images" on storage.objects
  for insert with check (
    bucket_id = 'menu-images' and auth.role() = 'authenticated'
  );

drop policy if exists "Authenticated users can update own menu-images" on storage.objects;
create policy "Authenticated users can update own menu-images" on storage.objects
  for update using (
    bucket_id = 'menu-images' and auth.uid() = owner
  );

drop policy if exists "Authenticated users can delete own menu-images" on storage.objects;
create policy "Authenticated users can delete own menu-images" on storage.objects
  for delete using (
    bucket_id = 'menu-images' and auth.uid() = owner
  );
