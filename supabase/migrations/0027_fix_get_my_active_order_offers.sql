-- ============================================================================
-- 0027: Perbaiki query SELECT DISTINCT + ORDER BY pada get_my_active_order_offers
-- o.id sudah primary key unik, sehingga DISTINCT tidak diperlukan dan sebelumnya
-- memicu error PostgreSQL "ORDER BY expressions must appear in select list".
-- ============================================================================

create or replace function public.get_my_active_order_offers()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_order_rec record;
  v_result json;
begin
  select * into v_driver
  from public.drivers
  where user_id = auth.uid() and status = 'active'
  limit 1;

  if v_driver.id is null then
    return '[]'::json;
  end if;

  -- 1) Hanguskan tawaran yang sudah lewat waktu & teruskan ke driver berikutnya
  for v_order_rec in
    select o.id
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
    limit 10
  loop
    perform public.dispatch_order_to_next_driver(v_order_rec.id);
  end loop;

  -- 2) Kembalikan tawaran aktif milik driver ini
  select coalesce(json_agg(row_to_json(t)), '[]'::json)
  into v_result
  from (
    select
      of_row.id as offer_id,
      of_row.order_id,
      of_row.driver_id,
      of_row.status as offer_status,
      of_row.offered_at,
      of_row.expires_at,
      now() as server_now,
      jsonb_build_object(
        'id', o.id,
        'order_code', o.order_code,
        'status', o.status,
        'pickup_address', o.pickup_address,
        'dropoff_address', o.dropoff_address,
        'delivery_fee', o.delivery_fee,
        'distance_km', o.distance_km,
        'total_amount', o.total_amount,
        'payment_method', o.payment_method,
        'created_at', o.created_at,
        'branch', jsonb_build_object(
          'branch_name', b.branch_name,
          'address_text', b.address_text,
          'lat', b.lat,
          'lng', b.lng,
          'phone_wa', b.phone_wa,
          'merchants', jsonb_build_object('name', m.name)
        )
      ) as order
    from public.order_offers of_row
    join public.orders o on o.id = of_row.order_id
    left join public.merchant_branches b on b.id = o.branch_id
    left join public.merchants m on m.id = b.merchant_id
    where of_row.driver_id = v_driver.id
      and of_row.status = 'offered'
      and of_row.expires_at > now()
      and o.driver_id is null
      and o.status in ('cooking', 'ready')
    order by of_row.offered_at asc
  ) t;

  return v_result;
end;
$$;

grant execute on function public.get_my_active_order_offers() to authenticated;
