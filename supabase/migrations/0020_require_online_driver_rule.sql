-- ============================================================================
-- 0020: Aturan Ketersediaan Driver Online saat Pemesanan
-- 1) Kolom platform_settings.require_online_driver (default true)
-- 2) RPC get_available_driver_count() (aman untuk anon/authenticated, tanpa PII)
-- 3) Trigger orders_online_driver_guard sebelum insert order
-- ============================================================================

alter table public.platform_settings
  add column if not exists require_online_driver boolean not null default true;

create or replace function public.get_available_driver_count()
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_min_deposit numeric := 0;
  v_count integer := 0;
begin
  select coalesce(driver_min_deposit, 0)
  into v_min_deposit
  from public.platform_settings
  where id = 1;

  select count(*)::integer
  into v_count
  from public.drivers d
  join public.profiles p on p.id = d.user_id
  where d.status = 'active'
    and d.is_online = true
    and coalesce(d.wallet_balance, 0) >= v_min_deposit
    and coalesce(p.is_blocked, false) = false
    and p.deleted_at is null;

  return coalesce(v_count, 0);
end;
$$;

grant execute on function public.get_available_driver_count() to anon, authenticated;

create or replace function public.check_online_driver_before_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_require_online boolean := true;
begin
  -- Jika order sudah langsung ditugaskan ke driver tertentu, izinkan
  if new.driver_id is not null then
    return new;
  end if;

  select coalesce(require_online_driver, true)
  into v_require_online
  from public.platform_settings
  where id = 1;

  if v_require_online and public.get_available_driver_count() <= 0 then
    raise exception 'Maaf, saat ini belum ada kurir yang aktif melayani pengantaran. Silakan coba beberapa saat lagi.';
  end if;

  return new;
end;
$$;

drop trigger if exists orders_online_driver_guard on public.orders;
create trigger orders_online_driver_guard
  before insert on public.orders
  for each row execute function public.check_online_driver_before_order();
