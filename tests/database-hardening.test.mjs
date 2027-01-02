import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';

const db = new PGlite();
let isolatedTransaction = false;
const rawQuery = db.query.bind(db);
// An expected SQL error aborts the current PostgreSQL transaction.
// Savepoints let each negative security assertion roll back only its own statement.
db.query = async (...args) => {
  if (!isolatedTransaction) return rawQuery(...args);
  await db.exec('savepoint security_assertion');
  try {
    const result = await rawQuery(...args);
    await db.exec('release savepoint security_assertion');
    return result;
  } catch (err) {
    await db.exec('rollback to savepoint security_assertion; release savepoint security_assertion');
    throw err;
  }
};
const ids = Object.fromEntries(['customer','other','owner','admin','driverUser','driverUser2','driver','driver2','merchant','branch','menu','order','order2']
  .map((name,i) => [name, `00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`]));
const value = async (sql, args = []) => Object.values((await db.query(sql,args)).rows[0])[0];
async function as(role, uid, fn) {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid ?? '']);
  try { return await fn(); } finally {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
  }
}

before(async () => {
  // PostgreSQL engine is real; only Supabase platform services/HTTP/cron are stubbed.
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage; create schema extensions; create schema realtime; create schema net; create schema cron;
    create table auth.users(id uuid primary key,email text,phone text,raw_user_meta_data jsonb default '{}',last_sign_in_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.role() returns text language sql stable as $$select current_user::text$$;
    create table storage.buckets(id text primary key,name text,public boolean);
    create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,owner uuid);
    create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
    create table realtime.messages(id bigint,topic text,extension text,payload jsonb);
    alter table realtime.messages enable row level security;
    create function realtime.topic() returns text language sql stable as $$select current_setting('realtime.topic',true)$$;
    create function realtime.send(payload jsonb,event text,topic text,private boolean default true)
    returns void language sql as $$insert into realtime.messages(id,topic,extension,payload) values(1,$3,'broadcast',$1)$$;
    create function net.http_post(url text,headers jsonb default '{}',body jsonb default '{}') returns bigint language sql as $$select 1::bigint$$;
    create table cron.job(jobname text,schedule text,command text);
    create function cron.schedule(text,text,text) returns bigint language plpgsql as $$begin insert into cron.job values ($1,$2,$3);return 1;end$$;
    create publication supabase_realtime;
    grant usage on schema public,auth,realtime to anon,authenticated,service_role;
    grant select,insert on realtime.messages to authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
  `);
  for (const name of (await readdir(new URL('../supabase/migrations/',import.meta.url))).filter(n => n.endsWith('.sql')).sort()) {
    const sql = (await readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8'))
      .replace(/^create extension[^;]*;/gim,'');
    try { await db.exec(sql); } catch (err) { throw new Error(`Migration ${name}: ${err.message}`,{cause:err}); }
  }
  for (const user of ['customer','other','owner','admin','driverUser','driverUser2']) {
    await db.query('insert into auth.users(id,email) values ($1,$2)',[ids[user],`${user}@example.test`]);
  }
  await db.query('update public.profiles set is_admin = true where id = $1',[ids.admin]);
  await db.query("insert into merchants(id,owner_id,name,slug) values ($1,$2,'Warung','warung')",[ids.merchant,ids.owner]);
  await db.query("insert into merchant_branches(id,merchant_id,branch_name,phone_wa,address_text,lat,lng) values ($1,$2,'Pusat','081234567890','Jalan Warung',-6.2,106.8)",[ids.branch,ids.merchant]);
  await db.query("insert into drivers(id,user_id,status,vehicle_brand,plate_number,is_online,wallet_balance,current_lat,current_lng,location_updated_at,location_accuracy_m) values ($1,$2,'active','Honda','A1',true,100000,-6.2,106.8,now(),10),($3,$4,'active','Honda','A2',true,100000,-6.2,106.8,now(),10)",[ids.driver,ids.driverUser,ids.driver2,ids.driverUser2]);
  await db.query("insert into menus(id,branch_id,category,name,price) values ($1,$2,'Nasi','Nasi Goreng',10000)",[ids.menu,ids.branch]);
});
after(async () => { await db.close(); });

async function merchantFixture(owner = ids.owner, merchantId = crypto.randomUUID()) {
  const branch = crypto.randomUUID();
  await db.query("insert into merchants(id,owner_id,name,slug) values ($1::uuid,$2::uuid,'Warung uji',$1::uuid::text) on conflict do nothing",[merchantId,owner]);
  await db.query("insert into merchant_branches(id,merchant_id,branch_name,phone_wa,address_text,lat,lng) values ($1,$2,'Cabang uji','081234567890','Jalan Uji',-6.2,106.8)",[branch,merchantId]);
  const menu = crypto.randomUUID();
  await db.query("insert into menus(id,branch_id,category,name,price) values ($1,$2,'Nasi','Nasi uji',10000)",[menu,branch]);
  return { merchant:merchantId,branch,menu };
}

async function isolated(fn) {
  await db.exec('begin');
  isolatedTransaction = true;
  try { await fn(); } finally { isolatedTransaction = false; await db.exec('rollback'); }
}

test('location: checkout and saved-address RPC reject invalid, nonfinite, or incomplete coordinates',async()=>isolated(async()=>{
  await as('authenticated',ids.customer,async()=>{
    for(const [lat,lng] of [[353.8,106.8],[-91,0],[0,181],['NaN',0],['Infinity',0],[null,0]]) {
      await assert.rejects(db.query("select create_customer_order($1,'Rumah',$2,$3,p_items:=$4::jsonb)",[ids.branch,lat,lng,JSON.stringify([{menu_id:ids.menu,quantity:1}])]),/Koordinat|Lokasi/);
      await assert.rejects(db.query("select save_my_address(null,'Rumah','Alamat',null,$1,$2,true)",[lat,lng]),/wajib valid/);
    }
    await assert.rejects(db.query("insert into saved_addresses(user_id,label,address_text,lat,lng) values ($1,'Rumah','Alamat',0,0)",[ids.customer]),/permission denied/);
    const address=await value("select to_jsonb(save_my_address(null,'Rumah','Titik nol',null,0,0,true))");
    assert.equal(Number(address.lat),0);assert.equal(Number(address.lng),0);
  });
}));

async function paidDelivery() {
  const order=await newOrder(ids.driver);
  await as('authenticated',ids.owner,async()=>{
    await db.query("select update_merchant_order_status($1,'cooking')",[order]);
    await db.query("select update_merchant_order_status($1,'ready')",[order]);
  });
  await as('authenticated',ids.driverUser,async()=>{
    await db.query('select start_driver_delivery($1)',[order]);await db.query('select mark_order_paid($1)',[order]);
  });return order;
}
test('location: completion rejects invalid parameters and uses the recorded, recent sample rather than arbitrary arrival coordinates',async()=>isolated(async()=>{
  const order=await paidDelivery();
  await as('authenticated',ids.driverUser,async()=>{
    await assert.rejects(db.query('select complete_driver_delivery($1,353.799,106.801)',[order]),/Koordinat GPS tidak valid/);
    await assert.rejects(db.query('select complete_driver_delivery($1,-6.201,106.801)',[order]),/masih berjarak/);
    await db.query('select update_driver_location(-6.201,106.801,10,now())');
    assert.equal((await value('select to_jsonb(complete_driver_delivery($1))',[order])).status,'completed');
  });
}));
test('location: completion fails when the recorded GPS is stale or insufficiently accurate',async()=>isolated(async()=>{
  const order=await paidDelivery();
  await db.query("update drivers set current_lat=-6.201,current_lng=106.801,location_updated_at=now()-interval '1 minute' where id=$1",[ids.driver]);
  await as('authenticated',ids.driverUser,()=>assert.rejects(db.query('select complete_driver_delivery($1)',[order]),/GPS baru/));
  await db.query('update drivers set location_updated_at=now(),location_accuracy_m=80 where id=$1',[ids.driver]);
  await as('authenticated',ids.driverUser,()=>assert.rejects(db.query('select complete_driver_delivery($1)',[order]),/GPS baru/));
}));
test('location: old/future/inaccurate samples are rejected and older valid arrivals never overwrite newer GPS',async()=>isolated(async()=>{
  await as('authenticated',ids.driverUser,async()=>{
    for(const [accuracy,at] of [[101,'now()'],[-1,'now()'],[10,"now()-interval '3 minutes'"],[10,"now()+interval '1 minute'"]])
      await assert.rejects(db.query(`select update_driver_location(-6.2,106.8,$1,${at})`,[accuracy]),/GPS belum akurat/);
    await db.query('select update_driver_location(-6.201,106.801,10,now())');
    await db.query("select update_driver_location(-6.3,106.9,10,now()-interval '1 second')");
    await assert.rejects(db.query('update drivers set current_lat=1 where id=$1',[ids.driver]),/GPS aplikasi/);
  });
  assert.equal(Number(await value('select current_lat from drivers where id=$1',[ids.driver])),-6.201);
}));
test('location: GPS reader returns freshness metadata and clears expired positions; dispatch and Online exclude stale GPS',async()=>isolated(async()=>{
  const order=await newOrder(ids.driver);
  await as('authenticated',ids.owner,()=>db.query("select update_merchant_order_status($1,'cooking')",[order]));
  await as('authenticated',ids.customer,async()=>{
    const loc=await value('select get_order_driver_location($1)',[order]);assert.equal(loc.accuracy,10);assert.ok(loc.ts>0);
  });
  await db.query("update drivers set location_updated_at=now()-interval '3 minutes' where id in ($1,$2)",[ids.driver,ids.driver2]);
  await as('authenticated',ids.customer,async()=>{
    assert.equal(await value('select get_order_driver_location($1)',[order]),null);
    assert.equal(await value('select get_available_driver_count()'),0);
  });
  await db.query('update drivers set is_online=false where id=$1',[ids.driver]);
  await as('authenticated',ids.driverUser,()=>assert.rejects(db.query('update drivers set is_online=true where id=$1',[ids.driver]),/sebelum Online/));
  await db.query('update platform_settings set require_online_driver=false where id=1');
  const waiting=await newOrder();
  await as('authenticated',ids.owner,()=>db.query("select update_merchant_order_status($1,'cooking')",[waiting]));
  assert.equal(await value("select count(*)::int from order_offers where order_id=$1 and status='offered'",[waiting]),0);
}));
test('location: default address changes are owner-bound and atomic, and deletion promotes one replacement',async()=>isolated(async()=>{
  const save=(name,def)=>value("select to_jsonb(save_my_address(null,$1,'Alamat',null,-6.2,106.8,$2))",[name,def]);
  let first,second;
  await as('authenticated',ids.customer,async()=>{
    first=await save('Rumah',true);second=await save('Kantor',true);
    assert.equal(await value('select count(*)::int from saved_addresses where is_default'),1);
    await assert.rejects(db.query('select set_my_default_address($1)',[crypto.randomUUID()]),/tidak dapat diakses/);
    assert.equal(await value('select is_default from saved_addresses where id=$1',[second.id]),true);
    await assert.rejects(db.query("select save_my_address($1,'Rusak','Alamat',null,1000,0,true)",[first.id]),/wajib valid/);
    assert.equal(await value('select is_default from saved_addresses where id=$1',[second.id]),true);
  });
  await as('authenticated',ids.other,async()=>{
    await assert.rejects(db.query('select set_my_default_address($1)',[first.id]),/tidak dapat diakses/);
    await assert.rejects(db.query('select delete_my_address($1)',[first.id]),/tidak ditemukan/);
  });
  await as('authenticated',ids.customer,async()=>{
    await db.query('select delete_my_address($1)',[second.id]);
    assert.equal(await value('select is_default from saved_addresses where id=$1',[first.id]),true);
  });
}));
test('location: geocode quotas are bounded per account and globally and cannot be bypassed through table writes',async()=>isolated(async()=>{
  await as('anon',null,()=>assert.rejects(db.query("select reserve_geocode_request('search')"),/permission denied/));
  await as('authenticated',ids.customer,async()=>{
    for(let i=0;i<20;i++)assert.equal(await value("select reserve_geocode_request('search')"),true);
    assert.equal(await value("select reserve_geocode_request('search')"),false);
    for(let i=0;i<10;i++)assert.equal(await value("select reserve_geocode_request('google')"),true);
    assert.equal(await value("select reserve_geocode_request('google')"),false);
    await assert.rejects(db.query('delete from geocode_usage'),/permission denied/);
  });
  await db.query("update geocode_usage set hits=100 where scope='google' and subject='global'");
  await as('authenticated',ids.other,async()=>assert.equal(await value("select reserve_geocode_request('google')"),false));
}));
test('location: native tokens grant GPS only, expire/revoke, and are rejected for offline or blocked drivers',async()=>isolated(async()=>{
  const grant=await as('authenticated',ids.driverUser,()=>value('select start_native_location_session()'));
  assert.equal(grant.token.length,72);
  await as('authenticated',ids.driverUser,()=>assert.rejects(db.query("select publish_native_driver_location($1,-6.2,106.8,10,now())",[grant.token]),/permission denied/));
  await as('service_role',null,()=>db.query("select publish_native_driver_location($1,-6.201,106.801,10,now())",[grant.token]));
  assert.equal(Number(await value('select current_lat from drivers where id=$1',[ids.driver])),-6.201);
  await as('authenticated',ids.other,()=>db.query('select end_native_location_session($1)',[grant.token]));
  assert.equal(await value('select count(*)::int from driver_location_sessions'),1);
  await db.query('update drivers set is_online=false where id=$1',[ids.driver]);
  await as('service_role',null,()=>assert.rejects(db.query("select publish_native_driver_location($1,-6.201,106.801,10,now())",[grant.token]),/sudah berakhir/));
  await db.query('update drivers set is_online=true where id=$1',[ids.driver]);
  await db.query("update driver_location_sessions set expires_at=now()-interval '1 second' where driver_id=$1",[ids.driver]);
  await as('service_role',null,()=>assert.rejects(db.query("select publish_native_driver_location($1,-6.201,106.801,10,now())",[grant.token]),/sudah berakhir/));
  await as('authenticated',ids.driverUser,()=>db.query('select end_native_location_session($1)',[grant.token]));
  assert.equal(await value('select count(*)::int from driver_location_sessions'),0);
  await as('service_role',null,()=>assert.rejects(db.query("select publish_native_driver_location($1,-6.201,106.801,10,now())",[grant.token]),/sudah berakhir/));
  const renewed=await as('authenticated',ids.driverUser,()=>value('select start_native_location_session()'));
  await db.query('update profiles set is_blocked=true where id=$1',[ids.driverUser]);
  await as('service_role',null,()=>assert.rejects(db.query("select publish_native_driver_location($1,-6.201,106.801,10,now())",[renewed.token]),/sudah berakhir/));
}));

test('merchant writes cannot self-provision, transfer ownership, move menus, or override admin suspension',async () => isolated(async () => {
  const own = await merchantFixture();
  const foreign = await merchantFixture(ids.other);
  await as('authenticated',ids.customer,async () => {
    await assert.rejects(db.query("insert into merchants(owner_id,name,slug) values ($1,'Liar','liar')",[ids.customer]),/row-level security/);
    await assert.rejects(db.query("insert into merchant_branches(merchant_id,branch_name,phone_wa,address_text,lat,lng) values ($1,'Liar','08123456789','Alamat',0,0)",[own.merchant]),/row-level security/);
  });
  await as('authenticated',ids.owner,async () => {
    await assert.rejects(db.query('update merchants set owner_id=$1 where id=$2',[ids.other,own.merchant]),/hanya dapat diubah admin/);
    await assert.rejects(db.query('update merchants set is_active=false where id=$1',[own.merchant]),/hanya dapat diubah admin/);
    await assert.rejects(db.query('update merchant_branches set is_active=false where id=$1',[own.branch]),/hanya dapat diubah admin/);
    await assert.rejects(db.query('update menus set branch_id=$1 where id=$2',[foreign.branch,own.menu]),/dipindahkan/);
    assert.equal((await db.query('update menus set price=1 where id=$1 returning id',[foreign.menu])).rows.length,0);
    assert.equal((await db.query("update menus set name='Nasi baru' where id=$1 returning id",[own.menu])).rows.length,1);
  });
  await as('authenticated',ids.admin,() => db.query('update merchants set is_active=false where id=$1',[own.merchant]));
  await as('authenticated',ids.owner,async () => {
    assert.equal((await db.query('update merchants set is_active=true where id=$1 returning id',[own.merchant])).rows.length,0);
    assert.equal((await db.query('update menus set price=1 where id=$1 returning id',[own.menu])).rows.length,0);
    assert.equal(await value('select can_manage_menu_image($1)',[`branches/${own.branch}/photo.jpg`]),false);
  });
}));

test('blocked owners lose catalog, order RPC, context, and image upload access',async () => isolated(async () => {
  const order = await newOrder();
  await db.query('update profiles set is_blocked=true where id=$1',[ids.owner]);
  await as('authenticated',ids.owner,async () => {
    assert.equal((await db.query('update menus set price=1 where id=$1 returning id',[ids.menu])).rows.length,0);
    assert.equal(await value('select can_manage_menu_image($1)',[`merchants/${ids.merchant}/logo.png`]),false);
    await assert.rejects(db.query('select merchant_get_context()'),/Akun tidak aktif/);
    await assert.rejects(db.query('select merchant_get_orders($1)',[ids.branch]),/tidak dapat diakses/);
    await assert.rejects(db.query("select update_merchant_order_status($1,'cooking')",[order]),/akun yang aktif/);
  });
}));

test('inactive parent merchant rejects checkout and merchant acceptance even when its branch is open',async () => isolated(async () => {
  const order = await newOrder();
  await db.query('update merchants set is_active=false where id=$1',[ids.merchant]);
  await as('authenticated',ids.customer,() => assert.rejects(db.query(
    "select create_customer_order($1,'Rumah',-6.201,106.801,p_items:=$2::jsonb)",[ids.branch,JSON.stringify([{menu_id:ids.menu,quantity:1}])]),/dinonaktifkan/));
  await as('authenticated',ids.owner,() => assert.rejects(db.query("select update_merchant_order_status($1,'cooking')",[order]),/dinonaktifkan/));
}));

test('merchant catalog rejects blank labels, non-finite or fractional prices, and excessive discounts',async () => isolated(async () => {
  await as('authenticated',ids.owner,async () => {
    for (const price of ['NaN','Infinity','-1','1.5']) {
      await assert.rejects(db.query('update menus set price=$1::numeric where id=$2',[price,ids.menu]),/harga menu/);
    }
    await assert.rejects(db.query("update menus set name='   ' where id=$1",[ids.menu]),/Nama tidak boleh kosong/);
    for (const [type,discount,min] of [['percent',101,0],['percent','NaN',0],['fixed',1.5,0],['fixed',100,0.5]]) {
      await assert.rejects(db.query("insert into merchant_promos(branch_id,title,discount_type,discount_value,min_order_amount) values ($1,'Promo',$2,$3,$4)",[ids.branch,type,discount,min]),/Promo tidak valid/);
    }
    await db.query("insert into merchant_promos(branch_id,title,discount_type,discount_value,min_order_amount) values ($1,'Promo','percent',100,0)",[ids.branch]);
  });
}));

test('merchant context and order/analytics RPCs enforce ownership and expose only driver contact fields',async () => isolated(async () => {
  const order = await newOrder(ids.driver);
  await as('authenticated',ids.owner,async () => {
    const context = await value('select merchant_get_context()');
    assert.ok(context.length > 0);
    assert.ok(context.every((m) => m.owner_id === ids.owner));
    const orders = await value('select merchant_get_orders($1)',[ids.branch]);
    const driver = orders.find((o) => o.id === order).driver;
    assert.deepEqual(Object.keys(driver).sort(),['id','plate_number','profiles','vehicle_brand']);
    assert.deepEqual(Object.keys(driver.profiles).sort(),['full_name','phone']);
  });
  for (const uid of [ids.customer,ids.other,ids.driverUser]) {
    await as('authenticated',uid,async () => {
      assert.deepEqual(await value('select merchant_get_context()'),[]);
      for (const call of ['merchant_get_orders($1)','merchant_get_dashboard_stats($1)',"merchant_get_report($1,'hari')",'merchant_get_menu_sold_counts($1)']) {
        await assert.rejects(db.query(`select ${call}`,[ids.branch]),/tidak dapat diakses/);
      }
    });
  }
  await as('anon',null,() => assert.rejects(db.query('select merchant_get_orders($1)',[ids.branch]),/permission denied/));
}));

test('checkout refuses legacy non-finite menu/options and excessive promos created before catalog guards',async () => isolated(async () => {
  const fixture = await merchantFixture();
  const checkout = (promo = null,options = {}) => as('authenticated',ids.customer,() => db.query(
    "select create_customer_order($1,'Rumah',-6.201,106.801,p_items:=$2::jsonb,p_promo_id:=$3)",
    [fixture.branch,JSON.stringify([{menu_id:fixture.menu,quantity:1,selected_options:options}]),promo]
  ));
  // Simulate pre-migration records; ordinary users cannot disable these triggers.
  await db.exec('alter table menus disable trigger menu_catalog_guard');
  await db.query("update menus set price='NaN'::numeric where id=$1",[fixture.menu]);
  await db.exec('alter table menus enable trigger menu_catalog_guard');
  await assert.rejects(checkout(),/Harga menu tidak valid/);
  await db.query('update menus set price=10000,options=$1::jsonb where id=$2',[JSON.stringify([{name:'Pedas',add_price:'NaN'}]),fixture.menu]);
  await assert.rejects(checkout(null,{spice_level:'Pedas'}),/Harga opsi menu tidak valid/);
  await db.query('update menus set options=null where id=$1',[fixture.menu]);
  await db.exec('alter table merchant_promos disable trigger promo_catalog_guard');
  const promo = await value("insert into merchant_promos(branch_id,title,discount_type,discount_value,min_order_amount) values ($1,'Lama','percent',101,0) returning id",[fixture.branch]);
  await db.exec('alter table merchant_promos enable trigger promo_catalog_guard');
  await assert.rejects(checkout(promo),/Promo tidak valid/);
  assert.equal(await value('select count(*)::int from orders where branch_id=$1',[fixture.branch]),0);
}));

async function merchantSales(fixture,{ count=1,status='completed',payment='paid',completed="now()",created="now()",amount=10000,discount=2000 }={}) {
  await db.query(`with inserted as (
    insert into orders(order_code,customer_id,branch_id,status,payment_status,subtotal_amount,discount_amount,
      pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,created_at,completed_at)
    select gen_random_uuid()::text,$1,$2,$3,$4,$5,$6,'Warung',-6.2,106.8,'Rumah',-6.201,106.801,${created},${completed}
    from generate_series(1,$7) returning id
  ) insert into order_items(order_id,menu_id,menu_name_snapshot,unit_price_snapshot,quantity)
    select id,$8,'Nasi uji',10000,1 from inserted`,[ids.customer,fixture.branch,status,payment,amount,discount,count,fixture.menu]);
}

test('all active merchant orders survive the history limit, including yesterday pending orders',async () => isolated(async () => {
  const fixture = await merchantFixture();
  await merchantSales(fixture,{ count:65,status:'pending',payment:'unpaid',completed:'null',created:"now()-interval '2 days'" });
  await merchantSales(fixture,{ count:60 });
  await as('authenticated',ids.owner,async () => {
    const orders = await value('select merchant_get_orders($1)',[fixture.branch]);
    assert.equal(orders.filter((o) => o.status === 'pending').length,65);
    assert.equal(orders.filter((o) => o.status === 'completed').length,50);
    const activeOnly = await value('select merchant_get_orders($1,0)',[fixture.branch]);
    assert.equal(activeOnly.length,65);
    const stats = await value('select merchant_get_dashboard_stats($1)',[fixture.branch]);
    assert.equal(stats.activeOrderCount,65);
    assert.equal(stats.todayOrderCount,60);
  });
}));

test('merchant reports aggregate beyond REST limits, use completion time in WIB, and subtract discounts only for paid completed orders',async () => isolated(async () => {
  const fixture = await merchantFixture();
  const midnight = "(date_trunc('day',now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta')";
  await merchantSales(fixture,{ count:1005,created:"now()-interval '40 days'",completed:`${midnight}+interval '1 minute'` });
  await merchantSales(fixture,{ amount:5000,discount:1000,completed:`${midnight}-interval '1 second'` });
  await merchantSales(fixture,{ status:'pending' });
  await merchantSales(fixture,{ payment:'unpaid' });
  await merchantSales(fixture,{ status:'cancelled' });
  await as('authenticated',ids.owner,async () => {
    const report = await value("select merchant_get_report($1,'hari')",[fixture.branch]);
    assert.equal(report.totalRevenue,1005*8000);
    assert.equal(report.prevRevenue,4000);
    assert.equal(report.completedCount,1005);
    assert.equal(report.topMenus[0].sold,1005);
    assert.equal(report.topMenus[0].revenue,1005*10000);
    const stats = await value('select merchant_get_dashboard_stats($1)',[fixture.branch]);
    assert.equal(stats.todaySales,report.totalRevenue);
    assert.equal(stats.yesterdaySales,4000);
    const sold = await value('select merchant_get_menu_sold_counts($1)',[fixture.branch]);
    assert.equal(sold[fixture.menu],1006);
    await assert.rejects(db.query("select merchant_get_report($1,'tahun')",[fixture.branch]),/Periode laporan tidak valid/);
  });
}));

test('category rename is atomic across its merchant branches, leaves other merchants intact, and rolls back on conflict',async () => isolated(async () => {
  const a = await merchantFixture();
  const b = await merchantFixture(ids.owner,a.merchant);
  const other = await merchantFixture(ids.other);
  const category = await value("insert into merchant_categories(merchant_id,name) values ($1,'Nasi') returning id",[a.merchant]);
  await db.query("insert into merchant_categories(merchant_id,name) values ($1,'Minuman')",[a.merchant]);
  await as('authenticated',ids.other,() => assert.rejects(db.query("select rename_merchant_category($1,'Curi')",[category]),/tidak dapat diakses/));
  await as('authenticated',ids.owner,async () => {
    await db.query("select rename_merchant_category($1,'Makanan')",[category]);
    await assert.rejects(db.query("select rename_merchant_category($1,'Minuman')",[category]),/unique constraint/);
  });
  assert.equal(await value('select name from merchant_categories where id=$1',[category]),'Makanan');
  for (const id of [a.menu,b.menu]) assert.equal(await value('select category from menus where id=$1',[id]),'Makanan');
  assert.equal(await value('select category from menus where id=$1',[other.menu]),'Nasi');
}));

test('separate options for the same menu keep distinct receipt price snapshots and reconcile to subtotal',async () => isolated(async () => {
  const fixture = await merchantFixture();
  const order = await as('authenticated',ids.customer,() => value(
    "select to_jsonb(create_customer_order($1,'Rumah',-6.201,106.801,p_items:=$2::jsonb))",
    [fixture.branch,JSON.stringify([{menu_id:fixture.menu,quantity:2,selected_options:{extra_price:0}},{menu_id:fixture.menu,quantity:1,selected_options:{extra_price:2000}}])]
  ));
  const prices = (await db.query('select quantity,unit_price_snapshot from order_items where order_id=$1 order by unit_price_snapshot',[order.id])).rows;
  assert.deepEqual(prices.map((p) => Number(p.unit_price_snapshot)),[10000,12000]);
  assert.equal(prices.reduce((total,p) => total+p.quantity*Number(p.unit_price_snapshot),0),Number(order.subtotal_amount));
}));

test('merchant revalidation signals are private and contain no customer or catalogue data',async () => isolated(async () => {
  await db.query("update menus set name='Nasi revisi' where id=$1",[ids.menu]);
  const topic = `merchant-branch-${ids.branch}`;
  await as('authenticated',ids.owner,async () => {
    await db.query("select set_config('realtime.topic',$1,false)",[topic]);
    assert.ok(await value('select count(*)::int from realtime.messages where topic=$1',[topic]) > 0);
    const payloads = (await db.query('select payload from realtime.messages where topic=$1',[topic])).rows;
    assert.ok(payloads.every((r) => Object.keys(r.payload).join(',') === 'source'));
  });
  for (const user of [ids.other,ids.customer]) {
    await as('authenticated',user,async () => {
      await db.query("select set_config('realtime.topic',$1,false)",[topic]);
      assert.equal(await value('select count(*)::int from realtime.messages where topic=$1',[topic]),0);
    });
  }
}));
async function newOrder(driver = null) {
  const id = crypto.randomUUID();
  await db.query("insert into orders(id,order_code,customer_id,branch_id,driver_id,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng) values ($1,$2,$3,$4,$5,'Warung',-6.2,106.8,'Rumah',-6.201,106.801)",[id,id,ids.customer,ids.branch,driver]);
  return id;
}
async function cookingOrder() {
  const order = await newOrder();
  await as('authenticated',ids.owner,() => db.query("select public.update_merchant_order_status($1,'cooking')",[order]));
  const offer = (await db.query("select * from order_offers where order_id=$1 and status='offered'",[order])).rows[0];
  assert.ok(offer);
  return { order,offer,user:offer.driver_id === ids.driver ? ids.driverUser : ids.driverUser2 };
}

test('anonymous callers cannot cancel orders or anonymize customer data',async () => {
  await as('anon',null,async () => {
    await assert.rejects(db.query('select public.cancel_customer_order($1)',[ids.order]),/permission denied/);
    await assert.rejects(db.query('select public.anonymize_customer_orders($1)',[ids.customer]),/permission denied/);
  });
  await as('authenticated',ids.other,async () => {
    await assert.rejects(db.query('select public.anonymize_customer_orders($1)',[ids.customer]),/permission denied/);
  });
});

test('merchant/driver direct REST-style updates cannot bypass the state machine',async () => {
  for (const uid of [ids.owner,ids.driverUser,ids.admin]) {
    await as('authenticated',uid,async () => {
      await assert.rejects(db.query("update orders set status = 'completed' where id = $1",[ids.order]),/permission denied/);
    });
  }
});

test('customer order can only be cancelled by its owner',async () => {
  const order = await as('authenticated',ids.customer,async () => value(
    "select (public.create_customer_order($1,'Alamat Tujuan',-6.201,106.801,p_items := $2::jsonb)).id",
    [ids.branch,JSON.stringify([{menu_id:ids.menu,quantity:1}])]
  ));
  await as('authenticated',ids.other,async () => {
    await assert.rejects(db.query('select public.cancel_customer_order($1)',[order]),/tidak dapat diakses/);
  });
  await as('authenticated',ids.customer,async () => {
    await db.query('select public.cancel_customer_order($1)',[order]);
  });
  assert.equal(await value('select status from orders where id=$1',[order]),'cancelled');
});

test('merchant acceptance dispatches an exclusive offer; only its driver can claim it',async () => {
  await db.query("insert into orders(id,order_code,customer_id,branch_id,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng) values ($1,'TEST-1',$2,$3,'Warung',-6.2,106.8,'Rumah',-6.201,106.801)",[ids.order,ids.customer,ids.branch]);
  await as('authenticated',ids.owner,async () => db.query("select public.update_merchant_order_status($1,'cooking')",[ids.order]));
  const offer = (await db.query("select * from order_offers where order_id=$1 and status='offered'",[ids.order])).rows[0];
  assert.ok(offer);
  const offeredUser = offer.driver_id === ids.driver ? ids.driverUser : ids.driverUser2;
  const notOffered = offer.driver_id === ids.driver ? ids.driverUser2 : ids.driverUser;
  await as('authenticated',notOffered,async () => assert.rejects(db.query('select public.claim_driver_order($1)',[ids.order]),/Tawaran/));
  await as('authenticated',offeredUser,async () => db.query('select public.claim_driver_order($1)',[ids.order]));
  assert.equal(await value('select driver_id from orders where id=$1',[ids.order]),offer.driver_id);
  await as('authenticated',offeredUser,async () => assert.rejects(db.query('select public.start_driver_delivery($1)',[ids.order]),/Tunggu warung/));
  await as('authenticated',ids.owner,async () => db.query("select public.update_merchant_order_status($1,'ready')",[ids.order]));
  await as('authenticated',offeredUser,async () => {
    await db.query('select public.start_driver_delivery($1)',[ids.order]);
    await assert.rejects(db.query('select public.complete_driver_delivery($1,-6.201,106.801)',[ids.order]),/pembayaran/);
    await db.query('select public.mark_order_paid($1)',[ids.order]);
    await db.query('select public.update_driver_location(-6.201,106.801,10,now())');
    await db.query('select public.complete_driver_delivery($1,-6.201,106.801)',[ids.order]);
    await db.query('select public.complete_driver_delivery($1,-6.201,106.801)',[ids.order]);
  });
  assert.equal(await value('select status from orders where id=$1',[ids.order]),'completed');
  await as('authenticated',ids.owner,async () => assert.rejects(db.query("select public.update_merchant_order_status($1,'cooking')",[ids.order]),/status saat ini/));
});

test('server rejects expired offers, rotates without browser polling, and queues the next push',() => isolated(async () => {
  const { order,offer,user } = await cookingOrder();
  await db.query("update order_offers set expires_at = clock_timestamp() - interval '1 second' where id=$1",[offer.id]);
  await as('authenticated',user,() => assert.rejects(db.query("select public.respond_driver_offer($1,'accept')",[offer.id]),/waktunya sudah habis/));
  await as('authenticated',user,() => db.query('select public.get_my_active_order_offers()'));
  assert.equal(await value('select status from order_offers where id=$1',[offer.id]),'offered');
  await db.query('select public.run_dispatch_maintenance()');
  assert.equal(await value('select status from order_offers where id=$1',[offer.id]),'expired');
  const next = (await db.query("select * from order_offers where order_id=$1 and status='offered'",[order])).rows[0];
  assert.ok(next);
  assert.notEqual(next.driver_id,offer.driver_id);
  assert.equal(Number(await value("select count(*) from push_jobs where payload->>'offer_id'=$1",[next.id])),1);
  assert.ok(await value("select exists(select 1 from cron.job where jobname='kitapesan-dispatch-maintenance' and schedule='5 seconds')"));
}));

test('push HTTP transport failure does not roll back dispatch maintenance',() => isolated(async () => {
  const { order,offer } = await cookingOrder();
  await db.query("update order_offers set expires_at=clock_timestamp()-interval '1 second' where id=$1",[offer.id]);
  await db.exec(`
    update internal_push_config set edge_function_url='https://edge.example.test',push_webhook_secret='test' where id=1;
    create or replace function net.http_post(url text,headers jsonb default '{}',body jsonb default '{}')
    returns bigint language plpgsql as $$begin raise exception 'transport offline';end$$;
  `);
  await db.query('select public.run_dispatch_maintenance()');
  assert.equal(await value('select status from order_offers where id=$1',[offer.id]),'expired');
  assert.equal(Number(await value("select count(*) from order_offers where order_id=$1 and status='offered'",[order])),1);
}));

test('offers cannot be expired early or claimed by blocked/offline/busy drivers',() => isolated(async () => {
  const { order,offer,user } = await cookingOrder();
  await as('authenticated',user,() => assert.rejects(db.query("select public.respond_driver_offer($1,'expire')",[offer.id]),/belum habis/));
  await db.query('update profiles set is_blocked=true where id=$1',[user]);
  await as('authenticated',user,() => assert.rejects(db.query('select public.claim_driver_order($1)',[order]),/akun yang aktif/));
  await db.query('update profiles set is_blocked=false where id=$1',[user]);
  await db.query('update drivers set is_online=false where id=$1',[offer.driver_id]);
  await as('authenticated',user,() => assert.rejects(db.query('select public.claim_driver_order($1)',[order]),/belum siap/));
  await db.query('update drivers set is_online=true where id=$1',[offer.driver_id]);
  await newOrder(offer.driver_id);
  await as('authenticated',user,() => assert.rejects(db.query('select public.claim_driver_order($1)',[order]),/pesanan aktif/));
  await assert.rejects(newOrder(offer.driver_id),/orders_one_active_per_driver/);
}));

test('one-driver timeout penalty is applied once by the server',() => isolated(async () => {
  const { order,offer } = await cookingOrder();
  await db.query('update drivers set is_online=false where id<>$1',[offer.driver_id]);
  await db.query("update order_offers set expires_at=clock_timestamp()-interval '1 second' where id=$1",[offer.id]);
  const previous = Number(await value('select daily_reject_count from drivers where id=$1',[offer.driver_id]));
  await db.query('select public.run_dispatch_maintenance()');
  await db.query('select public.run_dispatch_maintenance()');
  const driver = (await db.query('select * from drivers where id=$1',[offer.driver_id])).rows[0];
  assert.equal(driver.is_online,false);
  assert.ok(Date.parse(driver.cooldown_until) > Date.now());
  assert.equal(driver.daily_reject_count,previous+1);
  assert.equal(Number(await value("select count(*) from order_offers where order_id=$1 and status='offered'",[order])),0);
}));

test('tracking is server-published; only customer/admin can receive while active',() => isolated(async () => {
  const order = await newOrder(ids.driver);
  await as('authenticated',ids.owner,() => db.query("select public.update_merchant_order_status($1,'cooking')",[order]));
  const topic = `order-tracking-${order}`;
  await db.query("select set_config('realtime.topic',$1,false)",[topic]);
  for (const [user,read,write] of [[ids.customer,true,false],[ids.other,false,false],[ids.driverUser,false,false],[ids.driverUser2,false,false],[ids.admin,true,false]]) {
    await as('authenticated',user,async () => {
      assert.equal(await value('select public.can_access_order_tracking($1,false)',[topic]),read);
      assert.equal(await value('select public.can_access_order_tracking($1,true)',[topic]),write);
      if (!write) await assert.rejects(db.query("insert into realtime.messages(id,topic,extension) values (1,$1,'broadcast')",[topic]),/row-level security/);
      else await db.query("insert into realtime.messages(id,topic,extension) values (1,$1,'broadcast')",[topic]);
    });
  }
  await as('authenticated',ids.driverUser,() => db.query('select public.update_driver_location(-6.2,106.8,10,now())'));
  const gpsPayload=await value('select payload from realtime.messages where topic=$1 limit 1',[topic]);
  assert.equal(gpsPayload.lat,undefined);assert.equal(gpsPayload.lng,undefined);
  assert.equal(Number(await value('select count(*) from realtime.messages where topic=$1',[topic])),1);
  await as('authenticated',ids.driverUser2,() => db.query('select public.update_driver_location(-6.3,106.9,10,now())'));
  assert.equal(Number(await value('select count(*) from realtime.messages where topic=$1',[topic])),1);
  await db.query("update orders set status='cancelled' where id=$1",[order]);
  await as('authenticated',ids.driverUser,() => db.query('select public.update_driver_location(-6.4,106.9,10,now())'));
  assert.equal(Number(await value('select count(*) from realtime.messages where topic=$1',[topic])),1);
  await as('authenticated',ids.customer,async () => assert.equal(await value('select public.can_access_order_tracking($1,false)',[topic]),false));
}));

test('push jobs use expiring leases and retry without exposing queue RPCs to users',() => isolated(async () => {
  const jobId = await value("insert into push_jobs(payload) values ('{}') returning id");
  await as('authenticated',ids.customer,() => assert.rejects(db.query('select public.claim_push_job($1)',[jobId]),/permission denied/));
  const first = await as('service_role',null,() => value('select row_to_json(public.claim_push_job($1))',[jobId]));
  assert.equal(first.attempts,1);
  assert.equal((await as('service_role',null,() => value('select row_to_json(public.claim_push_job($1))',[jobId]))).id,null);
  await as('service_role',null,() => db.query('select public.finish_push_job($1,$2,$3)',[jobId,first.lease_token,'network error']));
  assert.equal(await value('select status from push_jobs where id=$1',[jobId]),'pending');
  await db.query("update push_jobs set available_at=now()-interval '1 second' where id=$1",[jobId]);
  const second = await as('service_role',null,() => value('select row_to_json(public.claim_push_job($1))',[jobId]));
  await as('service_role',null,() => db.query('select public.finish_push_job($1,$2)',[jobId,first.lease_token]));
  assert.equal(await value('select status from push_jobs where id=$1',[jobId]),'processing');
  await as('service_role',null,() => db.query('select public.finish_push_job($1,$2)',[jobId,second.lease_token]));
  assert.equal(await value('select status from push_jobs where id=$1',[jobId]),'sent');
}));

test('Midtrans intent is idempotent, amount verified, and duplicate settlement credits once',() => isolated(async () => {
  const method = await value("select id from payment_methods where code='qris'");
  const key = crypto.randomUUID();
  const begin = () => as('service_role',null,() => value('select row_to_json(public.begin_midtrans_topup($1,$2,10000,$3))',[ids.driverUser,method,key]));
  const intent = await begin();
  assert.equal((await begin()).id,intent.id);
  assert.equal(intent.provider_status,'creating');
  assert.equal(Number(intent.total_payable),10070);
  const apply = (amount,status='settlement',fraud='accept') => as('service_role',null,() => value('select public.apply_midtrans_topup_status($1,$2,$3,$4,$5)',[intent.provider_order_id,amount,status,fraud,'TX-1']));
  const previous = Number(await value('select wallet_balance from drivers where id=$1',[ids.driver]));
  await assert.rejects(apply(1),/Nominal pembayaran/);
  await apply(10070,'capture','challenge');
  assert.equal(Number(await value('select wallet_balance from drivers where id=$1',[ids.driver])),previous);
  await apply(10070);
  await apply(10070);
  assert.equal(Number(await value('select wallet_balance from drivers where id=$1',[ids.driver])),previous+10000);
  assert.equal(await value('select status from driver_topup_requests where id=$1',[intent.id]),'approved');
  const missing = await as('service_role',null,() => value("select public.apply_midtrans_topup_status('UNKNOWN',1,'settlement','accept','TX-2')"));
  assert.equal(missing.found,false);
  await as('authenticated',ids.driverUser,() => assert.rejects(db.query('select public.begin_midtrans_topup($1,$2,10000,$3)',[ids.driverUser,method,crypto.randomUUID()]),/permission denied/));
  await as('service_role',null,() => assert.rejects(db.query("select public.complete_midtrans_topup('UNKNOWN')"),/permission denied/));
}));

test('browser subscriptions reject untrusted endpoints and can be removed on logout',() => isolated(async () => {
  await as('authenticated',ids.customer,async () => {
    await assert.rejects(db.query('select public.register_web_push($1,$2,$3)',['https://127.0.0.1/internal','A'.repeat(87),'B'.repeat(22)]),/tidak valid/);
    await db.query('select public.register_web_push($1,$2,$3)',['https://fcm.googleapis.com/fcm/send/test','A'.repeat(87),'B'.repeat(22)]);
    await db.query('select public.unregister_web_push($1)',['https://fcm.googleapis.com/fcm/send/test']);
  });
  assert.equal(Number(await value('select count(*) from web_push_subscriptions')),0);
}));

function applicationArgs(userId = ids.driverUser) {
  return ['Nama Driver','081234567890','Jalan Rumah','motor','Honda',2022,'REVIEW-123',
    `${userId}/ktp.jpg`,`${userId}/sim.jpg`,`${userId}/stnk.jpg`,`${userId}/selfie.jpg`];
}
const applicationSql = 'select row_to_json(public.submit_driver_application($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11))';

test('active/suspended drivers cannot resubmit or change registration directly',() => isolated(async () => {
  await newOrder(ids.driver);
  const nameBefore = await value('select full_name from profiles where id=$1',[ids.driverUser]);
  await as('authenticated',ids.driverUser,async () => {
    await assert.rejects(db.query(applicationSql,applicationArgs()),/tidak dapat mendaftar ulang/);
    await assert.rejects(db.query("update drivers set status='pending' where id=$1",[ids.driver]),/formulir resmi/);
    await assert.rejects(db.query("update drivers set plate_number='GANTI' where id=$1",[ids.driver]),/formulir resmi/);
    await db.query('update drivers set is_online=false where id=$1',[ids.driver]);
  });
  assert.equal(await value('select status from drivers where id=$1',[ids.driver]),'active');
  assert.equal(await value('select full_name from profiles where id=$1',[ids.driverUser]),nameBefore);
  await db.query("update drivers set status='suspended' where id=$1",[ids.driver]);
  await as('authenticated',ids.driverUser,() => assert.rejects(db.query(applicationSql,applicationArgs()),/tidak dapat mendaftar ulang/));
}));

test('new and rejected applications are atomic, own their documents, and stay pending',() => isolated(async () => {
  const args = applicationArgs(ids.other);
  const first = await as('authenticated',ids.other,() => value(applicationSql,args));
  assert.equal(first.status,'pending');
  assert.equal(Number(first.wallet_balance),0);
  assert.equal(first.is_online,false);
  await db.query("update drivers set status='rejected',rejection_reason='Ulangi foto' where id=$1",[first.id]);
  const second = await as('authenticated',ids.other,() => value(applicationSql,args));
  assert.equal(second.id,first.id);
  assert.equal(second.status,'pending');
  assert.equal(second.rejection_reason,null);
  const badArgs = [...args];
  badArgs[0] = 'Tidak Boleh Tersimpan';
  badArgs[7] = `${ids.customer}/ktp.jpg`;
  await as('authenticated',ids.other,() => assert.rejects(db.query(applicationSql,badArgs),/akun Anda sendiri/));
  assert.equal(await value('select full_name from profiles where id=$1',[ids.other]),args[0]);
  assert.equal(await value('select ktp_url from drivers where id=$1',[first.id]),args[7]);
  await as('anon',null,() => assert.rejects(db.query(applicationSql,args),/permission denied/));
}));

test('even a rejected driver with an assigned active order cannot resubmit',() => isolated(async () => {
  await newOrder(ids.driver);
  await db.query("update drivers set status='rejected' where id=$1",[ids.driver]);
  await as('authenticated',ids.driverUser,() => assert.rejects(db.query(applicationSql,applicationArgs()),/Selesaikan pesanan aktif/));
  assert.equal(await value('select status from drivers where id=$1',[ids.driver]),'rejected');
}));

test('legacy withdrawal cannot debit funds; official withdrawal waits for admin',() => isolated(async () => {
  const previous = Number(await value('select wallet_balance from drivers where id=$1',[ids.driver]));
  await as('authenticated',ids.driverUser,async () => {
    await assert.rejects(db.query("select public.driver_wallet_transaction('withdraw',1000)"),/permission denied/);
    await db.query("select public.request_driver_withdraw(1000,'BCA','123456','Nama Driver')");
  });
  await as('service_role',null,() => assert.rejects(db.query("select public.driver_wallet_transaction('withdraw',1000)"),/permission denied/));
  await assert.rejects(db.query("select public.driver_wallet_transaction('withdraw',1000)"),/sudah dinonaktifkan/);
  assert.equal(Number(await value('select wallet_balance from drivers where id=$1',[ids.driver])),previous);
  const request = (await db.query('select * from driver_withdraw_requests where driver_id=$1',[ids.driver])).rows[0];
  assert.equal(request.status,'pending');
  await as('authenticated',ids.admin,() => db.query('select public.review_driver_withdraw($1,true)',[request.id]));
  assert.equal(Number(await value('select wallet_balance from drivers where id=$1',[ids.driver])),previous-1000);
}));

test('manual topup uses official fixed/percent fees and credits only the deposit after admin approval',() => isolated(async () => {
  const fixed = crypto.randomUUID();
  const percent = crypto.randomUUID();
  await db.query("insert into payment_methods(id,code,name,provider,fee_type,fee_value,min_amount,max_amount) values ($1,'manual-fixed','Transfer','manual','fixed',500,10000,100000),($2,'manual-percent','Transfer Persen','manual','percent',0.7,10000,100000)",[fixed,percent]);
  const balanceBefore = Number(await value('select wallet_balance from drivers where id=$1',[ids.driver]));
  const request = await as('authenticated',ids.driverUser,() => value('select row_to_json(public.request_driver_manual_topup(10000,$1))',[fixed]));
  assert.equal(Number(request.fee_amount),500);
  assert.equal(Number(request.total_payable),10500);
  assert.equal(request.provider_order_id,null);
  assert.equal(request.status,'pending');
  const request2 = await as('authenticated',ids.driverUser,() => value('select row_to_json(public.request_driver_manual_topup(50000,$1))',[percent]));
  assert.equal(Number(request2.fee_amount),350);
  assert.equal(Number(request2.total_payable),50350);
  assert.equal(Number(await value('select wallet_balance from drivers where id=$1',[ids.driver])),balanceBefore);
  await as('authenticated',ids.admin,() => db.query('select public.review_driver_topup($1,true)',[request.id]));
  assert.equal(Number(await value('select wallet_balance from drivers where id=$1',[ids.driver])),balanceBefore+10000);
  await as('authenticated',ids.driverUser,async () => {
    await assert.rejects(db.query('insert into driver_topup_requests(driver_id,amount,fee_amount,total_payable) values ($1,10000,0,10000)',[ids.driver]),/permission denied/);
    for (const amount of [0,-1,1.5,9999,100001,'NaN','Infinity']) {
      await assert.rejects(db.query('select public.request_driver_manual_topup($1,$2)',[amount,fixed]),/Nominal/);
    }
    await db.query('select 1');
  });
  await db.query('update payment_methods set is_active=false where id=$1',[fixed]);
  await as('authenticated',ids.driverUser,() => assert.rejects(db.query('select public.request_driver_manual_topup(10000,$1)',[fixed]),/metode pembayaran manual/));
  const midtrans = await value("select id from payment_methods where code='qris'");
  await as('authenticated',ids.driverUser,() => assert.rejects(db.query('select public.request_driver_manual_topup(10000,$1)',[midtrans]),/metode pembayaran manual/));
  await as('anon',null,() => assert.rejects(db.query('select public.request_driver_manual_topup(10000,$1)',[percent]),/permission denied/));
}));

test('private revalidation signals belong only to the driver and ignore GPS-only changes',() => isolated(async () => {
  const stateTopic = `driver-state-${ids.driverUser}`;
  const walletTopic = `driver-wallet-${ids.driverUser}`;
  const before = Number(await value('select count(*) from realtime.messages where topic=$1',[stateTopic]));
  await db.query('update drivers set current_lat=current_lat+0.001 where id=$1',[ids.driver]);
  assert.equal(Number(await value('select count(*) from realtime.messages where topic=$1',[stateTopic])),before);
  await db.query('update drivers set is_online=false,cooldown_until=now()+interval \'15 minutes\' where id=$1',[ids.driver]);
  assert.equal(Number(await value('select count(*) from realtime.messages where topic=$1',[stateTopic])),before+1);
  await db.query('update drivers set wallet_balance=wallet_balance+100 where id=$1',[ids.driver]);
  assert.ok(Number(await value('select count(*) from realtime.messages where topic=$1',[walletTopic]))>0);
  for (const topic of [stateTopic,walletTopic]) {
    await db.query("select set_config('realtime.topic',$1,false)",[topic]);
    await as('authenticated',ids.driverUser,async () => {
      const rows = (await db.query('select payload from realtime.messages where topic=$1',[topic])).rows;
      assert.ok(rows.length>0);
      assert.deepEqual(Object.keys(rows[0].payload),['source']);
      await assert.rejects(db.query("insert into realtime.messages(id,topic,extension) values (2,$1,'broadcast')",[topic]),/row-level security/);
    });
    await as('authenticated',ids.other,async () => assert.equal(Number(await value('select count(*) from realtime.messages where topic=$1',[topic])),0));
  }
}));
