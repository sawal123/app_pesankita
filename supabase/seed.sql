-- ============================================================================
-- Kita Pesan - Seeder Data Lengkap (Idempotent)
-- Jalankan di Supabase Dashboard -> SQL Editor -> New Query
--
-- Isi Seeder:
--   - 1 Akun User/Customer (pakai akun customer yang ada, atau buat user@kitapesan.id)
--   - 1 Akun Driver Aktif   (pakai driver yang ada, atau buat driver@kitapesan.id)
--   - 1 Akun Merchant Owner (pakai merchant yang ada, atau buat merchant@kitapesan.id)
--   - 4 Merchant + Cabang + Menu lengkap + Promo aktif
--     (otomatis menambah menu jika cabang warung milik Anda belum punya menu)
--   - 12 Transaksi Dummy (Hari ini, 7 hari, 30 hari) + Order Items + Wallet Logs
--
-- Password default untuk akun demo baru: Password123!
-- ============================================================================

create extension if not exists "pgcrypto";

do $$
declare
  v_customer_id uuid;
  v_driver_user_id uuid;
  v_driver_id uuid;
  v_merchant_owner_id uuid;

  v_m1_id uuid;
  v_m2_id uuid;
  v_m3_id uuid;
  v_m4_id uuid;

  v_b1_id uuid;
  v_b1b_id uuid;
  v_b2_id uuid;
  v_b3_id uuid;
  v_b4_id uuid;

  v_existing_branch record;
  v_menu_ayam uuid;
  v_menu_nasgor uuid;
  v_menu_esteh uuid;
  v_menu_esjeruk uuid;
  v_menu_bakmi uuid;

  v_order_id uuid;
begin
  -- ==========================================================================
  -- 1. AKUN USER / CUSTOMER (HANYA 1)
  -- ==========================================================================
  select id into v_customer_id
  from public.profiles
  where is_customer = true and is_merchant = false and is_driver = false and is_admin = false
  order by created_at asc
  limit 1;

  if v_customer_id is null then
    select id into v_customer_id from auth.users where email = 'user@kitapesan.id' limit 1;
  end if;

  if v_customer_id is null then
    v_customer_id := gen_random_uuid();
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at, confirmation_token, email_change,
      email_change_token_new, recovery_token
    ) values (
      v_customer_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      'user@kitapesan.id',
      crypt('Password123!', gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Raka Pratama"}'::jsonb,
      now(), now(), '', '', '', ''
    );

    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(),
      v_customer_id,
      v_customer_id::text,
      jsonb_build_object('sub', v_customer_id::text, 'email', 'user@kitapesan.id'),
      'email',
      now(), now(), now()
    ) on conflict do nothing;
  end if;

  insert into public.profiles (id, full_name, phone, is_customer)
  values (v_customer_id, 'Raka Pratama', '081288901122', true)
  on conflict (id) do update
  set full_name = case when coalesce(public.profiles.full_name, '') = '' then 'Raka Pratama' else public.profiles.full_name end,
      phone = coalesce(public.profiles.phone, '081288901122');

  -- Saved addresses untuk user
  if not exists (select 1 from public.saved_addresses where user_id = v_customer_id) then
    insert into public.saved_addresses (user_id, label, address_text, landmark, lat, lng, is_default) values
      (v_customer_id, 'Rumah', 'Jl. Kemang Selatan VIII No. 14, Bangka, Jakarta Selatan', 'Pagar hitam depan mushola', -6.2655, 106.8152, true),
      (v_customer_id, 'Kantor', 'Jl. Cipete Raya No. 22, Cilandak, Jakarta Selatan', 'Gedung warna abu lantai 2', -6.2782, 106.8075, false);
  end if;

  -- ==========================================================================
  -- 2. AKUN DRIVER AKTIF (HANYA 1)
  -- ==========================================================================
  select id, user_id into v_driver_id, v_driver_user_id
  from public.drivers
  order by verified_at desc nulls last
  limit 1;

  if v_driver_id is null then
    select id into v_driver_user_id from auth.users where email = 'driver@kitapesan.id' limit 1;

    if v_driver_user_id is null then
      v_driver_user_id := gen_random_uuid();
      insert into auth.users (
        id, instance_id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at, confirmation_token, email_change,
        email_change_token_new, recovery_token
      ) values (
        v_driver_user_id,
        '00000000-0000-0000-0000-000000000000',
        'authenticated',
        'authenticated',
        'driver@kitapesan.id',
        crypt('Password123!', gen_salt('bf')),
        now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        '{"full_name":"Budi Santoso"}'::jsonb,
        now(), now(), '', '', '', ''
      );

      insert into auth.identities (
        id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
      ) values (
        gen_random_uuid(),
        v_driver_user_id,
        v_driver_user_id::text,
        jsonb_build_object('sub', v_driver_user_id::text, 'email', 'driver@kitapesan.id'),
        'email',
        now(), now(), now()
      ) on conflict do nothing;
    end if;

    insert into public.profiles (id, full_name, phone, is_driver)
    values (v_driver_user_id, 'Budi Santoso', '081234567890', true)
    on conflict (id) do update set is_driver = true;

    insert into public.drivers (
      user_id, status, address_domicile, vehicle_type, vehicle_brand,
      vehicle_year, plate_number, is_online, current_lat, current_lng,
      wallet_balance, verified_at
    ) values (
      v_driver_user_id, 'active', 'Jl. Kemang Timur No. 12, Jakarta Selatan',
      'motor', 'Honda Vario 125', 2022, 'B 4821 KMG', true,
      -6.2610, 106.8140, 250000, now()
    )
    on conflict (user_id) do update set status = 'active'
    returning id into v_driver_id;
  end if;

  -- ==========================================================================
  -- 3. AKUN MERCHANT OWNER (PAKAI YANG SUDAH ADA ATAU BUAT BARU)
  -- ==========================================================================
  select owner_id into v_merchant_owner_id
  from public.merchants
  order by created_at asc
  limit 1;

  if v_merchant_owner_id is null then
    select id into v_merchant_owner_id
    from public.profiles
    where is_merchant = true
    order by created_at asc
    limit 1;
  end if;

  if v_merchant_owner_id is null then
    select id into v_merchant_owner_id from auth.users where email = 'merchant@kitapesan.id' limit 1;
  end if;

  if v_merchant_owner_id is null then
    v_merchant_owner_id := gen_random_uuid();
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at, confirmation_token, email_change,
      email_change_token_new, recovery_token
    ) values (
      v_merchant_owner_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      'merchant@kitapesan.id',
      crypt('Password123!', gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Ibu Sari Nusantara"}'::jsonb,
      now(), now(), '', '', '', ''
    );

    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(),
      v_merchant_owner_id,
      v_merchant_owner_id::text,
      jsonb_build_object('sub', v_merchant_owner_id::text, 'email', 'merchant@kitapesan.id'),
      'email',
      now(), now(), now()
    ) on conflict do nothing;
  end if;

  insert into public.profiles (id, full_name, phone, is_merchant)
  values (v_merchant_owner_id, 'Ibu Sari Nusantara', '081311223344', true)
  on conflict (id) do update set is_merchant = true;

  -- Jika akun merchant yang sudah ada memiliki cabang, tambahkan menu default
  -- (cek per nama menu agar tetap aman jika cabang sudah punya 1-2 menu tes)
  for v_existing_branch in
    select b.id
    from public.merchant_branches b
    join public.merchants m on m.id = b.merchant_id
    where m.owner_id = v_merchant_owner_id
  loop
    if not exists (select 1 from public.menus mn where mn.branch_id = v_existing_branch.id and mn.name = 'Ayam Bakar Madu Spesial') then
      insert into public.menus (branch_id, category, name, description, price, image_url, is_available)
      values (v_existing_branch.id, 'Nasi & Ayam', 'Ayam Bakar Madu Spesial', 'Ayam bakar bumbu madu dengan lalapan segar dan sambal terasi.', 38000, 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=800&q=80', true);
    end if;

    if not exists (select 1 from public.menus mn where mn.branch_id = v_existing_branch.id and mn.name = 'Nasi Goreng Kampung') then
      insert into public.menus (branch_id, category, name, description, price, image_url, is_available)
      values (v_existing_branch.id, 'Nasi & Ayam', 'Nasi Goreng Kampung', 'Nasi goreng bumbu tradisional dengan telur mata sapi dan kerupuk.', 32000, 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=800&q=80', true);
    end if;

    if not exists (select 1 from public.menus mn where mn.branch_id = v_existing_branch.id and mn.name = 'Tahu Tempe Bacem') then
      insert into public.menus (branch_id, category, name, description, price, image_url, is_available)
      values (v_existing_branch.id, 'Camilan', 'Tahu Tempe Bacem', 'Tahu dan tempe bacem manis gurih isi 4 potong.', 15000, 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80', true);
    end if;

    if not exists (select 1 from public.menus mn where mn.branch_id = v_existing_branch.id and mn.name = 'Es Jeruk Peras') then
      insert into public.menus (branch_id, category, name, description, price, image_url, is_available)
      values (v_existing_branch.id, 'Minuman', 'Es Jeruk Peras', 'Jeruk peras asli segar tanpa pemanis buatan.', 12000, 'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=800&q=80', true);
    end if;

    if not exists (select 1 from public.menus mn where mn.branch_id = v_existing_branch.id and mn.name = 'Es Teh Manis') then
      insert into public.menus (branch_id, category, name, description, price, image_url, is_available)
      values (v_existing_branch.id, 'Minuman', 'Es Teh Manis', 'Teh melati dingin menyegarkan.', 8000, 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=800&q=80', true);
    end if;
  end loop;

  -- ==========================================================================
  -- 4. BEBERAPA MERCHANT, CABANG, MENU & PROMO
  -- ==========================================================================
  -- Merchant 1: Warung Nusantara (2 cabang)
  select id into v_m1_id from public.merchants where slug = 'warung-nusantara' limit 1;
  if v_m1_id is null then
    insert into public.merchants (owner_id, name, slug, description, logo_url, is_active)
    values (
      v_merchant_owner_id,
      'Warung Nusantara',
      'warung-nusantara',
      'Masakan rumahan khas Nusantara dengan bumbu rempah pilihan.',
      'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=80',
      true
    )
    returning id into v_m1_id;

    insert into public.merchant_branches (merchant_id, branch_name, phone_wa, address_text, district, lat, lng, open_time, close_time, is_open, is_active)
    values (v_m1_id, 'Kemang', '081311223344', 'Jl. Kemang Raya No. 18, Jakarta Selatan', 'Kemang', -6.2607, 106.8131, '08:00', '22:00', true, true)
    returning id into v_b1_id;

    insert into public.merchant_branches (merchant_id, branch_name, phone_wa, address_text, district, lat, lng, open_time, close_time, is_open, is_active)
    values (v_m1_id, 'Cipete', '081311223345', 'Jl. Cipete Raya No. 45, Jakarta Selatan', 'Cipete', -6.2760, 106.8050, '09:00', '21:30', true, true)
    returning id into v_b1b_id;

    insert into public.menus (branch_id, category, name, description, price, image_url, is_available) values
      (v_b1_id, 'Nasi & Ayam', 'Ayam Bakar Madu Spesial', 'Ayam bakar oles madu hutan dengan sambal terasi dan lalapan.', 38000, 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=800&q=80', true),
      (v_b1_id, 'Nasi & Ayam', 'Nasi Goreng Kampung', 'Nasi goreng kampung lengkap dengan ayam suwir, telur, dan acar.', 32000, 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=800&q=80', true),
      (v_b1_id, 'Camilan', 'Tahu Tempe Bacem', 'Paket 4 potong tahu dan tempe bacem manis gurih.', 15000, 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80', true),
      (v_b1_id, 'Minuman', 'Es Jeruk Peras', 'Perasan jeruk murni segar dengan es batu kristal.', 12000, 'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=800&q=80', true),
      (v_b1_id, 'Minuman', 'Es Teh Manis', 'Teh melati manis dingin.', 8000, 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=800&q=80', true),
      (v_b1b_id, 'Nasi & Ayam', 'Ayam Bakar Madu Spesial', 'Ayam bakar oles madu hutan dengan sambal terasi.', 38000, 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=800&q=80', true),
      (v_b1b_id, 'Nasi & Ayam', 'Soto Betawi Daging', 'Soto kuah santan gurih dengan emping dan acar.', 42000, 'https://images.unsplash.com/photo-1547592166-23ac45744acd?auto=format&fit=crop&w=800&q=80', true);

    insert into public.merchant_promos (branch_id, title, description, discount_type, discount_value, min_order_amount, is_active) values
      (v_b1_id, 'Diskon 20% Makan Siang', 'Berlaku untuk minimal belanja Rp50.000 di Cabang Kemang.', 'percent', 20, 50000, true),
      (v_b1_id, 'Potongan Rp10.000 Hemat', 'Potongan langsung untuk pesanan keluarga minimal Rp80.000.', 'fixed', 10000, 80000, true);
  else
    select id into v_b1_id from public.merchant_branches where merchant_id = v_m1_id order by branch_name asc limit 1;
  end if;

  -- Merchant 2: Bakmi Sedap Jaya
  select id into v_m2_id from public.merchants where slug = 'bakmi-sedap-jaya' limit 1;
  if v_m2_id is null then
    insert into public.merchants (owner_id, name, slug, description, logo_url, is_active)
    values (
      v_merchant_owner_id,
      'Bakmi Sedap Jaya',
      'bakmi-sedap-jaya',
      'Bakmi ayam karet homemade kenyal dengan pangsit rebus gurih.',
      'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=900&q=80',
      true
    )
    returning id into v_m2_id;

    insert into public.merchant_branches (merchant_id, branch_name, phone_wa, address_text, district, lat, lng, open_time, close_time, is_open, is_active)
    values (v_m2_id, 'Pondok Indah', '081322334455', 'Jl. Metro Pondok Indah No. 12, Jakarta Selatan', 'Pondok Indah', -6.2650, 106.7840, '07:00', '21:00', true, true)
    returning id into v_b2_id;

    insert into public.menus (branch_id, category, name, description, price, image_url, is_available) values
      (v_b2_id, 'Bakmi', 'Bakmi Ayam Komplit Pangsit', 'Mie karet kenyal dengan topping ayam cincang, bakso, dan 2 pangsit.', 34000, 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80', true),
      (v_b2_id, 'Bakmi', 'Yamin Manis Bakso Urat', 'Mie yamin kecap manis spesial dengan 3 bakso urat sapi.', 36000, 'https://images.unsplash.com/photo-1552611052-33e04de081de?auto=format&fit=crop&w=800&q=80', true),
      (v_b2_id, 'Camilan', 'Pangsit Goreng Isi 5', 'Pangsit goreng renyah isi ayam udang dengan saus asam manis.', 22000, 'https://images.unsplash.com/photo-1496116218417-1a781b1c416c?auto=format&fit=crop&w=800&q=80', true),
      (v_b2_id, 'Minuman', 'Liang Teh Dingin', 'Minuman herbal segar pereda panas dalam.', 10000, 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=800&q=80', true);

    insert into public.merchant_promos (branch_id, title, description, discount_type, discount_value, min_order_amount, is_active) values
      (v_b2_id, 'Diskon 15% Sarapan Bakmi', 'Minimal belanja Rp40.000 di Bakmi Sedap Jaya.', 'percent', 15, 40000, true);
  end if;

  -- Merchant 3: Kopi & Camilan Senja
  select id into v_m3_id from public.merchants where slug = 'kopi-senja' limit 1;
  if v_m3_id is null then
    insert into public.merchants (owner_id, name, slug, description, logo_url, is_active)
    values (
      v_merchant_owner_id,
      'Kopi & Camilan Senja',
      'kopi-senja',
      'Kopi susu gula aren kekinian dan aneka roti bakar hangat.',
      'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=900&q=80',
      true
    )
    returning id into v_m3_id;

    insert into public.merchant_branches (merchant_id, branch_name, phone_wa, address_text, district, lat, lng, open_time, close_time, is_open, is_active)
    values (v_m3_id, 'Fatmawati', '081355667788', 'Jl. RS Fatmawati No. 88, Jakarta Selatan', 'Fatmawati', -6.2845, 106.7965, '08:00', '23:00', true, true)
    returning id into v_b3_id;

    insert into public.menus (branch_id, category, name, description, price, image_url, is_available) values
      (v_b3_id, 'Minuman', 'Es Kopi Susu Gula Aren', 'Espresso house blend dengan susu segar dan gula aren organik.', 22000, 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=800&q=80', true),
      (v_b3_id, 'Minuman', 'Matcha Latte Dingin', 'Pure Uji Matcha dengan susu creamy.', 26000, 'https://images.unsplash.com/photo-1515823064-d6e0c04616a7?auto=format&fit=crop&w=800&q=80', true),
      (v_b3_id, 'Camilan', 'Roti Bakar Cokelat Keju', 'Roti tebal panggang mentega dengan meses cokelat dan parutan keju.', 24000, 'https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=800&q=80', true),
      (v_b3_id, 'Camilan', 'Pisang Goreng Krispi', 'Pisang kepok manis goreng tepung renyah isi 5.', 18000, 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=800&q=80', true);
  end if;

  -- Merchant 4: Ayam Geprek Sambal Korek
  select id into v_m4_id from public.merchants where slug = 'ayam-geprek-korek' limit 1;
  if v_m4_id is null then
    insert into public.merchants (owner_id, name, slug, description, logo_url, is_active)
    values (
      v_merchant_owner_id,
      'Ayam Geprek Sambal Korek',
      'ayam-geprek-korek',
      'Ayam crispy geprek dengan sambal bawang korek pedas nampol.',
      'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=900&q=80',
      true
    )
    returning id into v_m4_id;

    insert into public.merchant_branches (merchant_id, branch_name, phone_wa, address_text, district, lat, lng, open_time, close_time, is_open, is_active)
    values (v_m4_id, 'Tebet', '081399887766', 'Jl. Tebet Barat Dalam No. 31, Jakarta Selatan', 'Tebet', -6.2315, 106.8490, '10:00', '22:00', true, true)
    returning id into v_b4_id;

    insert into public.menus (branch_id, category, name, description, price, image_url, is_available) values
      (v_b4_id, 'Nasi & Ayam', 'Paket Geprek Sambal Korek', 'Nasi hangat, ayam geprek crispy, sambal korek, dan timun.', 25000, 'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=800&q=80', true),
      (v_b4_id, 'Nasi & Ayam', 'Geprek Keju Mozzarella', 'Ayam geprek dengan lelehan keju mozzarella panggang.', 33000, 'https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=800&q=80', true),
      (v_b4_id, 'Minuman', 'Es Milo Dino', 'Minuman cokelat dingin dengan taburan bubuk Milo melimpah.', 14000, 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=800&q=80', true);
  end if;

  -- ==========================================================================
  -- 5. DATA DUMMY TRANSAKSI UNTUK LAPORAN (HARI INI, 7 HARI, 30 HARI)
  -- ==========================================================================
  -- Ambil cabang utama milik merchant owner untuk data laporan
  select b.id into v_b1_id
  from public.merchant_branches b
  join public.merchants m on m.id = b.merchant_id
  where m.owner_id = v_merchant_owner_id
  order by m.created_at asc
  limit 1;

  select id into v_menu_ayam from public.menus where branch_id = v_b1_id and name ilike '%Ayam%' limit 1;
  select id into v_menu_nasgor from public.menus where branch_id = v_b1_id and name ilike '%Nasi%' limit 1;
  select id into v_menu_esjeruk from public.menus where branch_id = v_b1_id and name ilike '%Jeruk%' limit 1;
  select id into v_menu_esteh from public.menus where branch_id = v_b1_id and name ilike '%Teh%' limit 1;

  if not exists (select 1 from public.orders where order_code like '#RK-SEED-%') then
    -- A. 3 Completed orders HARI INI
    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at, completed_at)
    values (
      '#RK-SEED-01', 'food', v_customer_id, v_b1_id, v_driver_id, 'completed',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Kemang Selatan VIII No. 14', -6.2655, 106.8152,
      1.2, 88000, 7500, 2000, 0, 97500, 'cod', 'paid',
      now() - interval '3 hours', now() - interval '2 hours 30 minutes'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_ayam, 'Ayam Bakar Madu Spesial', 38000, 2),
      (v_order_id, v_menu_esjeruk, 'Es Jeruk Peras', 12000, 1);

    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at, completed_at)
    values (
      '#RK-SEED-02', 'food', v_customer_id, v_b1_id, v_driver_id, 'completed',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Cipete Raya No. 22', -6.2782, 106.8075,
      2.4, 72000, 10000, 2000, 0, 84000, 'qris', 'paid',
      now() - interval '2 hours', now() - interval '1 hour 25 minutes'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_nasgor, 'Nasi Goreng Kampung', 32000, 2),
      (v_order_id, v_menu_esteh, 'Es Teh Manis', 8000, 1);

    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at, completed_at)
    values (
      '#RK-SEED-03', 'food', v_customer_id, v_b1_id, v_driver_id, 'completed',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Kemang Timur No. 5', -6.2630, 106.8180,
      1.0, 50000, 5000, 2000, 0, 57000, 'cod', 'paid',
      now() - interval '1 hour', now() - interval '35 minutes'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_ayam, 'Ayam Bakar Madu Spesial', 38000, 1),
      (v_order_id, v_menu_esjeruk, 'Es Jeruk Peras', 12000, 1);

    -- B. 3 Completed orders KEMARIN & 2-5 HARI LALU (Masuk laporan 7 Hari & perbandingan kemarin)
    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at, completed_at)
    values (
      '#RK-SEED-04', 'food', v_customer_id, v_b1_id, v_driver_id, 'completed',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Kemang Selatan VIII No. 14', -6.2655, 106.8152,
      1.5, 114000, 7500, 2000, 10000, 113500, 'qris', 'paid',
      now() - interval '1 day 2 hours', now() - interval '1 day 1 hour'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_ayam, 'Ayam Bakar Madu Spesial', 38000, 3);

    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at, completed_at)
    values (
      '#RK-SEED-05', 'food', v_customer_id, v_b1_id, v_driver_id, 'completed',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Cipete Raya No. 22', -6.2782, 106.8075,
      2.2, 88000, 10000, 2000, 0, 100000, 'cod', 'paid',
      now() - interval '3 days', now() - interval '3 days' + interval '30 minutes'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_nasgor, 'Nasi Goreng Kampung', 32000, 2),
      (v_order_id, v_menu_esjeruk, 'Es Jeruk Peras', 12000, 2);

    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at, completed_at)
    values (
      '#RK-SEED-06', 'food', v_customer_id, v_b1_id, v_driver_id, 'completed',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Kemang Selatan VIII No. 14', -6.2655, 106.8152,
      1.1, 130000, 5000, 2000, 0, 137000, 'qris', 'paid',
      now() - interval '5 days', now() - interval '5 days' + interval '25 minutes'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_ayam, 'Ayam Bakar Madu Spesial', 38000, 2),
      (v_order_id, v_menu_nasgor, 'Nasi Goreng Kampung', 32000, 1),
      (v_order_id, v_menu_esjeruk, 'Es Jeruk Peras', 12000, 1),
      (v_order_id, v_menu_esteh, 'Es Teh Manis', 8000, 1);

    -- C. 2 Completed orders 12 & 20 HARI LALU (Masuk laporan 30 Hari)
    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at, completed_at)
    values (
      '#RK-SEED-07', 'food', v_customer_id, v_b1_id, v_driver_id, 'completed',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Kemang Selatan VIII No. 14', -6.2655, 106.8152,
      1.8, 152000, 7500, 2000, 0, 161500, 'cod', 'paid',
      now() - interval '12 days', now() - interval '12 days' + interval '35 minutes'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_ayam, 'Ayam Bakar Madu Spesial', 38000, 4);

    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at, completed_at)
    values (
      '#RK-SEED-08', 'food', v_customer_id, v_b1_id, v_driver_id, 'completed',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Cipete Raya No. 22', -6.2782, 106.8075,
      2.6, 96000, 10000, 2000, 0, 108000, 'qris', 'paid',
      now() - interval '20 days', now() - interval '20 days' + interval '40 minutes'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_nasgor, 'Nasi Goreng Kampung', 32000, 3);

    -- D. 1 Order aktif 'pending' (Muncul di Merchant sebagai Perlu Aksi)
    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, customer_note, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at)
    values (
      '#RK-SEED-09', 'food', v_customer_id, v_b1_id, null, 'pending',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Kemang Selatan VIII No. 14', -6.2655, 106.8152,
      'Sambal dipisah, tidak terlalu pedas',
      1.2, 88000, 5000, 2000, 0, 95000, 'cod', 'unpaid',
      now() - interval '5 minutes'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_ayam, 'Ayam Bakar Madu Spesial', 38000, 2),
      (v_order_id, v_menu_esjeruk, 'Es Jeruk Peras', 12000, 1);

    -- E. 1 Order 'ready' tanpa driver (Muncul di Beranda Driver untuk diambil!)
    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at)
    values (
      '#RK-SEED-10', 'food', v_customer_id, v_b1_id, null, 'ready',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Cipete Raya No. 22', -6.2782, 106.8075,
      2.1, 56000, 7500, 2000, 0, 65500, 'cod', 'unpaid',
      now() - interval '12 minutes'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_nasgor, 'Nasi Goreng Kampung', 32000, 1),
      (v_order_id, v_menu_esjeruk, 'Es Jeruk Peras', 12000, 2);

    -- F. 1 Order 'cancelled' (Riwayat batal)
    insert into public.orders (order_code, service_type, customer_id, branch_id, driver_id, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, cancel_reason, distance_km, subtotal_amount, delivery_fee, app_fee, discount_amount, total_amount, payment_method, payment_status, created_at)
    values (
      '#RK-SEED-11', 'food', v_customer_id, v_b1_id, null, 'cancelled',
      'Jl. Kemang Raya No. 18', -6.2607, 106.8131,
      'Jl. Kemang Selatan VIII No. 14', -6.2655, 106.8152,
      'Pelanggan mengubah pesanan',
      1.2, 38000, 5000, 2000, 0, 45000, 'cod', 'unpaid',
      now() - interval '2 days'
    ) returning id into v_order_id;
    insert into public.order_items (order_id, menu_id, menu_name_snapshot, unit_price_snapshot, quantity) values
      (v_order_id, v_menu_ayam, 'Ayam Bakar Madu Spesial', 38000, 1);

    -- G. Driver Wallet Logs untuk transaksi selesai di atas
    if not exists (select 1 from public.driver_wallet_logs where driver_id = v_driver_id) then
      insert into public.driver_wallet_logs (driver_id, order_id, type, amount, description, created_at) values
        (v_driver_id, null, 'topup', 250000, 'Top-Up Awal Saldo Deposit', now() - interval '7 days'),
        (v_driver_id, null, 'commission_cut', -750, 'Potongan Komisi (10%) Order #RK-SEED-01', now() - interval '2 hours 30 minutes'),
        (v_driver_id, null, 'commission_cut', -1000, 'Potongan Komisi (10%) Order #RK-SEED-02', now() - interval '1 hour 25 minutes'),
        (v_driver_id, null, 'commission_cut', -500, 'Potongan Komisi (10%) Order #RK-SEED-03', now() - interval '35 minutes');
    end if;
  end if;
end $$;

-- ============================================================================
-- HERO SLIDER DUMMY (6 slide, idempoten)
-- ============================================================================
insert into public.hero_slides (id, name, image_url, link_url, sort_order, is_active) values
  (
    'a1111111-1111-4111-8111-111111111101',
    'Promo Hemat Akhir Pekan',
    'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=1200&q=80',
    '/profile/vouchers',
    10,
    true
  ),
  (
    'a1111111-1111-4111-8111-111111111102',
    'Gratis Ongkir 2 km Pertama',
    'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1200&q=80',
    '/profile/vouchers',
    20,
    true
  ),
  (
    'a1111111-1111-4111-8111-111111111103',
    'Menu Baru: Bakmi Spesial',
    'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=1200&q=80',
    '/',
    30,
    true
  ),
  (
    'a1111111-1111-4111-8111-111111111104',
    'Diskon 20% Warung Favorit',
    'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=1200&q=80',
    '/profile/vouchers',
    40,
    true
  ),
  (
    'a1111111-1111-4111-8111-111111111105',
    'Makan Siang Lebih Murah',
    'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=1200&q=80',
    '/',
    50,
    true
  ),
  (
    'a1111111-1111-4111-8111-111111111106',
    'Bayar di Tempat (COD) Tetap Bisa',
    'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80',
    null,
    60,
    true
  )
on conflict (id) do nothing;
