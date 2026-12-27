-- ============================================================================
-- 0024: RPC Atomik Penyelesaian Top-Up Midtrans (hanya untuk service_role)
-- Dipanggil oleh Edge Function `midtrans-webhook` setelah verifikasi signature
-- SHA-512 Midtrans berhasil.
-- ============================================================================

create unique index if not exists driver_topup_requests_provider_order_uidx
  on public.driver_topup_requests (provider_order_id)
  where provider_order_id is not null;

create or replace function public.complete_midtrans_topup(
  p_provider_order_id text,
  p_review_note text default 'Dibayar otomatis via Midtrans'
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.driver_topup_requests;
begin
  select * into v_req
  from public.driver_topup_requests
  where provider_order_id = p_provider_order_id
  for update;

  if v_req.id is null then
    return false;
  end if;

  -- Idempoten: jika sudah diproses sebelumnya, jangan tambah saldo dua kali
  if v_req.status <> 'pending' then
    return true;
  end if;

  update public.driver_topup_requests
  set status = 'approved',
      reviewed_at = now(),
      review_note = coalesce(nullif(trim(p_review_note), ''), 'Dibayar otomatis via Midtrans')
  where id = v_req.id;

  update public.drivers
  set wallet_balance = wallet_balance + v_req.amount
  where id = v_req.driver_id;

  insert into public.driver_wallet_logs (
    driver_id,
    type,
    amount,
    description
  )
  values (
    v_req.driver_id,
    'topup',
    v_req.amount,
    coalesce(nullif(trim(v_req.note), ''), 'Top-Up Saldo via Midtrans')
  );

  return true;
end;
$$;

-- Keamanan kritis: hanya service_role (Edge Function webhook) yang boleh memanggil RPC ini
revoke all on function public.complete_midtrans_topup(text, text) from public;
revoke all on function public.complete_midtrans_topup(text, text) from anon;
revoke all on function public.complete_midtrans_topup(text, text) from authenticated;
grant execute on function public.complete_midtrans_topup(text, text) to service_role;
