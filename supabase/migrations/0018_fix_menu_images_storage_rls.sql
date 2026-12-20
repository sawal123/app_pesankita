-- ============================================================================
-- 0018: Perbaikan RLS Storage `menu-images`
-- Bug sebelumnya di 0013:
--   Di dalam subquery `exists (select 1 from public.merchants m where ...
--   storage.foldername(name) ...)`, kolom `name` tanpa kualifikasi ter-shadow
--   oleh `m.name` (nama warung), bukan `storage.objects.name`, sehingga
--   merchant non-admin selalu ditolak dengan "new row violates row-level security policy".
-- ============================================================================

create or replace function public.can_manage_menu_image(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, storage
as $$
declare
  v_folders text[];
  v_target_id uuid;
begin
  if public.is_admin_user() then
    return true;
  end if;

  if auth.uid() is null or p_object_name is null then
    return false;
  end if;

  v_folders := storage.foldername(p_object_name);
  if array_length(v_folders, 1) < 2 then
    return false;
  end if;

  begin
    v_target_id := v_folders[2]::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  if v_folders[1] = 'merchants' then
    return exists (
      select 1 from public.merchants m
      where m.id = v_target_id
        and m.owner_id = auth.uid()
    );
  elsif v_folders[1] = 'branches' then
    return exists (
      select 1 from public.merchant_branches b
      join public.merchants m on m.id = b.merchant_id
      where b.id = v_target_id
        and m.owner_id = auth.uid()
    );
  end if;

  return false;
end;
$$;

drop policy if exists "Owners upload menu images" on storage.objects;
create policy "Owners upload menu images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'menu-images'
    and public.can_manage_menu_image(name)
  );

drop policy if exists "Owners update menu images" on storage.objects;
create policy "Owners update menu images" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'menu-images'
    and public.can_manage_menu_image(name)
  )
  with check (
    bucket_id = 'menu-images'
    and public.can_manage_menu_image(name)
  );

drop policy if exists "Owners delete menu images" on storage.objects;
create policy "Owners delete menu images" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'menu-images'
    and public.can_manage_menu_image(name)
  );
