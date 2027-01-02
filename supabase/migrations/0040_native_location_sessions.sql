-- Native GPS memakai izin khusus GPS, bukan refresh token akun.
begin;
create table public.driver_location_sessions (
  driver_id uuid primary key references public.drivers(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null
);
alter table public.driver_location_sessions enable row level security;
revoke all on public.driver_location_sessions from anon,authenticated;

create function public.start_native_location_session()
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_driver uuid;v_token text:=gen_random_uuid()::text||gen_random_uuid()::text;v_until timestamptz:=now()+interval '8 hours';
begin
 select d.id into v_driver from drivers d join profiles p on p.id=d.user_id
 where d.user_id=auth.uid() and d.status='active' and not p.is_blocked and p.deleted_at is null
 and (d.is_online or exists(select 1 from orders o where o.driver_id=d.id and o.status in ('pending','cooking','ready','delivering')));
 if v_driver is null then raise exception 'Pelacakan hanya tersedia saat Online atau mengantar.'; end if;
 insert into driver_location_sessions values(v_driver,sha256(convert_to(v_token,'UTF8')),v_until)
 on conflict(driver_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
 return jsonb_build_object('token',v_token,'expires_at',v_until);
end;
$$;
create function public.end_native_location_session(p_token text default null)
returns void language sql security definer set search_path=public as $$
 delete from driver_location_sessions s using drivers d where s.driver_id=d.id and d.user_id=auth.uid()
 and (p_token is null or s.token_hash=sha256(convert_to(p_token,'UTF8')));
$$;
revoke all on function public.start_native_location_session(),public.end_native_location_session(text) from public,anon;
grant execute on function public.start_native_location_session(),public.end_native_location_session(text) to authenticated;

create function public.publish_native_driver_location(p_token text,p_lat double precision,p_lng double precision,p_accuracy_m double precision,p_observed_at timestamptz)
returns void language plpgsql security definer set search_path=public as $$
declare v_driver uuid;v_order record;
begin
 if length(p_token)>200 or not public.valid_coordinates(p_lat,p_lng) or p_accuracy_m is null or not(p_accuracy_m between 0 and 100) or p_observed_at is null or p_observed_at<clock_timestamp()-interval '2 minutes' or p_observed_at>clock_timestamp()+interval '10 seconds' then raise exception 'Sampel GPS tidak valid.'; end if;
 select d.id into v_driver from driver_location_sessions s join drivers d on d.id=s.driver_id join profiles p on p.id=d.user_id
 where s.token_hash=sha256(convert_to(p_token,'UTF8')) and s.expires_at>clock_timestamp()
 and d.status='active' and not p.is_blocked and p.deleted_at is null
 and (d.is_online or exists(select 1 from orders o where o.driver_id=d.id and o.status in ('pending','cooking','ready','delivering')))
 for update of s;
 if v_driver is null then raise exception 'Izin pelacakan sudah berakhir.'; end if;
 update drivers set current_lat=p_lat,current_lng=p_lng,location_accuracy_m=p_accuracy_m,location_updated_at=least(p_observed_at,clock_timestamp())
 where id=v_driver and (location_updated_at is null or location_updated_at<=p_observed_at);
 if not found then return; end if;
 for v_order in select id from orders where driver_id=v_driver and status in ('cooking','ready','delivering') loop
  begin perform realtime.send(jsonb_build_object('source','gps','ts',extract(epoch from least(p_observed_at,clock_timestamp()))*1000),'driver_location','order-tracking-'||v_order.id,true);
  exception when others then raise warning 'Broadcast GPS tertunda: %',sqlerrm; end;
 end loop;
end;
$$;
revoke all on function public.publish_native_driver_location(text,double precision,double precision,double precision,timestamptz) from public,anon,authenticated;
grant execute on function public.publish_native_driver_location(text,double precision,double precision,double precision,timestamptz) to service_role;
select cron.schedule('cleanup-native-location-sessions','15 * * * *',$cron$delete from public.driver_location_sessions where expires_at<now()$cron$);
commit;
