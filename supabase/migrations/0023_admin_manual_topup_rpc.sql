-- ============================================================================
-- 0023: RPC Admin Tambah Saldo Driver Secara Manual
-- Mendukung berbagai sumber saldo (Transfer Manual BCA, Bank Lain, Tunai,
-- Voucher, Bonus, Koreksi, dll.) + catatan manual, atomik ke:
--   1) public.driver_topup_requests (status = 'approved')
--   2) public.drivers (wallet_balance += p_amount)
--   3) public.driver_wallet_logs (type = 'topup' / 'bonus')
-- ============================================================================

create or replace function public.admin_create_manual_topup(
  p_driver_id uuid,
  p_amount numeric,
  p_source_type text default 'Transfer Manual BCA',
  p_note text default null
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_id uuid := auth.uid();
  v_driver public.drivers;
  v_new_balance numeric;
  v_source text := coalesce(nullif(trim(p_source_type), ''), 'Transfer Manual');
  v_clean_note text := nullif(trim(coalesce(p_note, '')), '');
  v_combined_note text;
  v_log_type text;
begin
  if not public.is_admin_user() then
    raise exception 'Hanya admin yang dapat menambahkan saldo driver secara manual.';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal saldo harus lebih besar dari 0.';
  end if;

  select * into v_driver
  from public.drivers
  where id = p_driver_id
  for update;

  if v_driver.id is null then
    raise exception 'Data driver tidak ditemukan.';
  end if;

  v_combined_note := case
    when v_clean_note is not null then v_source || ' • ' || v_clean_note
    else v_source
  end;

  if lower(v_source) like '%voucher%' or lower(v_source) like '%bonus%' then
    v_log_type := 'bonus';
  else
    v_log_type := 'topup';
  end if;

  insert into public.driver_topup_requests (
    driver_id,
    amount,
    fee_amount,
    total_payable,
    note,
    status,
    reviewed_by,
    reviewed_at,
    review_note
  )
  values (
    v_driver.id,
    p_amount,
    0,
    p_amount,
    v_combined_note,
    'approved',
    v_admin_id,
    now(),
    'Input saldo manual oleh Admin (' || v_source || ')'
  );

  update public.drivers
  set wallet_balance = wallet_balance + p_amount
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
    v_log_type,
    p_amount,
    v_combined_note
  );

  return v_new_balance;
end;
$$;
