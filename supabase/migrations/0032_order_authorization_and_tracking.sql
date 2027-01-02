-- Production hardening: akses RPC, state machine, dan broadcast lokasi privat.
-- Migrasi lama sengaja tidak diubah.
begin;

revoke all on function public.anonymize_customer_orders(uuid) from public, anon, authenticated;
grant execute on function public.anonymize_customer_orders(uuid) to service_role;

create or replace function public.cancel_customer_order(p_order_id uuid, p_reason text default null)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is null and not is_blocked
  ) then
    raise exception 'Silakan masuk dengan akun yang aktif.';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or v_order.customer_id is distinct from auth.uid() then
    raise exception 'Pesanan tidak ditemukan atau tidak dapat diakses.';
  end if;
  if v_order.status <> 'pending' then
    raise exception 'Pesanan hanya dapat dibatalkan sebelum diterima warung.';
  end if;
  update public.orders set status = 'cancelled',
    cancel_reason = coalesce(nullif(trim(p_reason), ''), 'Dibatalkan oleh Pelanggan')
  where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;
revoke all on function public.cancel_customer_order(uuid, text) from public, anon;
grant execute on function public.cancel_customer_order(uuid, text) to authenticated;

-- Semua mutasi order oleh aplikasi wajib melalui RPC, termasuk akun admin.
revoke update on public.orders from public, anon, authenticated;
drop policy if exists "Drivers can update assigned orders" on public.orders;
drop policy if exists "Merchants can update branch orders" on public.orders;
drop policy if exists "Admins can update orders" on public.orders;

create or replace function public.enforce_order_transition()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and not exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is null and not is_blocked
  ) then raise exception 'Akun tidak aktif.'; end if;
  if new.status is distinct from old.status then
    if not (
      (old.status = 'pending' and new.status in ('cooking', 'cancelled')) or
      (old.status = 'cooking' and new.status in ('ready', 'cancelled')) or
      (old.status = 'ready' and new.status in ('delivering', 'cancelled')) or
      (old.status = 'delivering' and new.status in ('completed', 'cancelled'))
    ) then
      raise exception 'Perubahan status pesanan dari % ke % tidak diizinkan.', old.status, new.status;
    end if;
    if new.status in ('delivering', 'completed') and new.driver_id is null then
      raise exception 'Pesanan harus memiliki driver terlebih dahulu.';
    end if;
    if new.status = 'completed' and new.payment_status <> 'paid' then
      raise exception 'Pembayaran harus dikonfirmasi sebelum pesanan selesai.';
    end if;
    if new.status in ('delivering','completed') and not public.is_admin_user() and not exists (
      select 1 from public.drivers where id = new.driver_id and user_id = auth.uid() and status = 'active'
    ) and auth.uid() is not null then raise exception 'Driver tidak aktif.'; end if;
  end if;
  if old.status in ('completed', 'cancelled') and new.driver_id is distinct from old.driver_id then
    raise exception 'Driver pesanan yang sudah ditutup tidak dapat diubah.';
  end if;
  return new;
end;
$$;
create trigger orders_transition_guard before update on public.orders
for each row execute function public.enforce_order_transition();

create or replace function public.update_merchant_order_status(
  p_order_id uuid, p_status text, p_cancel_reason text default null
)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is null and not is_blocked
  ) then raise exception 'Silakan masuk dengan akun yang aktif.'; end if;
  if p_status is null or p_status not in ('cooking', 'ready', 'cancelled') then
    raise exception 'Status pesanan tidak valid.';
  end if;
  select o.* into v_order from public.orders o
  join public.merchant_branches b on b.id = o.branch_id
  join public.merchants m on m.id = b.merchant_id
  where o.id = p_order_id and m.owner_id = auth.uid()
  for update of o;
  if v_order.id is null then raise exception 'Pesanan tidak ditemukan atau tidak dapat diakses.'; end if;
  if v_order.status = p_status then return v_order; end if;
  if not ((v_order.status = 'pending' and p_status in ('cooking', 'cancelled')) or
          (v_order.status = 'cooking' and p_status = 'ready')) then
    raise exception 'Pesanan tidak dapat diubah pada status saat ini.';
  end if;
  update public.orders set status = p_status,
    cancel_reason = case when p_status = 'cancelled'
      then coalesce(nullif(trim(p_cancel_reason), ''), 'Dibatalkan oleh warung') else cancel_reason end
  where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;
revoke all on function public.update_merchant_order_status(uuid, text, text) from public, anon;
grant execute on function public.update_merchant_order_status(uuid, text, text) to authenticated;

create or replace function public.start_driver_delivery(p_order_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is null and not is_blocked
  ) then raise exception 'Silakan masuk dengan akun yang aktif.'; end if;
  select o.* into v_order from public.orders o join public.drivers d on d.id = o.driver_id
  where o.id = p_order_id and d.user_id = auth.uid() and d.status = 'active'
  for update of o;
  if v_order.id is null then raise exception 'Pesanan tidak ditemukan atau tidak dapat diakses.'; end if;
  if v_order.status = 'delivering' then return v_order; end if;
  if v_order.status <> 'ready' then raise exception 'Tunggu warung menyiapkan pesanan terlebih dahulu.'; end if;
  update public.orders set status = 'delivering' where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;
revoke all on function public.start_driver_delivery(uuid) from public, anon;
grant execute on function public.start_driver_delivery(uuid) to authenticated;

-- Fail closed jika data lama memiliki penugasan ganda; jangan otomatis membatalkan transaksi.
create unique index orders_one_active_per_driver on public.orders(driver_id)
where driver_id is not null and status in ('pending', 'cooking', 'ready', 'delivering');

-- Otorisasi diperiksa saat JOIN dan pengiriman broadcast oleh Realtime.
create or replace function public.can_access_order_tracking(p_topic text, p_write boolean default false)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.orders o
    join public.drivers d on d.id = o.driver_id
    join public.profiles viewer on viewer.id = auth.uid()
    where 'order-tracking-' || o.id::text = p_topic
      and o.status in ('cooking', 'ready', 'delivering')
      and viewer.deleted_at is null and not viewer.is_blocked
      and not p_write
      and (o.customer_id = auth.uid() or public.is_admin_user())
  );
$$;
revoke all on function public.can_access_order_tracking(text, boolean) from public, anon;
grant execute on function public.can_access_order_tracking(text, boolean) to authenticated;
create policy "Order parties receive private tracking" on realtime.messages
for select to authenticated using (
  extension = 'broadcast' and public.can_access_order_tracking((select realtime.topic()), false)
);
-- Tidak ada INSERT policy untuk klien. Publikasi lokasi dilakukan oleh RPC agar
-- izin menulis tidak bergantung pada cache otorisasi WebSocket ketika driver diganti.
create or replace function public.update_driver_location(p_lat double precision,p_lng double precision)
returns void language plpgsql security definer set search_path = public as $$
declare v_driver_id uuid; v_order record;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then raise exception 'Akun tidak aktif.'; end if;
  if p_lat is null or p_lng is null or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'Koordinat GPS tidak valid.';
  end if;
  update public.drivers set current_lat = p_lat,current_lng = p_lng
  where user_id = auth.uid() and status = 'active' returning id into v_driver_id;
  if v_driver_id is null then raise exception 'Driver tidak aktif.'; end if;
  for v_order in select id from public.orders where driver_id = v_driver_id and status in ('cooking','ready','delivering')
  loop
    begin
      perform realtime.send(jsonb_build_object('lat',p_lat,'lng',p_lng,
        'ts',floor(extract(epoch from clock_timestamp()) * 1000)),
        'driver_location','order-tracking-' || v_order.id::text,true);
    exception when others then
      -- Posisi tersimpan tetap bisa diambil melalui RPC polling yang terotorisasi.
      raise warning 'Broadcast lokasi tertunda untuk order %: %',v_order.id,sqlerrm;
    end;
  end loop;
end;
$$;
revoke all on function public.update_driver_location(double precision,double precision) from public,anon;
grant execute on function public.update_driver_location(double precision,double precision) to authenticated;

commit;
