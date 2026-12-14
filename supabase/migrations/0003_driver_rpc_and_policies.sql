-- ============================================================================
-- Migration 0003: Driver RLS, RPCs (claim_driver_order, complete_driver_delivery,
-- driver_wallet_transaction), and Storage policies for driver-documents
-- ============================================================================

-- 1. ORDERS RLS: Active drivers can view unassigned orders ready for pickup
drop policy if exists "Active drivers can view available orders" on public.orders;
create policy "Active drivers can view available orders" on public.orders
  for select using (
    driver_id is null
    and status in ('cooking', 'ready')
    and exists (
      select 1 from public.drivers d
      where d.user_id = auth.uid() and d.status = 'active'
    )
  );

-- 2. RPC: Atomic claim order by active driver
create or replace function public.claim_driver_order(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver_id uuid;
  v_order public.orders;
begin
  select id into v_driver_id
  from public.drivers
  where user_id = auth.uid() and status = 'active'
  limit 1;

  if v_driver_id is null then
    raise exception 'Akun driver belum aktif atau tidak ditemukan.';
  end if;

  update public.orders
  set driver_id = v_driver_id
  where id = p_order_id
    and driver_id is null
    and status in ('cooking', 'ready')
  returning * into v_order;

  if v_order.id is null then
    raise exception 'Order sudah diambil driver lain atau tidak lagi tersedia.';
  end if;

  return v_order;
end;
$$;

-- 3. RPC: Complete delivery & deduct platform commission atomically
create or replace function public.complete_driver_delivery(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_order public.orders;
  v_commission_pct numeric := 10;
  v_commission numeric := 0;
begin
  select * into v_driver
  from public.drivers
  where user_id = auth.uid()
  limit 1;

  if v_driver.id is null then
    raise exception 'Data driver tidak ditemukan.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
    and driver_id = v_driver.id
  for update;

  if v_order.id is null then
    raise exception 'Order tidak ditemukan atau bukan milik Anda.';
  end if;

  if v_order.status = 'completed' then
    return v_order;
  end if;

  if v_order.status <> 'delivering' then
    raise exception 'Order harus dalam status diantar sebelum diselesaikan.';
  end if;

  select coalesce(commission_percent, 10) into v_commission_pct
  from public.platform_settings
  where id = 1;

  v_commission := round(coalesce(v_order.delivery_fee, 0) * v_commission_pct / 100.0);

  update public.orders
  set status = 'completed',
      payment_status = 'paid',
      completed_at = now()
  where id = p_order_id
  returning * into v_order;

  if v_commission > 0 then
    update public.drivers
    set wallet_balance = wallet_balance - v_commission
    where id = v_driver.id;

    insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
    values (
      v_driver.id,
      v_order.id,
      'commission_cut',
      -v_commission,
      'Potongan Komisi (' || v_commission_pct || '%) Order ' || v_order.order_code
    );
  end if;

  return v_order;
end;
$$;

-- 4. RPC: Driver Wallet Top-up / Withdraw
create or replace function public.driver_wallet_transaction(
  p_type text,
  p_amount numeric,
  p_description text default null
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_delta numeric;
  v_new_balance numeric;
begin
  if p_type not in ('topup', 'withdraw') then
    raise exception 'Tipe transaksi tidak valid.';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal transaksi harus lebih dari 0.';
  end if;

  select * into v_driver
  from public.drivers
  where user_id = auth.uid()
  for update;

  if v_driver.id is null then
    raise exception 'Data driver tidak ditemukan.';
  end if;

  if p_type = 'withdraw' and v_driver.wallet_balance < p_amount then
    raise exception 'Saldo dompet tidak mencukupi untuk penarikan.';
  end if;

  v_delta := case when p_type = 'topup' then p_amount else -p_amount end;

  update public.drivers
  set wallet_balance = wallet_balance + v_delta
  where id = v_driver.id
  returning wallet_balance into v_new_balance;

  insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
  values (
    v_driver.id,
    null,
    p_type,
    v_delta,
    coalesce(
      p_description,
      case when p_type = 'topup' then 'Top-Up Saldo Deposit' else 'Penarikan Dana Driver' end
    )
  );

  return v_new_balance;
end;
$$;

-- 5. STORAGE POLICIES FOR driver-documents BUCKET
drop policy if exists "Drivers and admins can view driver documents" on storage.objects;
create policy "Drivers and admins can view driver documents"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'driver-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin_user()
    )
  );

drop policy if exists "Drivers can upload own documents" on storage.objects;
create policy "Drivers can upload own documents"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'driver-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Drivers can update own documents" on storage.objects;
create policy "Drivers can update own documents"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'driver-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Drivers can delete own documents" on storage.objects;
create policy "Drivers can delete own documents"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'driver-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
