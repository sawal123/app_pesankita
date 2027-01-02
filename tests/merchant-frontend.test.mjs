import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { validateMenu, validatePromo, merchantError, imageExtension, merchantItemChoice, merchantReceiptItemName } from '../src/lib/utils/merchant.ts';
import { printReceiptBrowser, DEFAULT_PRINTER_SETTINGS } from '../src/lib/utils/printer.ts';

async function moduleSource(path) {
  return ts.transpileModule(await readFile(new URL(path,import.meta.url),'utf8'),{
    compilerOptions:{ module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX },
  }).outputText;
}
function load(source,modules,globals={}) {
  const exports = {};
  vm.runInNewContext(source,{ exports,require(name) {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  },...globals });
  return exports;
}
const queriesSource = await moduleSource('../src/lib/supabase/queries/merchant.ts');
const contextSource = await moduleSource('../src/lib/store/merchant-context.tsx');

test('menu and promo validation rejects non-finite money, fractional rupiah and blank labels',() => {
  for (const price of [NaN,Infinity,-1,1.5,Number.MAX_SAFE_INTEGER+1]) assert.throws(() => validateMenu({price}));
  assert.throws(() => validateMenu({name:'   '}));
  assert.throws(() => validateMenu({category:'   '}));
  assert.throws(() => validatePromo({discount_type:'percent',discount_value:101}));
  assert.throws(() => validatePromo({discount_type:'fixed',discount_value:1.5}));
  assert.throws(() => validatePromo({min_order_amount:Infinity}));
  assert.throws(() => validatePromo({title:' '}));
  validateMenu({name:'Nasi',category:'Makanan',price:0});
  validatePromo({title:'Gratis',discount_type:'percent',discount_value:100,min_order_amount:0});
  assert.equal(merchantError({message:'Cabang dinonaktifkan'},'Gagal'),'Cabang dinonaktifkan');
  assert.equal(merchantError(null,'Gagal'),'Gagal');
});

function queryFixture({data={},error=null}={}) {
  const calls = [];
  const builder = { then(resolve,reject) { return Promise.resolve({data,error}).then(resolve,reject); } };
  for (const method of ['select','eq','order','insert','update','delete','single','maybeSingle']) {
    builder[method] = (...args) => { calls.push([method,...args]); return builder; };
  }
  const client = {
    from(name) { calls.push(['from',name]); return builder; },
    rpc(...args) { calls.push(['rpc',...args]); return Promise.resolve({data,error}); },
    storage:{ from(bucket) { return {
      async upload(path,file,options) { calls.push(['upload',bucket,path,file,options]); return {error}; },
      getPublicUrl(path) { return {data:{publicUrl:`https://storage.example/${path}`}}; },
    }; } },
  };
  const queries = load(queriesSource,{
    '@/lib/supabase/client':{supabase:client},
    '@/lib/utils/image':{compressImage:async file => file},
    '@/lib/utils/merchant':{validateMenu,validatePromo,imageExtension},
  },{crypto});
  return { queries,calls };
}

test('menu read, update and delete always include the selected branch and reject no-op mutations',async () => {
  for (const [method,args] of [['getMenuById',['menu','branch']],['updateMenu',['menu','branch',{is_available:false}]],['deleteMenu',['menu','branch']]]) {
    const {queries,calls} = queryFixture();
    await queries[method](...args);
    assert.ok(calls.some((c) => c[0] === 'eq' && c[1] === 'id' && c[2] === 'menu'));
    assert.ok(calls.some((c) => c[0] === 'eq' && c[1] === 'branch_id' && c[2] === 'branch'));
  }
  const {queries} = queryFixture({error:{message:'Tidak ada baris yang dapat diubah'}});
  await assert.rejects(queries.deleteMenu('menu','branch'),{message:'Tidak ada baris yang dapat diubah'});
  await assert.rejects(queries.toggleBranchOpen('branch',true),{message:'Tidak ada baris yang dapat diubah'});
});

test('merchant aggregates and category rename use owner-authorized server RPCs',async () => {
  const {queries,calls} = queryFixture();
  await queries.getOwnerMerchants();
  await queries.getMerchantOrders('branch');
  await queries.getMerchantTodayStats('branch');
  await queries.getMerchantReport('branch','minggu');
  await queries.getBranchMenuSoldCounts('branch');
  await queries.updateMerchantCategory('category',' Makanan ');
  assert.deepEqual(calls.map((c) => c[1]),['merchant_get_context','merchant_get_orders','merchant_get_dashboard_stats','merchant_get_report','merchant_get_menu_sold_counts','rename_merchant_category']);
  assert.equal(calls[1][2].p_history_limit,50);
  assert.equal(calls[5][2].p_name,'Makanan');
});

test('small PNG uploads retain their actual MIME type and extension; unsupported assets never upload',async () => {
  const {queries,calls} = queryFixture();
  const file = new File(['png'],'foto.png',{type:'image/png'});
  await queries.uploadMenuImage('branch',file);
  await queries.uploadMerchantAsset(file,'merchant','logo');
  const uploads = calls.filter((c) => c[0] === 'upload');
  assert.equal(uploads.length,2);
  assert.match(uploads[0][2],/^branches\/branch\/menu-.+\.png$/);
  assert.match(uploads[1][2],/^merchants\/merchant\/logo-.+\.png$/);
  for (const upload of uploads) {
    assert.equal(upload[4].contentType,'image/png');
    assert.equal(upload[4].upsert,false);
  }
  await assert.rejects(queries.uploadMenuImage('branch',new File(['svg'],'foto.svg',{type:'image/svg+xml'})),/JPG, PNG, atau WebP/);
  assert.equal(calls.filter((c) => c[0] === 'upload').length,2);
});

test('browser receipts escape stored menu, merchant, customer and footer HTML',() => {
  const previous = Object.getOwnPropertyDescriptor(globalThis,'window');
  let html = '';
  globalThis.window = {open:() => ({document:{open(){},write(value){html=value;},close(){}}})};
  try {
    printReceiptBrowser({merchantName:'<img src=x onerror=alert(1)>',branchName:'A&B',address:'<script>attack()</script>',orderCode:'"Order"',dateTime:'Hari ini',
      customerName:'<iframe src=x>',paymentMethod:'cod',items:[{name:'<svg onload=attack()>',qty:1,priceText:'Rp10.000'}],totalText:'Rp8.000',
      settings:{...DEFAULT_PRINTER_SETTINGS,footerNote:'<script>footer()</script>'}});
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(html.includes('A&amp;B'));
    assert.ok(html.includes('&lt;svg onload=attack()&gt;'));
    assert.ok(!html.includes('<iframe'));
    assert.ok(!html.includes('<script>attack()'));
    assert.ok(!html.includes('<script>footer()'));
  } finally {
    if (previous) Object.defineProperty(globalThis,'window',previous); else delete globalThis.window;
  }
});

// Execute the provider's state transitions against controlled RPC responses.
// This checks scope and stale-response handling; real React rendering is covered by build/staging.
function providerFixture() {
  const cells = [],storage = new Map();
  let index = 0,auth = {user:{id:'owner-a'},loading:false},live,resolveRequest;
  const source = load(contextSource,{
    react:{createContext:() => ({Provider:'provider'}),useContext(){},useCallback:fn => fn,
      useState(initial) { const slot=index++; if (!(slot in cells)) cells[slot]=typeof initial === 'function' ? initial() : initial;
        return [cells[slot],value => { cells[slot]=typeof value === 'function' ? value(cells[slot]) : value; }]; },
      useRef(initial) { const slot=index++; return cells[slot] ??= {current:initial}; },
    },
    'react/jsx-runtime':{jsx:(type,props,key) => ({type,props,key}),jsxs:(type,props,key) => ({type,props,key})},
    '@/lib/store/auth-context':{useAuth:() => auth},
    './use-live-refresh':{useLiveRefresh:(callback,options) => {live={callback,options};}},
    '@/lib/supabase/queries/merchant':{getOwnerMerchants:() => new Promise(resolve => {resolveRequest=resolve;})},
    '@/lib/utils/merchant':{merchantError},
  },{sessionStorage:{getItem:key => storage.get(key) ?? null,setItem:(key,value) => storage.set(key,value)}});
  return {
    render() { index=0; const node=source.MerchantProvider({children:'page'}); return {state:node.props.value,key:node.props.children.key}; },
    auth(user) {auth={user:user ? {id:user} : null,loading:false};},
    refresh(signal) {return live.callback(signal);},resolve(list) {resolveRequest(list);},takeResolver() {return resolveRequest;},storage,
  };
}
const merchant = (owner,id,branches) => [{id,owner_id:owner,is_active:true,merchant_branches:branches.map(id => ({id,merchant_id:id.split('-')[0],is_active:true}))}];

test('merchant branch selection is scoped per account, survives refresh, and remounts forms only when scope changes',async () => {
  const fixture = providerFixture();
  fixture.storage.set('kitapesan_active_branch_id:owner-a','shop-b');
  let view=fixture.render();
  assert.equal(view.state.loading,true);
  let pending=fixture.refresh();fixture.resolve(merchant('owner-a','shop',['shop-a','shop-b']));await pending;
  view=fixture.render();
  assert.equal(view.state.activeBranch.id,'shop-b');
  const sameKey=view.key;
  pending=fixture.refresh();fixture.resolve(merchant('owner-a','shop',['shop-a','shop-b']));await pending;
  view=fixture.render();assert.equal(view.key,sameKey);
  view.state.selectBranch('foreign-branch');assert.equal(fixture.render().state.activeBranch.id,'shop-b');
  view.state.selectBranch('shop-a');view=fixture.render();assert.notEqual(view.key,sameKey);
  assert.equal(fixture.storage.get('kitapesan_active_branch_id:owner-a'),'shop-a');
  fixture.auth('owner-b');view=fixture.render();assert.equal(view.state.activeBranch,null);
  pending=fixture.refresh();fixture.resolve(merchant('owner-b','other',['other-a']));await pending;
  view=fixture.render();assert.equal(view.state.activeBranch.id,'other-a');
  fixture.auth(null);assert.equal(fixture.render().state.activeBranch,null);
});

test('late account responses and aborted refreshes cannot replace the current merchant scope',async () => {
  const fixture = providerFixture();
  fixture.render();
  const a=fixture.refresh();const resolveA=fixture.takeResolver();
  fixture.auth('owner-b');fixture.render();
  const b=fixture.refresh();fixture.resolve(merchant('owner-b','other',['other-a']));
  await b;
  resolveA(merchant('owner-a','shop',['shop-a']));await a;
  assert.equal(fixture.render().state.activeBranch.id,'other-a');
  const abort=new AbortController();
  const pending=fixture.refresh(abort.signal);abort.abort();fixture.resolve([]);await pending;
  assert.equal(fixture.render().state.activeBranch.id,'other-a');
});


test('merchant kitchen and receipt labels include item options and notes without treating objects as text',() => {
  const item={menu_name_snapshot:'Nasi',selected_options:{spice_level:'Pedas'},item_note:'Tanpa bawang'};
  assert.equal(merchantItemChoice(item),'Pedas');
  assert.equal(merchantReceiptItemName(item),'Nasi (Pedas) \u00b7 Tanpa bawang');
  assert.equal(merchantItemChoice({selected_options:{spice_level:{invalid:true}}}),'');
});
