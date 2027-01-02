-- Perbaikan operasional driver: pendaftaran atomik, jalur dompet tunggal,
-- serta sinyal revalidasi privat tanpa menyiarkan saldo/dokumen lewat tabel publik.
begin;

create or replace function public.guard_driver_application_changes()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') and not public.is_admin_user() then
    if row(new.status,new.address_domicile,new.vehicle_type,new.vehicle_brand,new.vehicle_year,
           new.plate_number,new.ktp_url,new.sim_url,new.stnk_url,new.selfie_ktp_url,new.rejection_reason)
       is distinct from
       row(old.status,old.address_domicile,old.vehicle_type,old.vehicle_brand,old.vehicle_year,
           old.plate_number,old.ktp_url,old.sim_url,old.stnk_url,old.selfie_ktp_url,old.rejection_reason) then
      raise exception 'Perubahan pendaftaran driver harus melalui formulir resmi.';
    end if;
  end if;
  return new;
end;
$$;
create trigger driver_application_guard before update on public.drivers
for each row execute function public.guard_driver_application_changes();

create or replace function public.submit_driver_application(
  p_full_name text,p_phone text,p_address_domicile text,p_vehicle_type text,
  p_vehicle_brand text,p_vehicle_year integer,p_plate_number text,
  p_ktp_url text,p_sim_url text,p_stnk_url text,p_selfie_ktp_url text
)
returns public.drivers language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_driver public.drivers; v_doc text;
begin
  if v_uid is null or not exists (select 1 from public.profiles
    where id = v_uid and deleted_at is null and not is_blocked) then raise exception 'Silakan masuk dengan akun yang aktif.'; end if;
  -- Serialisasi dua pengiriman pertama dari akun yang sama sebelum baris driver ada.
  perform pg_advisory_xact_lock(hashtextextended('driver-application:' || v_uid::text,0));
  select * into v_driver from public.drivers where user_id = v_uid for update;
  if v_driver.id is not null and v_driver.status not in ('pending','rejected') then
    raise exception 'Driver aktif atau ditangguhkan tidak dapat mendaftar ulang. Hubungi admin.';
  end if;
  if exists (select 1 from public.orders where driver_id = v_driver.id
    and status in ('pending','cooking','ready','delivering')) then
    raise exception 'Selesaikan pesanan aktif sebelum mengubah pendaftaran.';
  end if;
  if nullif(trim(p_full_name),'') is null or nullif(trim(p_address_domicile),'') is null
    or length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g')) not between 8 and 20
    or p_vehicle_type is null or p_vehicle_type not in ('motor','mobil')
    or nullif(trim(p_vehicle_brand),'') is null or nullif(trim(p_plate_number),'') is null
    or (p_vehicle_year is not null and (p_vehicle_year < 1900 or p_vehicle_year > extract(year from now())::int + 1)) then
    raise exception 'Data diri atau kendaraan belum valid.';
  end if;
  p_ktp_url := coalesce(nullif(trim(p_ktp_url),''),v_driver.ktp_url);
  p_sim_url := coalesce(nullif(trim(p_sim_url),''),v_driver.sim_url);
  p_stnk_url := coalesce(nullif(trim(p_stnk_url),''),v_driver.stnk_url);
  p_selfie_ktp_url := coalesce(nullif(trim(p_selfie_ktp_url),''),v_driver.selfie_ktp_url);
  foreach v_doc in array array[p_ktp_url,p_sim_url,p_stnk_url,p_selfie_ktp_url] loop
    if v_doc is null or split_part(v_doc,'/',1) <> v_uid::text or nullif(split_part(v_doc,'/',2),'') is null then
      raise exception 'Keempat dokumen harus diunggah ke akun Anda sendiri.';
    end if;
  end loop;
  update public.profiles set full_name = trim(p_full_name),phone = trim(p_phone) where id = v_uid;
  if v_driver.id is null then
    insert into public.drivers(user_id,status,address_domicile,vehicle_type,vehicle_brand,vehicle_year,
      plate_number,ktp_url,sim_url,stnk_url,selfie_ktp_url,is_online)
    values(v_uid,'pending',trim(p_address_domicile),p_vehicle_type,trim(p_vehicle_brand),p_vehicle_year,
      upper(trim(p_plate_number)),p_ktp_url,p_sim_url,p_stnk_url,p_selfie_ktp_url,false)
    returning * into v_driver;
  else
    update public.drivers set status = 'pending',rejection_reason = null,is_online = false,
      address_domicile = trim(p_address_domicile),vehicle_type = p_vehicle_type,
      vehicle_brand = trim(p_vehicle_brand),vehicle_year = p_vehicle_year,plate_number = upper(trim(p_plate_number)),
      ktp_url = p_ktp_url,sim_url = p_sim_url,stnk_url = p_stnk_url,selfie_ktp_url = p_selfie_ktp_url
    where id = v_driver.id returning * into v_driver;
  end if;
  return v_driver;
end;
$$;
revoke all on function public.submit_driver_application(text,text,text,text,text,integer,text,text,text,text,text) from public,anon;
grant execute on function public.submit_driver_application(text,text,text,text,text,integer,text,text,text,text,text) to authenticated;

-- Tutup fungsi lama, termasuk jika masih dipanggil kode/perangkat lama.
create or replace function public.driver_wallet_transaction(p_type text,p_amount numeric,p_description text default null)
returns numeric language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Penarikan langsung sudah dinonaktifkan. Gunakan pengajuan penarikan untuk persetujuan admin.';
end;
$$;
revoke all on function public.driver_wallet_transaction(text,numeric,text) from public,anon,authenticated,service_role;

-- Harga/fee metode manual dihitung di database; jangan percaya payload nominal fee dari browser.
drop policy if exists "Drivers create manual topup requests" on public.driver_topup_requests;
revoke insert on public.driver_topup_requests from public,anon,authenticated;
grant insert on public.driver_topup_requests to service_role;
create or replace function public.request_driver_manual_topup(
  p_amount numeric,p_payment_method_id uuid,p_note text default null
)
returns public.driver_topup_requests language plpgsql security definer set search_path = public as $$
declare v_driver public.drivers; v_method public.payment_methods; v_fee numeric; v_req public.driver_topup_requests;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles
    where id = auth.uid() and deleted_at is null and not is_blocked) then raise exception 'Silakan masuk dengan akun yang aktif.'; end if;
  if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount <= 0 or p_amount <> trunc(p_amount) then
    raise exception 'Nominal top-up harus berupa rupiah utuh dan lebih dari nol.';
  end if;
  select * into v_driver from public.drivers where user_id = auth.uid() for update;
  if v_driver.id is null then raise exception 'Data driver tidak ditemukan.'; end if;
  select * into v_method from public.payment_methods where id = p_payment_method_id
    and provider = 'manual' and is_active for share;
  if v_method.id is null then raise exception 'Pilih metode pembayaran manual yang aktif.'; end if;
  if p_amount < v_method.min_amount or (v_method.max_amount is not null and p_amount > v_method.max_amount) then
    raise exception 'Nominal top-up di luar batas metode pembayaran.';
  end if;
  v_fee := round(case when v_method.fee_type = 'percent' then p_amount * v_method.fee_value / 100 else v_method.fee_value end);
  insert into public.driver_topup_requests(driver_id,amount,payment_method_id,fee_amount,total_payable,note,status)
  values(v_driver.id,p_amount,v_method.id,v_fee,p_amount + v_fee,nullif(trim(p_note),''),'pending')
  returning * into v_req;
  return v_req;
end;
$$;
revoke all on function public.request_driver_manual_topup(numeric,uuid,text) from public,anon;
grant execute on function public.request_driver_manual_topup(numeric,uuid,text) to authenticated;

-- Sinyal privat hanya berisi sumber perubahan, bukan informasi rekening/dokumen/saldo.
create policy "Drivers receive own state and wallet signals" on realtime.messages
for select to authenticated using (
  extension = 'broadcast' and (select auth.uid()) is not null
  and (select realtime.topic()) in (
    'driver-state-' || (select auth.uid())::text,
    'driver-wallet-' || (select auth.uid())::text
  )
);
create or replace function public.notify_driver_revalidation()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid; v_wallet boolean := false;
begin
  if tg_table_name = 'drivers' then
    if tg_op = 'UPDATE' and (to_jsonb(new) - array['current_lat','current_lng'])
      is not distinct from (to_jsonb(old) - array['current_lat','current_lng']) then return new; end if;
    v_uid := new.user_id;
    v_wallet := tg_op = 'UPDATE' and new.wallet_balance is distinct from old.wallet_balance;
    perform realtime.send(jsonb_build_object('source','drivers'),'driver_changed','driver-state-' || v_uid::text,true);
  else
    if tg_op = 'DELETE' then
      select user_id into v_uid from public.drivers where id = old.driver_id;
    else
      select user_id into v_uid from public.drivers where id = new.driver_id;
    end if;
    v_wallet := true;
  end if;
  if v_wallet and v_uid is not null then
    perform realtime.send(jsonb_build_object('source',tg_table_name),'wallet_changed','driver-wallet-' || v_uid::text,true);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
exception when others then
  -- Realtime yang gagal tidak boleh menggagalkan pendaftaran atau transaksi saldo.
  raise warning 'Sinyal driver tertunda pada %: %',tg_table_name,sqlerrm;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger drivers_revalidation after insert or update on public.drivers
for each row execute function public.notify_driver_revalidation();
create trigger driver_topups_revalidation after insert or update or delete on public.driver_topup_requests
for each row execute function public.notify_driver_revalidation();
create trigger driver_withdraws_revalidation after insert or update or delete on public.driver_withdraw_requests
for each row execute function public.notify_driver_revalidation();
create trigger driver_wallet_logs_revalidation after insert or update or delete on public.driver_wallet_logs
for each row execute function public.notify_driver_revalidation();

commit;
