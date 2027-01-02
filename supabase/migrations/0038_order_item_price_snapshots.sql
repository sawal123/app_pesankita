-- Simpan harga per baris keranjang, termasuk opsi berbeda untuk menu yang sama.
begin;

create or replace function public.create_customer_order(
  p_branch_id uuid,
  p_dropoff_address text,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision,
  p_customer_note text default null,
  p_payment_method text default 'cod',
  p_promo_id uuid default null,
  p_items jsonb default '[]'::jsonb,
  p_recipient_name text default null,
  p_recipient_phone text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles;
  v_branch public.merchant_branches;
  v_settings public.platform_settings;
  v_item jsonb;
  v_menu public.menus;
  v_qty int;
  v_extra numeric;
  v_unit_price numeric;
  v_subtotal numeric := 0;
  v_price_map jsonb := '{}'::jsonb;
  v_item_index integer := 0;
  v_distance_km numeric := 1;
  v_delivery_fee numeric := 5000;
  v_app_fee numeric := 0;
  v_discount numeric := 0;
  v_total numeric := 0;
  v_promo public.merchant_promos;
  v_order_code text;
  v_order public.orders;
  v_attempt int := 0;
  v_recipient_name text;
  v_recipient_phone text;
begin
  if v_user_id is null then
    raise exception 'Silakan masuk terlebih dahulu untuk membuat pesanan.';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_user_id;

  if v_profile.id is null or coalesce(v_profile.is_blocked, false) then
    raise exception 'Akun Anda sedang dibatasi. Hubungi admin.';
  end if;

  if v_profile.deleted_at is not null then
    raise exception 'Akun sudah dihapus.';
  end if;

  if p_payment_method not in ('cod', 'qris') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;

  if p_dropoff_lat is null or p_dropoff_lng is null then
    raise exception 'Lokasi pengantaran tidak valid. Pilih titik pada peta.';
  end if;

  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'Keranjang belanja masih kosong.';
  end if;

  select * into v_branch
  from public.merchant_branches
  where id = p_branch_id and is_active = true;

  if v_branch.id is null then
    raise exception 'Cabang warung tidak ditemukan.';
  end if;

  if not v_branch.is_open then
    raise exception 'Maaf, cabang warung sedang tutup.';
  end if;

  select * into v_settings
  from public.platform_settings
  where id = 1;

  if p_payment_method = 'cod' and v_settings.enable_cod = false then
    raise exception 'Pembayaran tunai (COD) sedang dinonaktifkan.';
  end if;

  if p_payment_method = 'qris' and v_settings.enable_qris = false then
    raise exception 'Pembayaran QRIS sedang dinonaktifkan.';
  end if;

  v_recipient_name := coalesce(
    nullif(trim(coalesce(p_recipient_name, '')), ''),
    nullif(trim(coalesce(v_profile.full_name, '')), ''),
    'Pelanggan'
  );
  v_recipient_phone := coalesce(
    nullif(trim(coalesce(p_recipient_phone, '')), ''),
    nullif(trim(coalesce(v_profile.phone, '')), '')
  );

  -- Hitung subtotal dari harga menu resmi + validasi opsi tambahan
  v_item_index := 0;
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_item_index := v_item_index + 1;
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_qty <= 0 then
      raise exception 'Jumlah item harus minimal 1.';
    end if;
    if v_qty > 99 then
      raise exception 'Jumlah item per menu maksimal 99.';
    end if;

    select * into v_menu
    from public.menus
    where id = (v_item->>'menu_id')::uuid
      and branch_id = p_branch_id
      and is_available = true for share;

    if v_menu.id is null then
      raise exception 'Salah satu menu sudah habis atau tidak tersedia.';
    end if;

    -- Tolak juga katalog lama yang belum tersentuh trigger validasi 0037.
    if v_menu.price::text in ('NaN','Infinity','-Infinity') or v_menu.price < 0
      or v_menu.price <> trunc(v_menu.price) then
      raise exception 'Harga menu tidak valid. Hubungi warung untuk memperbarui menu.';
    end if;

    if v_menu.options is not null and jsonb_array_length(v_menu.options) > 0 then
      select coalesce(sum(coalesce((o.value->>'add_price')::numeric, 0)), 0)
      into v_extra
      from jsonb_array_elements(v_menu.options) o
      where (o.value->>'name') = coalesce(v_item->'selected_options'->>'spice_level', '');
    else
      v_extra := coalesce((v_item->'selected_options'->>'extra_price')::numeric, 0);
      if v_extra not in (0, 2000) then
        raise exception 'Data opsi menu tidak valid. Muat ulang halaman menu lalu coba lagi.';
      end if;
    end if;

    if v_extra::text in ('NaN','Infinity','-Infinity') or v_extra < 0 or v_extra <> trunc(v_extra) then
      raise exception 'Harga opsi menu tidak valid. Hubungi warung untuk memperbarui menu.';
    end if;
    v_unit_price := v_menu.price + greatest(0, coalesce(v_extra, 0));
    v_subtotal := v_subtotal + (v_unit_price * v_qty);
    v_price_map := v_price_map || jsonb_build_object(v_item_index::text, v_unit_price);
  end loop;

  -- Jarak haversine (km)
  v_distance_km := round((
    6371 * acos(
      least(1.0, greatest(-1.0,
        cos(radians(v_branch.lat)) * cos(radians(p_dropoff_lat)) *
        cos(radians(p_dropoff_lng) - radians(v_branch.lng)) +
        sin(radians(v_branch.lat)) * sin(radians(p_dropoff_lat))
      ))
    )
  )::numeric, 1);

  if v_distance_km < 0.2 then
    v_distance_km := 0.5;
  end if;

  if coalesce(v_settings.max_driver_radius_km, 0) > 0
     and v_distance_km > v_settings.max_driver_radius_km then
    raise exception 'Alamat pengantaran berada di luar area layanan.';
  end if;

  v_delivery_fee := coalesce(v_settings.base_delivery_fee, 5000) +
    greatest(0, ceil(v_distance_km - coalesce(v_settings.base_distance_km, 2))) *
    coalesce(v_settings.per_km_fee, 2500);

  -- Biaya layanan dihitung dari persentase ongkos kirim
  v_app_fee := round(v_delivery_fee * coalesce(v_settings.app_fee_percent, 10) / 100.0);

  -- Promo: bila dikirim tapi tidak valid/tidak memenuhi syarat, TOLAK
  if p_promo_id is not null then
    select * into v_promo
    from public.merchant_promos
    where id = p_promo_id
      and branch_id = p_branch_id
      and is_active = true;

    if v_promo.id is null then
      raise exception 'Promo tidak valid atau sudah tidak aktif. Muat ulang halaman checkout.';
    end if;

    if v_promo.discount_value::text in ('NaN','Infinity','-Infinity') or v_promo.discount_value < 0
      or v_promo.min_order_amount::text in ('NaN','Infinity','-Infinity') or v_promo.min_order_amount < 0
      or v_promo.min_order_amount <> trunc(v_promo.min_order_amount)
      or (v_promo.discount_type='percent' and v_promo.discount_value>100)
      or (v_promo.discount_type='fixed' and v_promo.discount_value<>trunc(v_promo.discount_value)) then
      raise exception 'Promo tidak valid. Hubungi warung untuk memperbarui promo.';
    end if;

    if v_subtotal < v_promo.min_order_amount then
      raise exception 'Total belanja belum memenuhi syarat minimum promo.';
    end if;

    if v_promo.discount_type = 'percent' then
      v_discount := round(v_subtotal * v_promo.discount_value / 100.0);
    else
      v_discount := v_promo.discount_value;
    end if;
    v_discount := least(v_discount, v_subtotal);
  end if;

  v_total := greatest(0, v_subtotal + v_delivery_fee + v_app_fee - v_discount);

  -- Kode order unik dengan retry (anti collision)
  loop
    v_order_code := '#RK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));
    begin
      insert into public.orders (
        order_code, service_type, customer_id, branch_id, status,
        pickup_address, pickup_lat, pickup_lng,
        dropoff_address, dropoff_lat, dropoff_lng,
        recipient_name, recipient_phone,
        customer_note, distance_km, subtotal_amount, delivery_fee,
        app_fee, discount_amount, total_amount, payment_method, payment_status
      )
      values (
        v_order_code, 'food', v_user_id, p_branch_id, 'pending',
        v_branch.address_text, v_branch.lat, v_branch.lng,
        p_dropoff_address, p_dropoff_lat, p_dropoff_lng,
        v_recipient_name, v_recipient_phone,
        nullif(trim(coalesce(p_customer_note, '')), ''),
        v_distance_km, v_subtotal, v_delivery_fee,
        v_app_fee, v_discount, v_total, p_payment_method, 'unpaid'
      )
      returning * into v_order;
      exit;
    exception
      when unique_violation then
        v_attempt := v_attempt + 1;
        if v_attempt >= 5 then
          raise exception 'Gagal membuat kode pesanan. Silakan coba lagi.';
        end if;
    end;
  end loop;

  -- Snapshot item memakai harga yang sudah divalidasi di loop pertama
  v_item_index := 0;
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_item_index := v_item_index + 1;
    v_qty := (v_item->>'quantity')::int;
    select * into v_menu
    from public.menus
    where id = (v_item->>'menu_id')::uuid;

    if v_menu.id is null then
      raise exception 'Menu tidak ditemukan. Silakan coba lagi.';
    end if;

    v_unit_price := coalesce((v_price_map->>(v_item_index::text))::numeric, v_menu.price);

    insert into public.order_items (
      order_id, menu_id, menu_name_snapshot, unit_price_snapshot,
      quantity, selected_options, item_note
    )
    values (
      v_order.id, v_menu.id, v_menu.name, v_unit_price, v_qty,
      v_item->'selected_options',
      nullif(trim(coalesce(v_item->>'item_note', '')), '')
    );
  end loop;

  return v_order;
end;
$$;

grant execute on function public.create_customer_order(
  uuid, text, double precision, double precision, text, text, uuid, jsonb, text, text
) to authenticated;

commit;
