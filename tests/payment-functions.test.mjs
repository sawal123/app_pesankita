import { test, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const env = { SUPABASE_URL:'https://db.example.test',SUPABASE_SERVICE_ROLE_KEY:'service-test',MIDTRANS_SERVER_KEY:'midtrans-test',PUSH_WEBHOOK_SECRET:'maintenance-test' };
const handlers = [];
globalThis.Deno = { env:{ get:key => env[key] },serve:handler => handlers.push(handler) };
const originalFetch = globalThis.fetch;
let webhook,createTopup,reconcile;
before(async () => {
  await import('../supabase/functions/midtrans-webhook/index.ts');
  webhook = handlers.pop();
  await import('../supabase/functions/midtrans-create-topup/index.ts');
  createTopup = handlers.pop();
  await import('../supabase/functions/reconcile-midtrans-topups/index.ts');
  reconcile = handlers.pop();
});
afterEach(() => { globalThis.fetch = originalFetch; });
const json = (value,status=200) => Response.json(value,{ status });
function notification(extra = {}) {
  const payload = { order_id:'TOPUP-1',status_code:'200',gross_amount:'10070.00',transaction_status:'settlement',...extra };
  payload.signature_key = createHash('sha512').update(`${payload.order_id}${payload.status_code}${payload.gross_amount}${env.MIDTRANS_SERVER_KEY}`).digest('hex');
  return new Request('https://edge.example.test',{ method:'POST',body:JSON.stringify(payload) });
}
const verified = { order_id:'TOPUP-1',gross_amount:'10070.00',transaction_status:'settlement',transaction_id:'TX-1',fraud_status:'accept',currency:'IDR' };

test('webhook rejects invalid signatures before any external request',async () => {
  globalThis.fetch = () => { throw new Error('Network must not be used'); };
  const request = notification();
  const payload = await request.json();
  payload.signature_key = 'invalid';
  assert.equal((await webhook(new Request(request.url,{ method:'POST',body:JSON.stringify(payload) }))).status,403);
});

test('missing local transaction is never acknowledged as approved',async () => {
  globalThis.fetch = async url => String(url).includes('/v2/') ? json(verified) : json({ found:false,applied:false });
  const response = await webhook(notification());
  assert.equal(response.status,500);
  assert.notEqual((await response.json()).status,'approved');
});

test('webhook uses authoritative provider status instead of the notification status',async () => {
  let applied;
  globalThis.fetch = async (url,init) => {
    if (String(url).includes('/v2/')) return json({ ...verified,transaction_status:'pending' });
    applied = JSON.parse(init.body);
    return json({ found:true,applied:true,status:'pending' });
  };
  const response = await webhook(notification({ transaction_status:'settlement' }));
  assert.equal(response.status,200);
  assert.equal(applied.p_status,'pending');
  assert.equal(applied.p_gross_amount,10070);
  assert.equal((await response.json()).status,'pending');
});

test('provider or database failure makes webhook retryable',async () => {
  for (const providerFails of [true,false]) {
    globalThis.fetch = async url => String(url).includes('/v2/') ? json(verified,providerFails ? 503 : 200) : json({ error:'offline' },503);
    assert.equal((await webhook(notification())).status,500);
  }
});

test('verified settlement is acknowledged only after the database confirms application',async () => {
  let applies = 0;
  globalThis.fetch = async url => {
    if (String(url).includes('/v2/')) return json(verified);
    applies++;
    return json({ found:true,applied:true,status:'approved' });
  };
  const response = await webhook(notification());
  assert.equal(response.status,200);
  assert.equal((await response.json()).status,'approved');
  assert.equal(applies,1);
});

const key = '10000000-0000-4000-8000-000000000001';
const method = '20000000-0000-4000-8000-000000000001';
function topupRequest() {
  return new Request('https://edge.example.test',{ method:'POST',headers:{ Authorization:'Bearer user-test' },body:JSON.stringify({ amount:10000,payment_method_id:method,request_key:key }) });
}
function mockCreation({ intentFails=false,snapFails=false,saveFails=false,existingUrl=null } = {}) {
  const calls = [];
  globalThis.fetch = async (url,init = {}) => {
    calls.push({ url:String(url),method:init.method ?? 'GET',body:init.body ? JSON.parse(init.body) : null });
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/auth/v1/user')) return json({ id:key,email:'driver@example.test' });
    if (path.endsWith('/drivers')) return json([{ id:key,status:'active',plate_number:'A1' }]);
    if (path.endsWith('/profiles')) return json([{ full_name:'Driver',phone:'081234567890',is_blocked:false,deleted_at:null }]);
    if (path.endsWith('/payment_methods')) return json([{ id:method,name:'QRIS',provider:'midtrans',fee_type:'percent',fee_value:0.7,min_amount:10000,max_amount:5000000,midtrans_payment_type:'qris' }]);
    if (path.endsWith('/rpc/begin_midtrans_topup')) return intentFails ? json({ error:'offline' },503) : json({ id:key,provider_order_id:'TOPUP-1',status:'pending',fee_amount:70,total_payable:10070,payment_url:existingUrl });
    if (path.endsWith('/snap/v1/transactions')) return snapFails ? json({ error_messages:['offline'] },503) : json({ token:'snap-test',redirect_url:'https://app.sandbox.midtrans.com/snap/v4/test' });
    if (path.endsWith('/driver_topup_requests') && init.method === 'PATCH') return new Response(null,{ status:saveFails ? 503 : 204 });
    throw new Error(`Unexpected request: ${url}`);
  };
  return calls;
}

test('topup is reserved locally before creating the provider transaction',async () => {
  const calls = mockCreation();
  const response = await createTopup(topupRequest());
  assert.equal(response.status,200);
  const intentAt = calls.findIndex(c => c.url.includes('/rpc/begin_midtrans_topup'));
  const snapAt = calls.findIndex(c => c.url.includes('/snap/v1/transactions'));
  assert.ok(intentAt >= 0 && snapAt > intentAt);
  assert.equal(calls[intentAt].body.p_request_key,key);
  assert.equal(calls[snapAt].body.transaction_details.order_id,'TOPUP-1');
  assert.equal(calls[snapAt].body.transaction_details.gross_amount,10070);
  assert.ok(calls.some(c => c.method === 'PATCH' && c.body.payment_url));
});

test('provider is never called when the local intent cannot be stored',async () => {
  const calls = mockCreation({ intentFails:true });
  assert.equal((await createTopup(topupRequest())).status,400);
  assert.equal(calls.some(c => c.url.includes('/snap/v1/transactions')),false);
});

test('retried request returns the existing payment URL without creating another transaction',async () => {
  const calls = mockCreation({ existingUrl:'https://app.sandbox.midtrans.com/snap/v4/previous' });
  const response = await createTopup(topupRequest());
  assert.equal(response.status,200);
  assert.equal((await response.json()).redirect_url,'https://app.sandbox.midtrans.com/snap/v4/previous');
  assert.equal(calls.some(c => c.url.includes('/snap/v1/transactions')),false);
});

test('provider failure and URL-save failure retain the intent and return a retryable error',async () => {
  for (const options of [{ snapFails:true },{ saveFails:true }]) {
    const calls = mockCreation(options);
    const response = await createTopup(topupRequest());
    assert.equal(response.status,503);
    assert.equal((await response.json()).request_id,key);
    assert.equal(calls.some(c => c.method === 'DELETE'),false);
  }
});

test('reconciliation endpoint rejects unauthenticated calls',async () => {
  assert.equal((await reconcile(new Request('https://edge.example.test',{ method:'POST',body:'{}' }))).status,401);
});

test('scheduled reconciliation fetches provider status and records confirmed settlement',async () => {
  let applied = false;
  globalThis.fetch = async (url,init) => {
    if (String(url).includes('claim_midtrans_reconciliation')) return json([{ id:key,provider_order_id:'TOPUP-1' }]);
    if (String(url).includes('/v2/')) return json(verified);
    if (String(url).includes('apply_midtrans_topup_status')) {
      assert.equal(JSON.parse(init.body).p_provider_order_id,'TOPUP-1');
      applied = true;
      return json({ found:true,applied:true,status:'approved' });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const response = await reconcile(new Request('https://edge.example.test',{ method:'POST',headers:{ 'x-push-secret':env.PUSH_WEBHOOK_SECRET },body:'{}' }));
  assert.equal(response.status,200);
  assert.equal((await response.json()).processed,1);
  assert.equal(applied,true);
});
