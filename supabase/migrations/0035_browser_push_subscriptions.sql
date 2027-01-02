begin;
create table public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  updated_at timestamptz not null default now()
);
alter table public.web_push_subscriptions enable row level security;
revoke all on public.web_push_subscriptions from public,anon,authenticated;
grant all on public.web_push_subscriptions to service_role;
create index web_push_subscriptions_user_idx on public.web_push_subscriptions(user_id);

create or replace function public.register_web_push(p_endpoint text,p_p256dh text,p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then raise exception 'Akun tidak aktif.'; end if;
  if length(p_endpoint) > 2048 or p_endpoint is null or p_endpoint !~
    '^https://(fcm[.]googleapis[.]com|([a-z0-9-]+[.])*push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com|web[.]push[.]apple[.]com)/'
    or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}=?$'
    or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}(==)?$' then
    raise exception 'Langganan notifikasi browser tidak valid.';
  end if;
  insert into public.web_push_subscriptions(user_id,endpoint,p256dh,auth_key)
  values(auth.uid(),p_endpoint,p_p256dh,p_auth)
  on conflict(endpoint) do update set user_id = excluded.user_id,p256dh = excluded.p256dh,
    auth_key = excluded.auth_key,updated_at = now();
end;
$$;
create or replace function public.unregister_web_push(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.web_push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke all on function public.register_web_push(text,text,text) from public,anon;
revoke all on function public.unregister_web_push(text) from public,anon;
grant execute on function public.register_web_push(text,text,text) to authenticated;
grant execute on function public.unregister_web_push(text) to authenticated;
commit;
