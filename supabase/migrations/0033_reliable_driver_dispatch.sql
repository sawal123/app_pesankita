-- Antrean berjalan di server; browser tidak lagi menjadi scheduler.
begin;
create extension if not exists pg_cron with schema pg_catalog;

-- Bersihkan lease kedaluwarsa; konflik tawaran aktif lama memerlukan rekonsiliasi manual.
update public.order_offers set status = 'expired', responded_at = clock_timestamp()
where status = 'offered' and expires_at <= clock_timestamp();
update public.order_offers f
set status = case when f.driver_id = o.driver_id then 'accepted' else 'expired' end,
    responded_at = clock_timestamp()
from public.orders o where o.id = f.order_id and f.status = 'offered'
  and (o.driver_id is not null or o.status in ('completed','cancelled'));
create unique index order_offers_one_per_order on public.order_offers(order_id) where status = 'offered';
create unique index order_offers_one_per_driver on public.order_offers(driver_id) where status = 'offered';

create table public.push_jobs (
  id uuid primary key default gen_random_uuid(),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 hour',
  lease_token uuid,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
alter table public.push_jobs enable row level security;
revoke all on public.push_jobs from public, anon, authenticated;
grant all on public.push_jobs to service_role;
create index push_jobs_pending_idx on public.push_jobs(available_at) where status in ('pending', 'processing');

create or replace function public.notify_order_push_events()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status
     and new.driver_id is not distinct from old.driver_id then return new; end if;
  insert into public.push_jobs(payload) values (jsonb_build_object(
    'event', case when tg_op = 'INSERT' then 'order_created' else 'order_updated' end,
    'order_id', new.id, 'order_code', new.order_code, 'status', new.status,
    'old_status', case when tg_op = 'UPDATE' then old.status else null end,
    'branch_id', new.branch_id, 'customer_id', new.customer_id, 'driver_id', new.driver_id,
    'old_driver_id', case when tg_op = 'UPDATE' then old.driver_id else null end
  ));
  return new;
end;
$$;

create or replace function public.notify_driver_offer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'offered' and (tg_op = 'INSERT' or new.offered_at is distinct from old.offered_at) then
    insert into public.push_jobs(payload, expires_at) values (
      jsonb_build_object('event', 'offer_created', 'offer_id', new.id,
        'offered_at', new.offered_at, 'order_id', new.order_id, 'driver_id', new.driver_id),
      new.expires_at
    );
  end if;
  return new;
end;
$$;
create trigger order_offers_push_trigger after insert or update on public.order_offers
for each row execute function public.notify_driver_offer();

-- Helper internal. Urutan penguncian selalu order -> driver -> offer.
create or replace function public.resolve_driver_offer(p_offer_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_offer public.order_offers; v_order public.orders; v_driver public.drivers;
  v_settings public.platform_settings; v_others integer; v_consecutive integer; v_daily integer;
  v_offline boolean := false; v_until timestamptz; v_reason text;
begin
  if p_action is null or p_action not in ('reject', 'expire') then raise exception 'Aksi tidak valid.'; end if;
  select * into v_offer from public.order_offers where id = p_offer_id;
  if v_offer.id is null then raise exception 'Tawaran tidak ditemukan.'; end if;
  select * into v_order from public.orders where id = v_offer.order_id for update;
  select * into v_driver from public.drivers where id = v_offer.driver_id for update;
  select * into v_offer from public.order_offers where id = p_offer_id for update;
  if v_offer.status <> 'offered' then
    return jsonb_build_object('accepted', v_offer.status = 'accepted', 'already_handled', true,
      'auto_offline', false, 'cooldown_until', v_driver.cooldown_until);
  end if;
  if p_action = 'expire' and v_offer.expires_at > clock_timestamp() then
    raise exception 'Waktu tawaran belum habis.';
  end if;
  update public.order_offers set status = case when p_action = 'reject' then 'rejected' else 'expired' end,
    responded_at = clock_timestamp() where id = p_offer_id;
  -- Jangan menghukum driver untuk order yang sudah dibatalkan/ditugaskan admin.
  if v_order.driver_id is not null or v_order.status not in ('cooking', 'ready') then
    return jsonb_build_object('accepted', false, 'auto_offline', false, 'cooldown_until', v_driver.cooldown_until);
  end if;
  select * into v_settings from public.platform_settings where id = 1;
  select count(*) into v_others from public.drivers d join public.profiles p on p.id = d.user_id
  where d.id <> v_driver.id and d.status = 'active' and d.is_online
    and (d.cooldown_until is null or d.cooldown_until <= clock_timestamp())
    and d.wallet_balance >= coalesce(v_settings.driver_min_deposit, 0)
    and not p.is_blocked and p.deleted_at is null
    and not exists (select 1 from public.orders o where o.driver_id = d.id and o.status in ('pending','cooking','ready','delivering'));
  v_consecutive := v_driver.consecutive_rejects + 1;
  v_daily := case when v_driver.daily_reject_date = current_date then v_driver.daily_reject_count + 1 else 1 end;
  v_offline := v_others = 0 or v_consecutive >= greatest(1, v_settings.max_consecutive_rejects);
  if v_offline then
    v_until := clock_timestamp() + make_interval(mins => greatest(1, v_settings.reject_cooldown_minutes));
    v_reason := 'Tawaran dilewatkan/ditolak. Status Offline sementara sampai masa jeda berakhir.';
    v_consecutive := 0;
  end if;
  update public.drivers set consecutive_rejects = v_consecutive, daily_reject_count = v_daily,
    daily_reject_date = current_date, is_online = case when v_offline then false else is_online end,
    cooldown_until = case when v_offline then v_until else cooldown_until end where id = v_driver.id;
  return jsonb_build_object('accepted', false, 'auto_offline', v_offline,
    'cooldown_until', case when v_offline then v_until else v_driver.cooldown_until end,
    'consecutive_rejects', v_consecutive, 'daily_reject_count', v_daily, 'reason', v_reason);
end;
$$;
revoke all on function public.resolve_driver_offer(uuid, text) from public, anon, authenticated;

create or replace function public.dispatch_order_to_next_driver(p_order_id uuid)
returns public.order_offers language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders; v_branch public.merchant_branches; v_settings public.platform_settings;
  v_offer public.order_offers; v_driver_id uuid; v_expired record;
begin
  select * into v_order from public.orders where id = p_order_id for update skip locked;
  if v_order.id is null or v_order.driver_id is not null or v_order.status not in ('cooking','ready') then return null; end if;
  for v_expired in select id from public.order_offers where order_id = p_order_id
    and status = 'offered' and expires_at <= clock_timestamp()
  loop perform public.resolve_driver_offer(v_expired.id, 'expire'); end loop;
  select * into v_offer from public.order_offers where order_id = p_order_id and status = 'offered';
  if v_offer.id is not null then return v_offer; end if;
  select * into v_settings from public.platform_settings where id = 1;
  select * into v_branch from public.merchant_branches where id = v_order.branch_id;
  select d.id into v_driver_id from public.drivers d join public.profiles p on p.id = d.user_id
  left join public.order_offers previous on previous.order_id = p_order_id and previous.driver_id = d.id
  where d.status = 'active' and d.is_online and not p.is_blocked and p.deleted_at is null
    and (d.cooldown_until is null or d.cooldown_until <= clock_timestamp())
    and d.wallet_balance >= coalesce(v_settings.driver_min_deposit, 0)
    and not exists (select 1 from public.orders o where o.driver_id = d.id and o.status in ('pending','cooking','ready','delivering'))
    and not exists (select 1 from public.order_offers f where f.driver_id = d.id and f.status = 'offered')
    and (previous.id is null or (previous.status in ('rejected','expired')
      and coalesce(previous.responded_at, previous.expires_at) <= clock_timestamp() - interval '10 seconds'))
  order by (previous.id is not null),
    case when public.haversine_km(d.current_lat,d.current_lng,v_branch.lat,v_branch.lng) <= 2 then 0
         when public.haversine_km(d.current_lat,d.current_lng,v_branch.lat,v_branch.lng) <= 5 then 1
         when public.haversine_km(d.current_lat,d.current_lng,v_branch.lat,v_branch.lng) <= 10 then 2 else 3 end,
    case when d.daily_reject_date = current_date then d.daily_reject_count else 0 end,
    (select count(*) from public.orders done where done.driver_id = d.id and done.status = 'completed'
      and done.completed_at >= date_trunc('day', now())),
    d.last_order_at nulls first,
    public.haversine_km(d.current_lat,d.current_lng,v_branch.lat,v_branch.lng), d.id
  limit 1 for update of d skip locked;
  if v_driver_id is null then return null; end if;
  insert into public.order_offers(order_id,driver_id,status,offered_at,expires_at,responded_at)
  values (p_order_id,v_driver_id,'offered',clock_timestamp(),
    clock_timestamp() + make_interval(secs => greatest(10,least(120,v_settings.offer_timeout_seconds))),null)
  on conflict (order_id,driver_id) do update set status = excluded.status,
    offered_at = excluded.offered_at, expires_at = excluded.expires_at, responded_at = null
  returning * into v_offer;
  return v_offer;
end;
$$;
revoke all on function public.dispatch_order_to_next_driver(uuid) from public, anon, authenticated;

create or replace function public.claim_driver_order(p_order_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders; v_driver public.drivers; v_offer public.order_offers; v_min numeric;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then
    raise exception 'Silakan masuk dengan akun yang aktif.';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  select * into v_driver from public.drivers where user_id = auth.uid() for update;
  if v_driver.id is null or v_driver.status <> 'active' or not v_driver.is_online
     or v_driver.cooldown_until > clock_timestamp() then raise exception 'Driver belum siap menerima pesanan.'; end if;
  if v_order.id is null then raise exception 'Pesanan tidak ditemukan.'; end if;
  if v_order.driver_id = v_driver.id and v_order.status in ('cooking','ready','delivering') then return v_order; end if;
  if v_order.driver_id is not null or v_order.status not in ('cooking','ready') then
    raise exception 'Pesanan sudah tidak tersedia.';
  end if;
  if exists (select 1 from public.orders where driver_id = v_driver.id
    and status in ('pending','cooking','ready','delivering')) then raise exception 'Selesaikan pesanan aktif terlebih dahulu.'; end if;
  select driver_min_deposit into v_min from public.platform_settings where id = 1;
  if v_driver.wallet_balance < coalesce(v_min,0) then raise exception 'Saldo deposit tidak mencukupi.'; end if;
  select * into v_offer from public.order_offers where order_id = p_order_id
    and driver_id = v_driver.id and status = 'offered' for update;
  if v_offer.id is null or v_offer.expires_at <= clock_timestamp() then
    raise exception 'Tawaran tidak tersedia atau waktunya sudah habis.';
  end if;
  update public.orders set driver_id = v_driver.id where id = p_order_id returning * into v_order;
  update public.order_offers set status = 'accepted',responded_at = clock_timestamp() where id = v_offer.id;
  update public.drivers set last_order_at = clock_timestamp(),consecutive_rejects = 0 where id = v_driver.id;
  return v_order;
end;
$$;
revoke all on function public.claim_driver_order(uuid) from public, anon;
grant execute on function public.claim_driver_order(uuid) to authenticated;

create or replace function public.respond_driver_offer(p_offer_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_offer public.order_offers; v_order public.orders; v_result jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then raise exception 'Akun tidak aktif.'; end if;
  if p_action is null or p_action not in ('accept','reject','expire') then raise exception 'Aksi tidak valid.'; end if;
  select f.* into v_offer from public.order_offers f join public.drivers d on d.id = f.driver_id
  where f.id = p_offer_id and d.user_id = auth.uid() and d.status = 'active';
  if v_offer.id is null then raise exception 'Tawaran tidak ditemukan.'; end if;
  if p_action = 'accept' then
    v_order := public.claim_driver_order(v_offer.order_id);
    return jsonb_build_object('accepted',true,'order_id',v_order.id,'auto_offline',false,'cooldown_until',null);
  end if;
  v_result := public.resolve_driver_offer(p_offer_id,p_action);
  perform public.dispatch_order_to_next_driver(v_offer.order_id);
  return v_result;
end;
$$;
revoke all on function public.respond_driver_offer(uuid,text) from public, anon;
grant execute on function public.respond_driver_offer(uuid,text) to authenticated;

-- Penugasan admin atau penutupan order harus membebaskan semua lease tawaran.
create or replace function public.close_obsolete_order_offers()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.driver_id is not null or new.status in ('completed','cancelled') then
    update public.order_offers set status = case when driver_id = new.driver_id then 'accepted' else 'expired' end,
      responded_at = clock_timestamp() where order_id = new.id and status = 'offered';
  end if;
  return new;
end;
$$;
create trigger orders_close_offers after update of driver_id,status on public.orders
for each row execute function public.close_obsolete_order_offers();

create or replace function public.claim_push_job(p_job_id uuid)
returns public.push_jobs language plpgsql security definer set search_path = public as $$
declare v_job public.push_jobs;
begin
  update public.push_jobs set status = 'processing', attempts = attempts + 1,
    lease_token = gen_random_uuid(), locked_until = clock_timestamp() + interval '45 seconds'
  where id = p_job_id and expires_at > clock_timestamp() and attempts < 8
    and available_at <= clock_timestamp()
    and (status = 'pending' or (status = 'processing' and locked_until <= clock_timestamp()))
  returning * into v_job;
  return v_job;
end;
$$;
create or replace function public.finish_push_job(p_job_id uuid,p_lease_token uuid,p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.push_jobs set
    status = case when p_error is null then 'sent' when attempts >= 8 or expires_at <= clock_timestamp() then 'failed' else 'pending' end,
    last_error = left(p_error,1000), locked_until = null, lease_token = null,
    available_at = clock_timestamp() + make_interval(secs => least(300,power(2,attempts)::integer))
  where id = p_job_id and status = 'processing' and lease_token = p_lease_token;
end;
$$;
revoke all on function public.claim_push_job(uuid) from public,anon,authenticated;
revoke all on function public.finish_push_job(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_push_job(uuid) to service_role;
grant execute on function public.finish_push_job(uuid,uuid,text) to service_role;

create or replace function public.run_dispatch_maintenance()
returns void language plpgsql security definer set search_path = public,extensions as $$
declare v_order record; v_job record; v_config public.internal_push_config;
begin
  if not pg_try_advisory_xact_lock(70332026) then return; end if;
  for v_order in select id from public.orders where driver_id is null and status in ('cooking','ready')
    order by created_at limit 100 for update skip locked
  loop perform public.dispatch_order_to_next_driver(v_order.id); end loop;
  update public.push_jobs set status = 'failed',last_error = coalesce(last_error,'Notifikasi kedaluwarsa.')
  where status in ('pending','processing') and (expires_at <= clock_timestamp() or attempts >= 8)
    and (locked_until is null or locked_until <= clock_timestamp());
  select * into v_config from public.internal_push_config where id = 1;
  if nullif(v_config.edge_function_url,'') is null or nullif(v_config.push_webhook_secret,'') is null then return; end if;
  for v_job in select id from public.push_jobs where available_at <= clock_timestamp()
    and expires_at > clock_timestamp() and (status = 'pending' or (status = 'processing' and locked_until <= clock_timestamp()))
    order by created_at limit 50
  loop
    begin
      perform net.http_post(url := v_config.edge_function_url,
        headers := jsonb_build_object('Content-Type','application/json','x-push-secret',v_config.push_webhook_secret),
        body := jsonb_build_object('job_id',v_job.id));
    exception when others then
      -- Kegagalan transport push tidak boleh me-rollback rotasi antrean driver.
      raise warning 'Push transport tertunda untuk job %: %',v_job.id,sqlerrm;
    end;
  end loop;
end;
$$;
revoke all on function public.run_dispatch_maintenance() from public,anon,authenticated;
grant execute on function public.run_dispatch_maintenance() to service_role;
-- Polling klien hanya membaca tawaran. Expiry dan sanksi sepenuhnya ditangani server.
create or replace function public.get_my_active_order_offers()
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(row_to_json(t)), '[]'::json) from (
    select f.id as offer_id,f.order_id,f.driver_id,f.status as offer_status,f.offered_at,f.expires_at,
      now() as server_now,
      jsonb_build_object('id',o.id,'order_code',o.order_code,'status',o.status,
        'pickup_address',o.pickup_address,'dropoff_address',o.dropoff_address,
        'delivery_fee',o.delivery_fee,'distance_km',o.distance_km,'total_amount',o.total_amount,
        'payment_method',o.payment_method,'created_at',o.created_at,
        'branch',jsonb_build_object('branch_name',b.branch_name,'address_text',b.address_text,
          'lat',b.lat,'lng',b.lng,'phone_wa',b.phone_wa,'merchants',jsonb_build_object('name',m.name))) as "order"
    from public.order_offers f join public.drivers d on d.id = f.driver_id
    join public.profiles p on p.id = d.user_id join public.orders o on o.id = f.order_id
    left join public.merchant_branches b on b.id = o.branch_id left join public.merchants m on m.id = b.merchant_id
    where d.user_id = auth.uid() and d.status = 'active' and d.is_online
      and not p.is_blocked and p.deleted_at is null and f.status = 'offered' and f.expires_at > now()
      and o.driver_id is null and o.status in ('cooking','ready') order by f.offered_at
  ) t;
$$;
revoke all on function public.get_my_active_order_offers() from public,anon;
grant execute on function public.get_my_active_order_offers() to authenticated;
select cron.schedule('kitapesan-dispatch-maintenance','5 seconds','select public.run_dispatch_maintenance()');
commit;
