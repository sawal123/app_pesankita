-- ============================================================================
-- 0025: Skema Persetujuan Penarikan Saldo (Withdraw) Driver oleh Admin
-- Saldo driver TIDAK otomatis berkurang saat mengajukan tarik dana; saldo
-- baru berkurang saat Admin menandai penarikan sebagai "Berhasil" (approved).
-- ============================================================================

create table if not exists public.driver_withdraw_requests (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  amount numeric not null check (amount > 0),
  payout_method text not null,
  account_number text not null,
  account_holder text not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  constraint driver_withdraw_method_not_empty check (length(trim(payout_method)) > 0),
  constraint driver_withdraw_acc_not_empty check (length(trim(account_number)) > 0),
  constraint driver_withdraw_holder_not_empty check (length(trim(account_holder)) > 0)
);

create index if not exists driver_withdraw_requests_driver_idx
  on public.driver_withdraw_requests (driver_id, created_at desc);

create index if not exists driver_withdraw_requests_status_idx
  on public.driver_withdraw_requests (status, created_at desc);

alter table public.driver_withdraw_requests enable row level security;

drop policy if exists "Driver or admin can view withdraw requests" on public.driver_withdraw_requests;
create policy "Driver or admin can view withdraw requests"
  on public.driver_withdraw_requests
  for select
  to authenticated
  using (
    exists (
      select 1 from public.drivers d
      where d.id = driver_withdraw_requests.driver_id
        and d.user_id = auth.uid()
    )
    or public.is_admin_user()
  );

drop policy if exists "Admin can manage withdraw requests" on public.driver_withdraw_requests;
create policy "Admin can manage withdraw requests"
  on public.driver_withdraw_requests
  for update
  to authenticated
  using (public.is_admin_user())
  with check (public.is_admin_user());

-- RPC Driver mengajukan penarikan saldo (saldo BELUM dipotong sampai admin klik Berhasil)
create or replace function public.request_driver_withdraw(
  p_amount numeric,
  p_payout_method text,
  p_account_number text,
  p_account_holder text,
  p_note text default null
)
returns public.driver_withdraw_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_driver public.drivers;
  v_pending_total numeric := 0;
  v_req public.driver_withdraw_requests;
begin
  if v_uid is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal penarikan harus lebih besar dari 0.';
  end if;

  if length(trim(coalesce(p_payout_method, ''))) = 0
     or length(trim(coalesce(p_account_number, ''))) = 0
     or length(trim(coalesce(p_account_holder, ''))) = 0 then
    raise exception 'Bank/E-Wallet, nomor rekening, dan nama pemilik wajib diisi.';
  end if;

  select * into v_driver
  from public.drivers
  where user_id = v_uid
  for update;

  if v_driver.id is null then
    raise exception 'Data driver tidak ditemukan.';
  end if;

  select coalesce(sum(amount), 0)
  into v_pending_total
  from public.driver_withdraw_requests
  where driver_id = v_driver.id
    and status = 'pending';

  if coalesce(v_driver.wallet_balance, 0) < (v_pending_total + p_amount) then
    raise exception 'Saldo tidak mencukupi (tersedia Rp% setelah dikurangi pengajuan pending).',
      trim(to_char(greatest(0, coalesce(v_driver.wallet_balance, 0) - v_pending_total), 'FM999,999,999'));
  end if;

  insert into public.driver_withdraw_requests (
    driver_id,
    amount,
    payout_method,
    account_number,
    account_holder,
    note,
    status
  )
  values (
    v_driver.id,
    p_amount,
    trim(p_payout_method),
    trim(p_account_number),
    trim(p_account_holder),
    nullif(trim(coalesce(p_note, '')), ''),
    'pending'
  )
  returning * into v_req;

  return v_req;
end;
$$;

grant execute on function public.request_driver_withdraw(numeric, text, text, text, text) to authenticated;

-- RPC Admin menyetujui (Berhasil -> saldo baru berkurang) atau menolak penarikan saldo
create or replace function public.review_driver_withdraw(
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
  v_admin_id uuid := auth.uid();
  v_req public.driver_withdraw_requests;
  v_driver public.drivers;
  v_new_balance numeric;
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat memproses penarikan saldo driver.';
  end if;

  select * into v_req
  from public.driver_withdraw_requests
  where id = p_request_id
  for update;

  if v_req.id is null then
    raise exception 'Pengajuan penarikan saldo tidak ditemukan.';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Pengajuan penarikan ini sudah diproses sebelumnya.';
  end if;

  select * into v_driver
  from public.drivers
  where id = v_req.driver_id
  for update;

  if v_driver.id is null then
    raise exception 'Data driver tidak ditemukan.';
  end if;

  if p_approve then
    if coalesce(v_driver.wallet_balance, 0) < v_req.amount then
      raise exception 'Saldo driver saat ini tidak mencukupi untuk penarikan sebesar Rp%.',
        trim(to_char(v_req.amount, 'FM999,999,999'));
    end if;

    update public.drivers
    set wallet_balance = wallet_balance - v_req.amount
    where id = v_driver.id
    returning wallet_balance into v_new_balance;

    insert into public.driver_wallet_logs (
      driver_id,
      type,
      amount,
      description
    )
    values (
      v_driver.id,
      'withdraw',
      -v_req.amount,
      'Penarikan Saldo ke ' || v_req.payout_method || ' ' || v_req.account_number || ' a/n ' || v_req.account_holder
    );

    update public.driver_withdraw_requests
    set status = 'approved',
        reviewed_by = v_admin_id,
        reviewed_at = now(),
        review_note = coalesce(nullif(trim(p_review_note), ''), 'Transfer penarikan berhasil oleh Admin')
    where id = v_req.id;
  else
    v_new_balance := coalesce(v_driver.wallet_balance, 0);

    update public.driver_withdraw_requests
    set status = 'rejected',
        reviewed_by = v_admin_id,
        reviewed_at = now(),
        review_note = coalesce(nullif(trim(p_review_note), ''), 'Penarikan ditolak oleh Admin')
    where id = v_req.id;
  end if;

  return v_new_balance;
end;
$$;

grant execute on function public.review_driver_withdraw(uuid, boolean, text) to authenticated;
