-- ============================================================================
-- Migration 0005: Fix RLS infinite recursion between profiles, orders, drivers
-- Menggunakan SECURITY DEFINER helper functions agar query RLS tidak rekursif
-- ============================================================================

-- 1. Helper function untuk cek apakah customer boleh melihat data driver order-nya
create or replace function public.can_customer_view_driver(target_driver_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.orders o
    where o.driver_id = target_driver_id
      and o.customer_id = auth.uid()
  );
$$;

drop policy if exists "Customers can view assigned driver for their orders" on public.drivers;
create policy "Customers can view assigned driver for their orders" on public.drivers
  for select using (public.can_customer_view_driver(id));

-- 2. Helper function untuk cek apakah pihak terkait order boleh melihat profil lawan transaksi
create or replace function public.can_view_profile(target_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.orders o
    left join public.drivers d on d.id = o.driver_id
    left join public.merchant_branches b on b.id = o.branch_id
    left join public.merchants m on m.id = b.merchant_id
    where (
      (o.customer_id = auth.uid() and d.user_id = target_profile_id)
      or (d.user_id = auth.uid() and (o.customer_id = target_profile_id or m.owner_id = target_profile_id))
      or (m.owner_id = auth.uid() and (o.customer_id = target_profile_id or d.user_id = target_profile_id))
    )
  );
$$;

drop policy if exists "Order parties can view related profiles" on public.profiles;
create policy "Order parties can view related profiles" on public.profiles
  for select using (public.can_view_profile(id));
