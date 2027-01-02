-- Catat intent sebelum memanggil provider, lalu rekonsiliasi melalui status API.
begin;
alter table public.driver_topup_requests
  add column request_key uuid,
  add column provider_status text,
  add column provider_transaction_id text,
  add column provider_error text,
  add column reconciliation_after timestamptz not null default now(),
  add column reconciliation_attempts integer not null default 0;
create unique index driver_topup_idempotency_key on public.driver_topup_requests(driver_id,request_key)
where request_key is not null;

drop policy if exists "Drivers create own topup requests" on public.driver_topup_requests;
create policy "Drivers create manual topup requests" on public.driver_topup_requests
for insert to authenticated with check (
  driver_id in (select id from public.drivers where user_id = auth.uid())
  and status = 'pending' and provider_order_id is null and request_key is null
  and provider_status is null and provider_transaction_id is null and payment_url is null
  and reviewed_by is null and reviewed_at is null and review_note is null
  and fee_amount = 0 and (total_payable is null or total_payable = amount)
  and (payment_method_id is null or exists (
    select 1 from public.payment_methods m where m.id = payment_method_id and m.provider = 'manual' and m.is_active
  ))
);

create or replace function public.begin_midtrans_topup(
  p_user_id uuid,p_method_id uuid,p_amount numeric,p_request_key uuid,p_note text default null
)
returns public.driver_topup_requests language plpgsql security definer set search_path = public as $$
declare v_driver public.drivers; v_method public.payment_methods; v_req public.driver_topup_requests; v_fee numeric;
begin
  if p_request_key is null or p_amount is null or p_amount <= 0 or p_amount <> trunc(p_amount) then
    raise exception 'Data top-up tidak valid.';
  end if;
  select d.* into v_driver from public.drivers d join public.profiles p on p.id = d.user_id
  where d.user_id = p_user_id and not p.is_blocked and p.deleted_at is null for update of d;
  if v_driver.id is null then raise exception 'Akun driver tidak aktif.'; end if;
  select * into v_req from public.driver_topup_requests where driver_id = v_driver.id and request_key = p_request_key;
  if v_req.id is not null then
    if v_req.amount <> p_amount or v_req.payment_method_id is distinct from p_method_id then
      raise exception 'Kunci permintaan sudah digunakan untuk transaksi berbeda.';
    end if;
    return v_req;
  end if;
  select * into v_method from public.payment_methods where id = p_method_id and provider = 'midtrans' and is_active;
  if v_method.id is null or p_amount < v_method.min_amount or (v_method.max_amount is not null and p_amount > v_method.max_amount) then
    raise exception 'Metode atau nominal top-up tidak valid.';
  end if;
  if (select count(*) from public.driver_topup_requests where driver_id = v_driver.id and status = 'pending') >= 10 then
    raise exception 'Terlalu banyak top-up menunggu pembayaran. Selesaikan transaksi sebelumnya.';
  end if;
  v_fee := round(case when v_method.fee_type = 'percent' then p_amount * v_method.fee_value / 100 else v_method.fee_value end);
  insert into public.driver_topup_requests(driver_id,amount,fee_amount,total_payable,payment_method_id,
    provider_order_id,request_key,provider_status,note,status,reconciliation_after)
  values (v_driver.id,p_amount,v_fee,p_amount + v_fee,v_method.id,
    'TOPUP-' || gen_random_uuid()::text,p_request_key,'creating',left(p_note,500),'pending',now() + interval '2 minutes')
  returning * into v_req;
  return v_req;
end;
$$;

create or replace function public.apply_midtrans_topup_status(
  p_provider_order_id text,p_gross_amount numeric,p_status text,p_fraud_status text,p_transaction_id text
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_req public.driver_topup_requests; v_paid boolean;
begin
  select * into v_req from public.driver_topup_requests where provider_order_id = p_provider_order_id for update;
  if v_req.id is null then return jsonb_build_object('found',false,'applied',false); end if;
  if p_gross_amount is null or p_gross_amount <> coalesce(v_req.total_payable,v_req.amount + v_req.fee_amount) then
    raise exception 'Nominal pembayaran provider tidak cocok dengan transaksi.';
  end if;
  if nullif(p_transaction_id,'') is null then raise exception 'ID transaksi provider tidak tersedia.'; end if;
  if v_req.provider_transaction_id is not null and v_req.provider_transaction_id <> p_transaction_id then
    raise exception 'ID transaksi provider berubah.';
  end if;
  v_paid := p_status = 'settlement' or (p_status = 'capture' and p_fraud_status = 'accept');
  if v_req.status = 'approved' then return jsonb_build_object('found',true,'applied',true,'status','approved'); end if;
  if v_req.status = 'rejected' and v_req.reviewed_by is not null then
    raise exception 'Top-up sudah ditolak admin. Rekonsiliasi manual diperlukan.';
  end if;
  if v_paid then
    update public.drivers set wallet_balance = wallet_balance + v_req.amount where id = v_req.driver_id;
    insert into public.driver_wallet_logs(driver_id,type,amount,description)
    values(v_req.driver_id,'topup',v_req.amount,'Top-Up Midtrans ' || p_provider_order_id);
    update public.driver_topup_requests set status = 'approved',provider_status = p_status,
      provider_transaction_id = p_transaction_id,provider_error = null,reviewed_at = now(),
      review_note = 'Lunas terverifikasi melalui status API Midtrans' where id = v_req.id;
    return jsonb_build_object('found',true,'applied',true,'status','approved');
  end if;
  update public.driver_topup_requests set provider_status = p_status,
    provider_transaction_id = p_transaction_id, provider_error = null,
    status = case when p_status in ('deny','cancel','expire','failure') then 'rejected' else status end,
    reviewed_at = case when p_status in ('deny','cancel','expire','failure') then now() else reviewed_at end,
    reconciliation_after = now() + interval '5 minutes'
  where id = v_req.id;
  return jsonb_build_object('found',true,'applied',true,'status',
    case when p_status in ('deny','cancel','expire','failure') then 'rejected' else v_req.status end);
end;
$$;

-- Endpoint lama tidak boleh dipakai untuk melewati validasi nominal provider.
revoke all on function public.complete_midtrans_topup(text,text) from public,anon,authenticated,service_role;
revoke all on function public.begin_midtrans_topup(uuid,uuid,numeric,uuid,text) from public,anon,authenticated;
revoke all on function public.apply_midtrans_topup_status(text,numeric,text,text,text) from public,anon,authenticated;
grant execute on function public.begin_midtrans_topup(uuid,uuid,numeric,uuid,text) to service_role;
grant execute on function public.apply_midtrans_topup_status(text,numeric,text,text,text) to service_role;

create or replace function public.claim_midtrans_reconciliation()
returns setof public.driver_topup_requests language sql security definer set search_path = public as $$
  update public.driver_topup_requests r set reconciliation_after = now() + interval '5 minutes',
    reconciliation_attempts = reconciliation_attempts + 1
  where r.id in (
    select id from public.driver_topup_requests where provider_order_id is not null and status = 'pending'
      and reconciliation_after <= now() order by reconciliation_after limit 25 for update skip locked
  ) returning r.*;
$$;
revoke all on function public.claim_midtrans_reconciliation() from public,anon,authenticated;
grant execute on function public.claim_midtrans_reconciliation() to service_role;

alter table public.internal_push_config add column topup_reconcile_url text;
create or replace function public.schedule_midtrans_reconciliation()
returns void language plpgsql security definer set search_path = public,extensions as $$
declare v_config public.internal_push_config; v_url text;
begin
  select * into v_config from public.internal_push_config where id = 1;
  v_url := coalesce(nullif(v_config.topup_reconcile_url,''),
    regexp_replace(v_config.edge_function_url,'/send-push-notification/?$','/reconcile-midtrans-topups'));
  if v_url is null or v_url = v_config.edge_function_url or nullif(v_config.push_webhook_secret,'') is null then return; end if;
  if exists (select 1 from public.driver_topup_requests where provider_order_id is not null
    and status = 'pending' and reconciliation_after <= now()) then
    perform net.http_post(url := v_url,headers := jsonb_build_object('Content-Type','application/json',
      'x-push-secret',v_config.push_webhook_secret),body := '{}'::jsonb);
  end if;
end;
$$;
revoke all on function public.schedule_midtrans_reconciliation() from public,anon,authenticated;
select cron.schedule('kitapesan-midtrans-reconciliation','* * * * *','select public.schedule_midtrans_reconciliation()');
commit;
