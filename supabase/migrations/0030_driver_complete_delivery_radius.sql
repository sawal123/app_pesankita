-- ============================================================================
-- 0030: Validasi Radius Selesai Pengantaran Driver (default 20 meter)
-- 1) Kolom platform_settings.driver_complete_radius_meters (default 20 meter,
--    dapat diubah oleh Admin; nilai 0 menonaktifkan batas radius).
-- 2) Perbarui RPC complete_driver_delivery untuk memverifikasi jarak GPS driver
--    terhadap lokasi pembeli (dropoff_lat, dropoff_lng) sebelum menyelesaikan order.
-- ============================================================================

alter table public.platform_settings
  add column if not exists driver_complete_radius_meters integer not null default 20;

drop function if exists public.complete_driver_delivery(uuid);

create or replace function public.complete_driver_delivery(
  p_order_id uuid,
  p_driver_lat double precision default null,
  p_driver_lng double precision default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_order public.orders;
  v_settings public.platform_settings;
  v_commission_pct numeric := 10;
  v_commission numeric := 0;
  v_app_fee numeric := 0;
  v_max_radius_m integer := 20;
  v_lat double precision;
  v_lng double precision;
  v_distance_m integer;
begin
  select * into v_driver
  from public.drivers
  where user_id = auth.uid()
  limit 1;

  if v_driver.id is null then
    raise exception 'Data driver tidak ditemukan.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
    and driver_id = v_driver.id
  for update;

  if v_order.id is null then
    raise exception 'Order tidak ditemukan atau bukan milik Anda.';
  end if;

  if v_order.status = 'completed' then
    return v_order;
  end if;

  if v_order.status <> 'delivering' then
    raise exception 'Order harus dalam status diantar sebelum diselesaikan.';
  end if;

  if v_order.payment_status <> 'paid' then
    raise exception 'Konfirmasi pembayaran diterima terlebih dahulu sebelum menyelesaikan order.';
  end if;

  select * into v_settings
  from public.platform_settings
  where id = 1;

  v_commission_pct := coalesce(v_settings.commission_percent, 10);
  v_max_radius_m := coalesce(v_settings.driver_complete_radius_meters, 20);

  -- Validasi radius penyelesaian pengantaran dari titik lokasi pembeli
  if v_max_radius_m > 0
     and v_order.dropoff_lat is not null
     and v_order.dropoff_lng is not null then
    v_lat := coalesce(p_driver_lat, v_driver.current_lat);
    v_lng := coalesce(p_driver_lng, v_driver.current_lng);

    if v_lat is null or v_lng is null then
      raise exception 'Lokasi GPS Anda belum terdeteksi. Aktifkan GPS untuk menyelesaikan pesanan.';
    end if;

    v_distance_m := round(
      public.haversine_km(v_lat, v_lng, v_order.dropoff_lat, v_order.dropoff_lng) * 1000.0
    )::integer;

    if v_distance_m > v_max_radius_m then
      raise exception 'Anda masih berjarak % meter dari lokasi pembeli. Dekati hingga radius maksimal % meter untuk menyelesaikan pesanan.',
        v_distance_m, v_max_radius_m;
    end if;

    -- Perbarui posisi terakhir driver dengan koordinat saat tiba
    update public.drivers
    set current_lat = v_lat,
        current_lng = v_lng
    where id = v_driver.id;
  end if;

  v_commission := round(coalesce(v_order.delivery_fee, 0) * v_commission_pct / 100.0);

  -- app_fee hanya dipotong untuk COD: driver memegang uang tunai platform.
  if v_order.payment_method = 'cod' then
    v_app_fee := coalesce(v_order.app_fee, 0);
  end if;

  update public.orders
  set status = 'completed',
      completed_at = now()
  where id = p_order_id
  returning * into v_order;

  if v_commission > 0 then
    update public.drivers
    set wallet_balance = wallet_balance - v_commission
    where id = v_driver.id;

    insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
    values (
      v_driver.id,
      v_order.id,
      'commission_cut',
      -v_commission,
      'Potongan Komisi (' || v_commission_pct || '%) Order ' || v_order.order_code
    );
  end if;

  if v_app_fee > 0 then
    update public.drivers
    set wallet_balance = wallet_balance - v_app_fee
    where id = v_driver.id;

    insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description)
    values (
      v_driver.id,
      v_order.id,
      'app_fee_cut',
      -v_app_fee,
      'Potongan Biaya Layanan Order ' || v_order.order_code
    );
  end if;

  return v_order;
end;
$$;

grant execute on function public.complete_driver_delivery(uuid, double precision, double precision) to authenticated;
