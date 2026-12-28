-- ============================================================================
-- 0029: Izinkan penawaran ulang order setelah masa jeda (cooldown) selesai
-- Jika driver terkena suspend/cooldown 15 menit karena menolak order (misalnya
-- saat menjadi satu-satunya driver aktif), lalu setelah 15 menit (atau jeda
-- dicabut admin) driver kembali ON dan order tersebut masih belum ada kurir,
-- order akan ditawarkan kembali dan tampil di halaman Order driver.
-- ============================================================================

create or replace function public.dispatch_order_to_next_driver(p_order_id uuid)
returns public.order_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_branch public.merchant_branches;
  v_settings public.platform_settings;
  v_existing public.order_offers;
  v_next_driver_id uuid;
  v_offer public.order_offers;
  v_timeout_sec integer := 20;
  v_min_deposit numeric := 0;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null or v_order.driver_id is not null or v_order.status not in ('cooking', 'ready') then
    return null;
  end if;

  -- Hanguskan tawaran yang sudah lewat waktu untuk order ini
  update public.order_offers
  set status = 'expired',
      responded_at = coalesce(responded_at, now())
  where order_id = p_order_id
    and status = 'offered'
    and expires_at <= now();

  -- Jika masih ada tawaran aktif yang belum habis waktunya, kembalikan tawaran itu
  select * into v_existing
  from public.order_offers
  where order_id = p_order_id
    and status = 'offered'
    and expires_at > now()
  order by offered_at desc
  limit 1;

  if v_existing.id is not null then
    return v_existing;
  end if;

  select * into v_settings
  from public.platform_settings
  where id = 1;

  v_timeout_sec := greatest(10, least(120, coalesce(v_settings.offer_timeout_seconds, 20)));
  v_min_deposit := coalesce(v_settings.driver_min_deposit, 0);

  select * into v_branch
  from public.merchant_branches
  where id = v_order.branch_id;

  -- PASS 1 (Prioritas utama): pilih driver eligible yang BELUM pernah ditawari order ini
  select d.id
  into v_next_driver_id
  from public.drivers d
  join public.profiles p on p.id = d.user_id
  where d.status = 'active'
    and d.is_online = true
    and (d.cooldown_until is null or d.cooldown_until <= now())
    and coalesce(d.wallet_balance, 0) >= v_min_deposit
    and coalesce(p.is_blocked, false) = false
    and p.deleted_at is null
    and not exists (
      select 1 from public.orders o_act
      where o_act.driver_id = d.id
        and o_act.status in ('cooking', 'ready', 'delivering')
    )
    and not exists (
      select 1 from public.order_offers of_act
      where of_act.driver_id = d.id
        and of_act.status = 'offered'
        and of_act.expires_at > now()
    )
    and not exists (
      select 1 from public.order_offers of_prev
      where of_prev.order_id = p_order_id
        and of_prev.driver_id = d.id
    )
  order by
    case
      when public.haversine_km(d.current_lat, d.current_lng, v_branch.lat, v_branch.lng) <= 2.0 then 0
      when public.haversine_km(d.current_lat, d.current_lng, v_branch.lat, v_branch.lng) <= 5.0 then 1
      when public.haversine_km(d.current_lat, d.current_lng, v_branch.lat, v_branch.lng) <= 10.0 then 2
      else 3
    end asc,
    case when d.daily_reject_date = current_date then coalesce(d.daily_reject_count, 0) else 0 end asc,
    (
      select count(*)
      from public.orders o_done
      where o_done.driver_id = d.id
        and o_done.status = 'completed'
        and o_done.completed_at >= date_trunc('day', now())
    ) asc,
    d.last_order_at asc nulls first,
    public.haversine_km(d.current_lat, d.current_lng, v_branch.lat, v_branch.lng) asc
  limit 1;

  -- PASS 2 (Fallback): jika tidak ada driver baru yang tersedia, tawarkan kembali
  -- ke driver online yang masa jedanya sudah selesai (atau sudah lewat minimal 10 detik
  -- dari respon sebelumnya agar tidak langsung looping instan)
  if v_next_driver_id is null then
    select d.id
    into v_next_driver_id
    from public.drivers d
    join public.profiles p on p.id = d.user_id
    join public.order_offers of_prev
      on of_prev.order_id = p_order_id
     and of_prev.driver_id = d.id
    where d.status = 'active'
      and d.is_online = true
      and (d.cooldown_until is null or d.cooldown_until <= now())
      and coalesce(d.wallet_balance, 0) >= v_min_deposit
      and coalesce(p.is_blocked, false) = false
      and p.deleted_at is null
      and of_prev.status in ('rejected', 'expired')
      and coalesce(of_prev.responded_at, of_prev.expires_at) <= now() - interval '10 seconds'
      and not exists (
        select 1 from public.orders o_act
        where o_act.driver_id = d.id
          and o_act.status in ('cooking', 'ready', 'delivering')
      )
      and not exists (
        select 1 from public.order_offers of_act
        where of_act.driver_id = d.id
          and of_act.status = 'offered'
          and of_act.expires_at > now()
      )
    order by
      coalesce(of_prev.responded_at, of_prev.expires_at) asc,
      public.haversine_km(d.current_lat, d.current_lng, v_branch.lat, v_branch.lng) asc
    limit 1;
  end if;

  if v_next_driver_id is null then
    return null;
  end if;

  insert into public.order_offers (
    order_id,
    driver_id,
    status,
    offered_at,
    expires_at,
    responded_at
  )
  values (
    p_order_id,
    v_next_driver_id,
    'offered',
    now(),
    now() + make_interval(secs => v_timeout_sec),
    null
  )
  on conflict (order_id, driver_id) do update
    set status = 'offered',
        offered_at = now(),
        expires_at = now() + make_interval(secs => v_timeout_sec),
        responded_at = null
  returning * into v_offer;

  return v_offer;
end;
$$;

-- Perbarui trigger saat driver kembali ON: tetap cek order yang masih kosong
-- (termasuk yang pernah ditolak sebelum masa jeda selesai)
create or replace function public.trigger_dispatch_when_driver_online()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending_order_id uuid;
begin
  if new.status = 'active'
     and new.is_online = true
     and coalesce(old.is_online, false) = false
     and (new.cooldown_until is null or new.cooldown_until <= now()) then
    select o.id
    into v_pending_order_id
    from public.orders o
    where o.driver_id is null
      and o.status in ('cooking', 'ready')
      and not exists (
        select 1 from public.order_offers of_act
        where of_act.order_id = o.id
          and of_act.status = 'offered'
          and of_act.expires_at > now()
      )
    order by o.created_at asc
    limit 1;

    if v_pending_order_id is not null then
      perform public.dispatch_order_to_next_driver(v_pending_order_id);
    end if;
  end if;
  return new;
end;
$$;
