-- ============================================================================
-- 0012: Guard penghapusan akun untuk RPC driver
-- Mencegah JWT yang masih valid (±1 jam setelah soft-delete) memakai RPC
-- dompet / menyelesaikan order setelah akun dihapus (profiles.deleted_at).
-- ============================================================================

-- 1. RPC dompet (penarikan): tolak jika akun sudah dihapus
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
  v_new_balance numeric;
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and deleted_at is null
  ) then
    raise exception 'Akun sudah dihapus.';
  end if;

  if p_type <> 'withdraw' then
    raise exception 'Top-up deposit harus diajukan dan disetujui admin.';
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

  if v_driver.wallet_balance < p_amount then
    raise exception 'Saldo deposit tidak mencukupi untuk penarikan.';
  end if;

  update public.drivers
  set wallet_balance = wallet_balance - p_amount
  where id = v_driver.id
  returning wallet_balance into v_new_balance;

  insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
  values (
    v_driver.id,
    null,
    'withdraw',
    -p_amount,
    coalesce(p_description, 'Penarikan Saldo Deposit')
  );

  return v_new_balance;
end;
$$;

-- 2. Penyelesaian order: tolak jika akun sudah dihapus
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
  v_app_fee numeric := 0;
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and deleted_at is null
  ) then
    raise exception 'Akun sudah dihapus.';
  end if;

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

  if v_order.payment_status <> 'paid' then
    raise exception 'Konfirmasi pembayaran diterima terlebih dahulu sebelum menyelesaikan order.';
  end if;

  select coalesce(commission_percent, 10) into v_commission_pct
  from public.platform_settings
  where id = 1;

  v_commission := round(coalesce(v_order.delivery_fee, 0) * v_commission_pct / 100.0);

  -- app_fee hanya dipotong untuk COD: driver memegang uang tunai platform.
  if v_order.payment_method = 'cod' then
    v_app_fee := coalesce(v_order.app_fee, 0);
  end if;

  update public.orders
  set status = 'completed',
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

  if v_app_fee > 0 then
    update public.drivers
    set wallet_balance = wallet_balance - v_app_fee
    where id = v_driver.id;

    insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
    values (
      v_driver.id,
      v_order.id,
      'app_fee_cut',
      -v_app_fee,
      'Potongan Biaya Layanan Order ' || v_order.order_code
    );
  end if;

  return v_order;
end;
$$;
