-- ============================================================================
-- 0008: QRIS statis platform & konfirmasi pembayaran terpisah dari penyelesaian
-- ============================================================================

-- 1. Data QRIS statis pada pengaturan platform
alter table public.platform_settings
  add column if not exists qris_image_url text,
  add column if not exists qris_owner_name text;

-- 2. Waktu pembayaran dikonfirmasi (untuk rekonsiliasi & sengketa)
alter table public.orders
  add column if not exists paid_at timestamptz;

-- 3. Storage bucket untuk aset platform (gambar QRIS statis)
insert into storage.buckets (id, name, public)
values ('platform-assets', 'platform-assets', true)
on conflict (id) do nothing;

drop policy if exists "Public can view platform-assets" on storage.objects;
create policy "Public can view platform-assets" on storage.objects
  for select using (bucket_id = 'platform-assets');

drop policy if exists "Admins manage platform-assets" on storage.objects;
create policy "Admins manage platform-assets" on storage.objects
  for all using (bucket_id = 'platform-assets' and public.is_admin_user())
  with check (bucket_id = 'platform-assets' and public.is_admin_user());

-- 4. RPC: Konfirmasi pembayaran diterima (driver yang ditugaskan atau admin)
create or replace function public.mark_order_paid(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver_id uuid;
  v_order public.orders;
begin
  select id into v_driver_id
  from public.drivers
  where user_id = auth.uid()
  limit 1;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.id is null then
    raise exception 'Order tidak ditemukan.';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'Order sudah dibatalkan.';
  end if;

  if not (
    public.is_admin_user()
    or (v_driver_id is not null and v_order.driver_id = v_driver_id)
  ) then
    raise exception 'Hanya driver yang ditugaskan atau admin yang dapat mengonfirmasi pembayaran.';
  end if;

  if v_order.payment_status = 'paid' then
    return v_order;
  end if;

  update public.orders
  set payment_status = 'paid',
      paid_at = now()
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$;

-- 5. RPC penyelesaian: pembayaran tidak lagi otomatis ditandai lunas
create or replace function public.complete_driver_delivery(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver public.drivers;
  v_order public.orders;
  v_commission_pct numeric := 10;
  v_commission numeric := 0;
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

  select coalesce(commission_percent, 10) into v_commission_pct
  from public.platform_settings
  where id = 1;

  v_commission := round(coalesce(v_order.delivery_fee, 0) * v_commission_pct / 100.0);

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

  return v_order;
end;
$$;
