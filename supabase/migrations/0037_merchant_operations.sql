-- Akses merchant, antrean lengkap, agregasi laporan, dan kategori atomik.
begin;

create or replace function public.can_manage_merchant(p_merchant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user() or exists (
    select 1 from public.merchants m join public.profiles p on p.id = m.owner_id
    where m.id = p_merchant_id and m.owner_id = auth.uid() and m.is_active
      and not p.is_blocked and p.deleted_at is null
  );
$$;
create or replace function public.can_view_merchant_branch(p_branch_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user() or exists (
    select 1 from public.merchant_branches b join public.merchants m on m.id = b.merchant_id
    join public.profiles p on p.id = m.owner_id
    where b.id = p_branch_id and m.owner_id = auth.uid() and not p.is_blocked and p.deleted_at is null
  );
$$;
create or replace function public.can_manage_merchant_branch(p_branch_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user() or exists (
    select 1 from public.merchant_branches b
    where b.id = p_branch_id and b.is_active and public.can_manage_merchant(b.merchant_id)
  );
$$;
revoke all on function public.can_manage_merchant(uuid),public.can_view_merchant_branch(uuid),public.can_manage_merchant_branch(uuid) from public,anon;
grant execute on function public.can_manage_merchant(uuid),public.can_view_merchant_branch(uuid),public.can_manage_merchant_branch(uuid) to authenticated;

drop policy if exists "Owners or admin manage merchants" on public.merchants;
create policy "Admins manage merchants" on public.merchants for all to authenticated
using(public.is_admin_user()) with check(public.is_admin_user());
create policy "Owners update active merchant profile" on public.merchants for update to authenticated
using(public.can_manage_merchant(id)) with check(public.can_manage_merchant(id));
drop policy if exists "Owners or admin manage branches" on public.merchant_branches;
create policy "Admins manage branches" on public.merchant_branches for all to authenticated
using(public.is_admin_user()) with check(public.is_admin_user());
create policy "Owners update active branches" on public.merchant_branches for update to authenticated
using(public.can_manage_merchant_branch(id)) with check(public.can_manage_merchant_branch(id));
drop policy if exists "Owners or admin manage menus" on public.menus;
create policy "Owners manage active branch menus" on public.menus for all to authenticated
using(public.can_manage_merchant_branch(branch_id)) with check(public.can_manage_merchant_branch(branch_id));
drop policy if exists "Owners or admin manage merchant promos" on public.merchant_promos;
create policy "Owners manage active branch promos" on public.merchant_promos for all to authenticated
using(public.can_manage_merchant_branch(branch_id)) with check(public.can_manage_merchant_branch(branch_id));
drop policy if exists "Owners or admin manage merchant categories" on public.merchant_categories;
create policy "Owners manage active merchant categories" on public.merchant_categories for all to authenticated
using(public.can_manage_merchant(merchant_id)) with check(public.can_manage_merchant(merchant_id));

create or replace function public.guard_merchant_catalog()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and current_user in ('authenticated','anon') and not public.is_admin_user() then
    if new.id is distinct from old.id then raise exception 'Identitas data tidak dapat diubah.'; end if;
    if tg_table_name = 'merchants' then
      if new.owner_id is distinct from old.owner_id or new.is_active is distinct from old.is_active or new.slug is distinct from old.slug then raise exception 'Pemilik, slug, dan status aktif warung hanya dapat diubah admin.'; end if;
    elsif tg_table_name = 'merchant_branches' then
      if new.merchant_id is distinct from old.merchant_id or new.is_active is distinct from old.is_active then raise exception 'Warung induk dan status aktif cabang hanya dapat diubah admin.'; end if;
    elsif tg_table_name in ('menus','merchant_promos') then
      if new.branch_id is distinct from old.branch_id then raise exception 'Data tidak dapat dipindahkan ke cabang lain.'; end if;
    elsif tg_table_name = 'merchant_categories' then
      if new.merchant_id is distinct from old.merchant_id then raise exception 'Kategori tidak dapat dipindahkan ke warung lain.'; end if;
    end if;
  end if;
  if tg_table_name in ('merchants','menus','merchant_categories') then
    new.name := trim(new.name);
    if new.name = '' then raise exception 'Nama tidak boleh kosong.'; end if;
  elsif tg_table_name = 'merchant_branches' then
    new.branch_name := trim(new.branch_name);
    if new.branch_name = '' or nullif(trim(new.address_text),'') is null then raise exception 'Nama dan alamat cabang wajib diisi.'; end if;
    if new.lat is null or new.lng is null or new.lat < -90 or new.lat > 90 or new.lng < -180 or new.lng > 180 then raise exception 'Koordinat cabang tidak valid.'; end if;
    if new.open_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or new.close_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Jam operasional tidak valid.'; end if;
  end if;
  if tg_table_name = 'menus' then
    new.category := trim(new.category);
    if new.category = '' or new.price::text in ('NaN','Infinity','-Infinity') or new.price < 0 or new.price <> trunc(new.price) then
      raise exception 'Kategori dan harga menu harus valid dalam rupiah utuh.';
    end if;
  elsif tg_table_name = 'merchant_promos' then
    new.title := trim(new.title);
    if new.title = '' or new.discount_value::text in ('NaN','Infinity','-Infinity')
      or new.min_order_amount::text in ('NaN','Infinity','-Infinity') or new.discount_value < 0
      or new.min_order_amount < 0 or new.min_order_amount <> trunc(new.min_order_amount)
      or (new.discount_type = 'percent' and new.discount_value > 100)
      or (new.discount_type = 'fixed' and new.discount_value <> trunc(new.discount_value)) then
      raise exception 'Promo tidak valid. Diskon persen maksimal 100 dan nominal rupiah harus utuh.';
    end if;
  end if;
  return new;
end;
$$;
create trigger merchant_catalog_guard before insert or update on public.merchants for each row execute function public.guard_merchant_catalog();
create trigger branch_catalog_guard before insert or update on public.merchant_branches for each row execute function public.guard_merchant_catalog();
create trigger menu_catalog_guard before insert or update on public.menus for each row execute function public.guard_merchant_catalog();
create trigger promo_catalog_guard before insert or update on public.merchant_promos for each row execute function public.guard_merchant_catalog();
create trigger category_catalog_guard before insert or update on public.merchant_categories for each row execute function public.guard_merchant_catalog();

create or replace function public.require_active_food_merchant()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.service_type = 'food' and not exists (
    select 1 from public.merchant_branches b join public.merchants m on m.id = b.merchant_id
    join public.profiles p on p.id = m.owner_id
    where b.id = new.branch_id and b.is_active and m.is_active and not p.is_blocked and p.deleted_at is null
  ) then raise exception 'Warung atau cabang sedang dinonaktifkan.'; end if;
  return new;
end;
$$;
create trigger orders_active_merchant_guard before insert on public.orders for each row execute function public.require_active_food_merchant();

create or replace function public.sync_merchant_category_name()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name then
    update public.menus mn set category = new.name from public.merchant_branches b
    where b.id = mn.branch_id and b.merchant_id = old.merchant_id
      and lower(trim(mn.category)) = lower(trim(old.name));
  end if;
  return new;
end;
$$;
create trigger categories_sync_names after update of name on public.merchant_categories for each row execute function public.sync_merchant_category_name();
create or replace function public.rename_merchant_category(p_category_id uuid,p_name text)
returns public.merchant_categories language plpgsql security definer set search_path = public as $$
declare v_category public.merchant_categories;
begin
  if auth.uid() is null then raise exception 'Silakan masuk terlebih dahulu.'; end if;
  select * into v_category from public.merchant_categories where id = p_category_id for update;
  if v_category.id is null or not public.can_manage_merchant(v_category.merchant_id) then raise exception 'Kategori tidak dapat diakses.'; end if;
  if nullif(trim(p_name),'') is null then raise exception 'Nama kategori tidak boleh kosong.'; end if;
  update public.merchant_categories set name = trim(p_name) where id = p_category_id returning * into v_category;
  return v_category;
end;
$$;
revoke all on function public.rename_merchant_category(uuid,text) from public,anon;
grant execute on function public.rename_merchant_category(uuid,text) to authenticated;

create or replace function public.merchant_get_context()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and not is_blocked and deleted_at is null) then raise exception 'Akun tidak aktif. Silakan masuk kembali atau hubungi admin.'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('merchant_branches',
    (select coalesce(jsonb_agg(to_jsonb(b) order by b.id),'[]'::jsonb) from public.merchant_branches b where b.merchant_id = m.id)
  ) order by m.created_at,m.id),'[]'::jsonb) from public.merchants m where m.owner_id = auth.uid());
end;
$$;

create or replace function public.merchant_get_orders(p_branch_id uuid,p_history_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.can_view_merchant_branch(p_branch_id) then raise exception 'Cabang tidak dapat diakses.'; end if;
  return (
    with visible as (
      select * from public.orders where branch_id = p_branch_id and status in ('pending','cooking','ready')
      union all
      (select * from public.orders where branch_id = p_branch_id and status in ('delivering','completed','cancelled')
        order by created_at desc,id desc limit greatest(0,least(500,coalesce(p_history_limit,50))))
    )
    select coalesce(jsonb_agg(to_jsonb(o) || jsonb_build_object(
      'order_items',(select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]'::jsonb) from public.order_items i where i.order_id = o.id),
      'customer',(select jsonb_build_object('full_name',p.full_name,'phone',p.phone) from public.profiles p where p.id = o.customer_id),
      'driver',(select jsonb_build_object('id',d.id,'plate_number',d.plate_number,'vehicle_brand',d.vehicle_brand,
        'profiles',jsonb_build_object('full_name',p.full_name,'phone',p.phone)) from public.drivers d join public.profiles p on p.id = d.user_id where d.id = o.driver_id)
    ) order by o.created_at desc,o.id desc),'[]'::jsonb) from visible o
  );
end;
$$;

create or replace function public.merchant_get_dashboard_stats(p_branch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today timestamptz := date_trunc('day',now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta';
  v_today_sales numeric; v_yesterday_sales numeric; v_today_orders bigint; v_active bigint; v_completed bigint;
begin
  if auth.uid() is null or not public.can_view_merchant_branch(p_branch_id) then raise exception 'Cabang tidak dapat diakses.'; end if;
  select coalesce(sum(greatest(0,subtotal_amount-greatest(0,discount_amount))) filter(where status='completed' and payment_status='paid' and completed_at>=v_today and completed_at<v_today+interval '1 day'),0),
    coalesce(sum(greatest(0,subtotal_amount-greatest(0,discount_amount))) filter(where status='completed' and payment_status='paid' and completed_at>=v_today-interval '1 day' and completed_at<v_today),0),
    count(*) filter(where created_at>=v_today and created_at<v_today+interval '1 day'),
    count(*) filter(where status in ('pending','cooking','ready')),
    count(*) filter(where status='completed' and payment_status='paid' and completed_at>=v_today and completed_at<v_today+interval '1 day')
  into v_today_sales,v_yesterday_sales,v_today_orders,v_active,v_completed
  from public.orders where branch_id=p_branch_id;
  return jsonb_build_object('todaySales',v_today_sales,'yesterdaySales',v_yesterday_sales,
    'growthPercent',case when v_yesterday_sales>0 then round((v_today_sales-v_yesterday_sales)*100/v_yesterday_sales) else null end,
    'todayOrderCount',v_today_orders,'activeOrderCount',v_active,'completedTodayCount',v_completed);
end;
$$;

create or replace function public.merchant_get_report(p_branch_id uuid,p_period text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_days integer; v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_start timestamptz; v_previous timestamptz; v_end timestamptz; v_current numeric; v_prev numeric; v_count bigint; v_top jsonb;
begin
  if auth.uid() is null or not public.can_view_merchant_branch(p_branch_id) then raise exception 'Cabang tidak dapat diakses.'; end if;
  v_days := case p_period when 'hari' then 1 when 'minggu' then 7 when 'bulan' then 30 else null end;
  if v_days is null then raise exception 'Periode laporan tidak valid.'; end if;
  v_start := (v_today-v_days+1)::timestamp at time zone 'Asia/Jakarta';
  v_previous := (v_today-2*v_days+1)::timestamp at time zone 'Asia/Jakarta';
  v_end := (v_today+1)::timestamp at time zone 'Asia/Jakarta';
  select coalesce(sum(greatest(0,subtotal_amount-greatest(0,discount_amount))) filter(where completed_at>=v_start),0),
    coalesce(sum(greatest(0,subtotal_amount-greatest(0,discount_amount))) filter(where completed_at<v_start),0),
    count(*) filter(where completed_at>=v_start)
  into v_current,v_prev,v_count from public.orders where branch_id=p_branch_id and status='completed' and payment_status='paid'
    and completed_at>=v_previous and completed_at<v_end;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.sold desc,t.name),'[]'::jsonb) into v_top from (
    select i.menu_name_snapshot as name,sum(i.quantity) as sold,sum(i.quantity*i.unit_price_snapshot) as revenue
    from public.order_items i join public.orders o on o.id=i.order_id where o.branch_id=p_branch_id
      and o.status='completed' and o.payment_status='paid' and o.completed_at>=v_start and o.completed_at<v_end
    group by i.menu_name_snapshot order by sold desc,name limit 5
  ) t;
  return jsonb_build_object('totalRevenue',v_current,'prevRevenue',v_prev,
    'growthPercent',case when v_prev>0 then round((v_current-v_prev)*100/v_prev) else null end,
    'completedCount',v_count,'topMenus',v_top);
end;
$$;

create or replace function public.merchant_get_menu_sold_counts(p_branch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.can_view_merchant_branch(p_branch_id) then raise exception 'Cabang tidak dapat diakses.'; end if;
  return (select coalesce(jsonb_object_agg(t.menu_id,t.sold),'{}'::jsonb) from (
    select i.menu_id,sum(i.quantity) as sold from public.order_items i join public.orders o on o.id=i.order_id
    where o.branch_id=p_branch_id and o.status='completed' and o.payment_status='paid' and i.menu_id is not null group by i.menu_id
  ) t);
end;
$$;
revoke all on function public.merchant_get_context(),public.merchant_get_orders(uuid,integer),public.merchant_get_dashboard_stats(uuid),public.merchant_get_report(uuid,text),public.merchant_get_menu_sold_counts(uuid) from public,anon;
grant execute on function public.merchant_get_context(),public.merchant_get_orders(uuid,integer),public.merchant_get_dashboard_stats(uuid),public.merchant_get_report(uuid,text),public.merchant_get_menu_sold_counts(uuid) to authenticated;
create index if not exists orders_branch_completed_idx on public.orders(branch_id,completed_at) where status='completed' and payment_status='paid';
create index if not exists orders_branch_queue_idx on public.orders(branch_id,created_at) where status in ('pending','cooking','ready');

create or replace function public.can_manage_menu_image(p_object_name text)
returns boolean language plpgsql stable security definer set search_path = public,storage as $$
declare v_parts text[]; v_id uuid;
begin
  if auth.uid() is null then return false; end if;
  if public.is_admin_user() then return true; end if;
  v_parts := storage.foldername(p_object_name);
  begin v_id := v_parts[2]::uuid; exception when invalid_text_representation then return false; end;
  if v_parts[1] = 'merchants' then return public.can_manage_merchant(v_id);
  elsif v_parts[1] = 'branches' then return public.can_manage_merchant_branch(v_id); end if;
  return false;
end;
$$;

-- Metadata dan katalog hanya mengirim sinyal invalidasi, bukan data pelanggan.
create policy "Merchant receives own metadata signals" on realtime.messages for select to authenticated
using(extension='broadcast' and (select auth.uid()) is not null and (select realtime.topic())='merchant-state-' || (select auth.uid())::text);
create policy "Owner receives branch signals" on realtime.messages for select to authenticated
using(extension='broadcast' and exists (select 1 from public.merchant_branches b
  where (select realtime.topic())='merchant-branch-' || b.id::text and public.can_view_merchant_branch(b.id)));
create or replace function public.notify_merchant_revalidation()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_row jsonb; v_owner uuid; v_merchant uuid; v_branch uuid; v_record record;
begin
  if tg_op='DELETE' then v_row:=to_jsonb(old); else v_row:=to_jsonb(new); end if;
  if tg_table_name='merchants' then v_merchant:=(v_row->>'id')::uuid; v_owner:=(v_row->>'owner_id')::uuid;
  elsif tg_table_name='merchant_branches' then v_branch:=(v_row->>'id')::uuid; v_merchant:=(v_row->>'merchant_id')::uuid;
  elsif tg_table_name='merchant_categories' then v_merchant:=(v_row->>'merchant_id')::uuid;
  elsif tg_table_name='profiles' then
    if new.is_blocked is not distinct from old.is_blocked and new.deleted_at is not distinct from old.deleted_at then return new; end if;
    v_owner:=new.id;
  else v_branch:=(v_row->>'branch_id')::uuid;
  end if;
  if v_merchant is null and v_branch is not null then select merchant_id into v_merchant from public.merchant_branches where id=v_branch; end if;
  if v_owner is null and v_merchant is not null then select owner_id into v_owner from public.merchants where id=v_merchant; end if;
  if v_owner is not null and tg_table_name in ('merchants','merchant_branches','profiles') then
    perform realtime.send(jsonb_build_object('source',tg_table_name),'merchant_changed','merchant-state-' || v_owner::text,true);
  end if;
  if v_branch is not null then
    perform realtime.send(jsonb_build_object('source',tg_table_name),'catalog_changed','merchant-branch-' || v_branch::text,true);
  elsif v_merchant is not null then
    for v_record in select id from public.merchant_branches where merchant_id=v_merchant loop
      perform realtime.send(jsonb_build_object('source',tg_table_name),'catalog_changed','merchant-branch-' || v_record.id::text,true);
    end loop;
  end if;
  if tg_op='DELETE' then return old; end if; return new;
exception when others then
  raise warning 'Sinyal merchant tertunda pada %: %',tg_table_name,sqlerrm;
  if tg_op='DELETE' then return old; end if; return new;
end;
$$;
create trigger merchants_revalidation after insert or update or delete on public.merchants for each row execute function public.notify_merchant_revalidation();
create trigger branches_revalidation after insert or update or delete on public.merchant_branches for each row execute function public.notify_merchant_revalidation();
create trigger menus_revalidation after insert or update or delete on public.menus for each row execute function public.notify_merchant_revalidation();
create trigger promos_revalidation after insert or update or delete on public.merchant_promos for each row execute function public.notify_merchant_revalidation();
create trigger categories_revalidation after insert or update or delete on public.merchant_categories for each row execute function public.notify_merchant_revalidation();
create trigger merchant_profile_revalidation after update of is_blocked,deleted_at on public.profiles for each row execute function public.notify_merchant_revalidation();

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
  if not public.can_manage_merchant_branch(v_order.branch_id) then raise exception 'Warung atau cabang sedang dinonaktifkan.'; end if;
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


commit;
