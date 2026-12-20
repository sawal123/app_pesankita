-- ============================================================================
-- 0017: RPC Manajemen Pengguna untuk Panel Admin (/admin/users)
-- 1) admin_get_users(): daftar semua pengguna (profiles + email auth.users + statistik)
-- 2) admin_toggle_user_block(): blokir / aktifkan kembali pengguna
-- ============================================================================

create or replace function public.admin_get_users()
returns table (
  id uuid,
  email text,
  full_name text,
  phone text,
  is_customer boolean,
  is_merchant boolean,
  is_driver boolean,
  is_admin boolean,
  is_blocked boolean,
  deleted_at timestamptz,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  driver_status text,
  merchant_count bigint,
  order_count bigint
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat melihat daftar pengguna.';
  end if;

  return query
  select
    p.id,
    u.email::text,
    p.full_name,
    p.phone,
    p.is_customer,
    p.is_merchant,
    p.is_driver,
    p.is_admin,
    p.is_blocked,
    p.deleted_at,
    p.created_at,
    u.last_sign_in_at,
    d.status::text as driver_status,
    coalesce(m.cnt, 0)::bigint as merchant_count,
    coalesce(o.cnt, 0)::bigint as order_count
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join public.drivers d on d.user_id = p.id
  left join (
    select owner_id, count(*)::bigint as cnt
    from public.merchants
    group by owner_id
  ) m on m.owner_id = p.id
  left join (
    select customer_id, count(*)::bigint as cnt
    from public.orders
    group by customer_id
  ) o on o.customer_id = p.id
  order by p.created_at desc;
end;
$$;

create or replace function public.admin_toggle_user_block(
  p_user_id uuid,
  p_is_blocked boolean
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat mengubah status blokir pengguna.';
  end if;

  if p_user_id = auth.uid() and p_is_blocked then
    raise exception 'Anda tidak dapat memblokir akun Admin Anda sendiri.';
  end if;

  update public.profiles
  set is_blocked = p_is_blocked
  where id = p_user_id
  returning * into v_profile;

  if not found then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  -- Jika user adalah driver dan diblokir, paksa offline
  if p_is_blocked then
    update public.drivers
    set is_online = false
    where user_id = p_user_id;
  end if;

  return v_profile;
end;
$$;
