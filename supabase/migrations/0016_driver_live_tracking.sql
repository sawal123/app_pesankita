-- ============================================================================
-- 0016: Live Tracking Lokasi Driver untuk Pelanggan Pemilik Order Aktif
-- 1) RPC update_driver_location: driver aktif memperbarui koordinat GPS
-- 2) RPC get_order_driver_location: hanya pelanggan pemilik order aktif (atau admin)
--    yang dapat membaca koordinat terakhir driver saat order belum selesai/batal
-- ============================================================================

create or replace function public.update_driver_location(
  p_lat double precision,
  p_lng double precision
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  if p_lat is null or p_lng is null
     or p_lat < -90 or p_lat > 90
     or p_lng < -180 or p_lng > 180 then
    raise exception 'Koordinat GPS tidak valid.';
  end if;

  update public.drivers
  set current_lat = p_lat,
      current_lng = p_lng
  where user_id = auth.uid()
    and status = 'active';
end;
$$;

create or replace function public.get_order_driver_location(p_order_id uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_order public.orders;
  v_lat double precision;
  v_lng double precision;
begin
  if auth.uid() is null then
    return null;
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id;

  if v_order.id is null or v_order.driver_id is null then
    return null;
  end if;

  if v_order.status not in ('cooking', 'ready', 'delivering') then
    return null;
  end if;

  if v_order.customer_id <> auth.uid() and not public.is_admin_user() then
    return null;
  end if;

  select current_lat, current_lng
  into v_lat, v_lng
  from public.drivers
  where id = v_order.driver_id;

  if v_lat is null or v_lng is null then
    return null;
  end if;

  return jsonb_build_object('lat', v_lat, 'lng', v_lng);
end;
$$;
