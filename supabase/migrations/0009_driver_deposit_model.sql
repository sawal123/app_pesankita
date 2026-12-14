-- ============================================================================
-- 0009: Model deposit driver untuk COD
-- Driver memegang uang tunai pelanggan, fee platform (app_fee + komisi)
-- dipotong dari saldo deposit. Driver wajib menjaga saldo >= driver_min_deposit
-- sebelum boleh klaim order baru. Top-up diverifikasi admin.
-- ============================================================================

-- 1. Batas deposit minimal (bisa diubah admin)
alter table public.platform_settings
  add column if not exists driver_min_deposit numeric not null default 20000;

-- 2. Jenis mutasi dompet: tambah potongan app_fee
alter table public.driver_wallet_logs
  drop constraint if exists driver_wallet_logs_type_check;
alter table public.driver_wallet_logs
  add constraint driver_wallet_logs_type_check
  check (type in ('topup', 'commission_cut', 'app_fee_cut', 'bonus', 'withdraw'));

-- 3. Pengajuan top-up deposit (harus disetujui admin)
create table if not exists public.driver_topup_requests (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  amount numeric not null check (amount > 0),
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);

create index if not exists driver_topup_requests_driver_idx
  on public.driver_topup_requests (driver_id, created_at desc);

create index if not exists driver_topup_requests_status_idx
  on public.driver_topup_requests (status, created_at desc);

alter table public.driver_topup_requests enable row level security;

drop policy if exists "Drivers view own topup requests" on public.driver_topup_requests;
create policy "Drivers view own topup requests" on public.driver_topup_requests
  for select using (
    driver_id in (select id from public.drivers where user_id = auth.uid())
    or public.is_admin_user()
  );

drop policy if exists "Drivers create own topup requests" on public.driver_topup_requests;
create policy "Drivers create own topup requests" on public.driver_topup_requests
  for insert with check (
    driver_id in (select id from public.drivers where user_id = auth.uid())
    and status = 'pending'
  );

drop policy if exists "Admins update topup requests" on public.driver_topup_requests;
create policy "Admins update topup requests" on public.driver_topup_requests
  for update using (public.is_admin_user())
  with check (public.is_admin_user());

-- 4. RPC: Tinjau pengajuan top-up (hanya admin)
create or replace function public.review_driver_topup(
  p_request_id uuid,
  p_approve boolean,
  p_review_note text default null
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.driver_topup_requests;
  v_new_balance numeric;
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat meninjau pengajuan top-up.';
  end if;

  select * into v_request
  from public.driver_topup_requests
  where id = p_request_id
  for update;

  if v_request.id is null then
    raise exception 'Pengajuan top-up tidak ditemukan.';
  end if;

  if v_request.status <> 'pending' then
    raise exception 'Pengajuan ini sudah diproses.';
  end if;

  if p_approve then
    update public.drivers
    set wallet_balance = wallet_balance + v_request.amount
    where id = v_request.driver_id
    returning wallet_balance into v_new_balance;

    insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
    values (
      v_request.driver_id,
      null,
      'topup',
      v_request.amount,
      'Top-Up Deposit Disetujui Admin'
    );
  else
    select wallet_balance into v_new_balance
    from public.drivers
    where id = v_request.driver_id;
  end if;

  update public.driver_topup_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_note = nullif(trim(coalesce(p_review_note, '')), '')
  where id = p_request_id;

  return v_new_balance;
end;
$$;

-- 5. RPC dompet: hanya penarikan. Top-up wajib lewat pengajuan.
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

-- 6. Klaim order: wajib saldo deposit >= minimal
create or replace function public.claim_driver_order(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_order public.orders;
  v_min_deposit numeric := 0;
begin
  select * into v_driver
  from public.drivers
  where user_id = auth.uid() and status = 'active'
  limit 1;

  if v_driver.id is null then
    raise exception 'Akun driver belum aktif atau tidak ditemukan.';
  end if;

  select coalesce(driver_min_deposit, 0) into v_min_deposit
  from public.platform_settings
  where id = 1;

  if coalesce(v_driver.wallet_balance, 0) < v_min_deposit then
    raise exception 'Saldo deposit tidak mencukupi. Minimal Rp %. Silakan ajukan top-up terlebih dahulu.',
      trim(to_char(v_min_deposit, 'FM999G999G999'));
  end if;

  update public.orders
  set driver_id = v_driver.id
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

-- 7. Penyelesaian order: potong komisi + app_fee (khusus COD) dari deposit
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
