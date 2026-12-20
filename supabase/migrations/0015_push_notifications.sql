-- ============================================================================
-- 0015: Push Notifications (FCM) untuk Driver, Warung, & Pelanggan
-- 1) Tabel device_tokens + RPC register/unregister
-- 2) Tabel internal_push_config (private, tanpa policy publik)
-- 3) Trigger non-blocking pada orders -> pg_net -> Edge Function send-push-notification
-- ============================================================================

create extension if not exists pg_net with schema extensions;

-- 1. Tabel token FCM per perangkat
create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null unique,
  platform text not null default 'android' check (platform in ('android', 'ios', 'web')),
  updated_at timestamptz not null default now()
);

create index if not exists device_tokens_user_idx
  on public.device_tokens (user_id);

alter table public.device_tokens enable row level security;

drop policy if exists "Users manage own device tokens" on public.device_tokens;
create policy "Users manage own device tokens" on public.device_tokens
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- RPC: Daftarkan / perbarui token FCM perangkat ke akun yang sedang login
create or replace function public.register_device_token(
  p_token text,
  p_platform text default 'android'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := trim(coalesce(p_token, ''));
begin
  if v_uid is null or v_clean = '' then
    return;
  end if;

  if p_platform not in ('android', 'ios', 'web') then
    p_platform := 'android';
  end if;

  insert into public.device_tokens (user_id, token, platform, updated_at)
  values (v_uid, v_clean, p_platform, now())
  on conflict (token) do update
  set user_id = excluded.user_id,
      platform = excluded.platform,
      updated_at = now();
end;
$$;

-- RPC: Hapus token FCM saat logout
create or replace function public.unregister_device_token(p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or trim(coalesce(p_token, '')) = '' then
    return;
  end if;

  delete from public.device_tokens
  where token = trim(p_token)
    and user_id = auth.uid();
end;
$$;

-- 2. Konfigurasi internal untuk trigger pg_net (hanya dibaca trigger security definer)
create table if not exists public.internal_push_config (
  id int primary key default 1 check (id = 1),
  edge_function_url text,
  push_webhook_secret text,
  updated_at timestamptz not null default now()
);

alter table public.internal_push_config enable row level security;

insert into public.internal_push_config (id, edge_function_url, push_webhook_secret)
values (1, null, null)
on conflict (id) do nothing;

-- 3. Trigger non-blocking pada tabel orders
create or replace function public.notify_order_push_events()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_cfg public.internal_push_config;
  v_event text;
  v_payload jsonb;
begin
  if tg_op = 'INSERT' then
    v_event := 'order_created';
  elsif tg_op = 'UPDATE' then
    if new.status is not distinct from old.status
       and new.driver_id is not distinct from old.driver_id then
      return new;
    end if;
    v_event := 'order_updated';
  else
    return new;
  end if;

  select * into v_cfg
  from public.internal_push_config
  where id = 1;

  if v_cfg.edge_function_url is null
     or trim(v_cfg.edge_function_url) = ''
     or v_cfg.push_webhook_secret is null
     or trim(v_cfg.push_webhook_secret) = '' then
    return new;
  end if;

  v_payload := jsonb_build_object(
    'event', v_event,
    'order_id', new.id,
    'order_code', new.order_code,
    'status', new.status,
    'old_status', case when tg_op = 'UPDATE' then old.status else null end,
    'branch_id', new.branch_id,
    'customer_id', new.customer_id,
    'driver_id', new.driver_id,
    'old_driver_id', case when tg_op = 'UPDATE' then old.driver_id else null end
  );

  begin
    perform net.http_post(
      url := v_cfg.edge_function_url,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-push-secret', v_cfg.push_webhook_secret
      ),
      body := v_payload
    );
  exception
    when others then
      -- Jangan pernah menggagalkan transaksi order jika push gagal
      raise warning 'Push notification trigger error: %', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists orders_push_notification_trigger on public.orders;
create trigger orders_push_notification_trigger
  after insert or update of status, driver_id on public.orders
  for each row execute function public.notify_order_push_events();
