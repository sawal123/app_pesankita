import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { compressImageFile } from '../src/lib/utils/image.ts';
import { createRefreshQueue } from '../src/lib/utils/refresh-queue.ts';
import { canSubmitDriverApplication } from '../src/lib/utils/driver-application.ts';

const originalDocument = Object.getOwnPropertyDescriptor(globalThis,'document');
const originalBitmap = Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
afterEach(() => {
  for (const [key,descriptor] of [['document',originalDocument],['createImageBitmap',originalBitmap]]) {
    if (descriptor) Object.defineProperty(globalThis,key,descriptor);
    else delete globalThis[key];
  }
});
function imageEnvironment(encodedSize) {
  const state = { decodes:0,closes:0,encodes:[] };
  globalThis.createImageBitmap = async () => {
    state.decodes++;
    return { width:2000,height:1500,close() { state.closes++; } };
  };
  globalThis.document = { createElement() {
    return { width:0,height:0,getContext:() => ({ drawImage() {} }),
      toBlob(callback,type,quality) {
        state.encodes.push({ width:this.width,height:this.height,quality });
        callback(new Blob([new Uint8Array(encodedSize(this.width,quality))],{ type }));
      },
    };
  } };
  return state;
}
const photo = (kb = 700) => new File([new Uint8Array(kb*1024)],'ktp.jpg',{ type:'image/jpeg' });

test('a 700 KB driver photo is compressed below the 500 KB byte limit',async () => {
  const state = imageEnvironment((_width,quality) => (quality >= 0.61 ? 600 : 450)*1024);
  const result = await compressImageFile(photo(),500*1024,1400);
  assert.ok(result.size <= 500*1024);
  assert.equal(state.decodes,1);
  assert.equal(state.closes,1);
  assert.equal(state.encodes[0].width,1400);
  assert.equal(result.type,'image/jpeg');
});
test('compression reduces dimensions if quality reduction alone is insufficient',async () => {
  const state = imageEnvironment(width => (width > 900 ? 600 : 450)*1024);
  const result = await compressImageFile(photo(),500*1024,1400);
  assert.ok(result.size <= 500*1024);
  assert.ok(state.encodes.some(call => call.width < 1000));
  assert.equal(state.closes,1);
});
test('an oversized or unencodable photo is rejected and its bitmap is released',async () => {
  const state = imageEnvironment(() => 600*1024);
  await assert.rejects(compressImageFile(photo(),500*1024,1400),/masih terlalu besar/);
  assert.equal(state.closes,1);
});
test('small photos are preserved and invalid byte limits are rejected',async () => {
  const state = imageEnvironment(() => { throw new Error('Must not encode'); });
  const small = photo(200);
  assert.equal(await compressImageFile(small,500*1024),small);
  assert.equal(state.decodes,0);
  await assert.rejects(compressImageFile(small,0),/tidak valid/);
});
test('only new, pending, or rejected drivers can open the application flow',() => {
  assert.equal(canSubmitDriverApplication(null),true);
  for (const status of ['pending','rejected']) assert.equal(canSubmitDriverApplication({ status }),true);
  for (const status of ['active','suspended','unknown']) assert.equal(canSubmitDriverApplication({ status }),false);
});

function deferred() {
  let resolve,reject;
  const promise = new Promise((yes,no) => { resolve = yes; reject = no; });
  return { promise,resolve,reject };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
test('bursts of refresh events coalesce and never overlap network requests',async () => {
  const first = deferred();
  let calls = 0,active = 0,maxActive = 0;
  const queue = createRefreshQueue(async () => {
    calls++; active++; maxActive = Math.max(maxActive,active);
    if (calls === 1) await first.promise;
    active--;
  });
  const done = queue.request();
  await flush();
  const requests = Array.from({ length:20 },() => queue.request());
  first.resolve();
  await Promise.all([done,...requests]);
  assert.equal(calls,2);
  assert.equal(maxActive,1);
  queue.dispose();
});
test('disposing a refresh queue prevents scheduled and future refreshes',async () => {
  const first = deferred();
  let calls = 0;
  const queue = createRefreshQueue(async () => { calls++; await first.promise; });
  const done = queue.request();
  await flush();
  void queue.request();
  queue.dispose();
  first.resolve();
  await done;
  await queue.request();
  assert.equal(calls,1);
});
test('refresh can recover after a failed network attempt',async () => {
  let calls = 0;
  const queue = createRefreshQueue(async () => { if (++calls === 1) throw new Error('offline'); });
  await assert.rejects(queue.request(),/offline/);
  await queue.request();
  assert.equal(calls,2);
});
test('an event arriving at the end of a drain is not lost between promise microtasks',async () => {
  let calls = 0;
  const queue = createRefreshQueue(async () => {
    if (++calls === 1) queueMicrotask(() => queueMicrotask(() => { void queue.request(); }));
  });
  await queue.request();
  await flush();
  assert.equal(calls,2);
});

// Run the real hook's effect against fake browser/Capacitor/Supabase surfaces.
// React itself is not reimplemented; component rendering is covered by the build/staging checks.
const hookSource = ts.transpileModule(await readFile(new URL('../src/lib/store/use-live-refresh.ts',import.meta.url),'utf8'),{
  compilerOptions:{ module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022 },
}).outputText;
function liveRefreshFixture(refresh,options,{ native = false,lateNative = false } = {}) {
  let effect,cleanup,subscribeCallback;
  const channels = [],timers = new Map(),nativeEvents = new Map(),pendingListeners = [];
  const windowSurface = new EventTarget();
  windowSurface.setInterval = callback => { const id = timers.size+1; timers.set(id,callback); return id; };
  windowSurface.clearInterval = id => timers.delete(id);
  const documentSurface = new EventTarget();
  documentSurface.visibilityState = 'visible';
  const navigatorSurface = { onLine:true };
  let removedChannels = 0,removedListeners = 0;
  const addListener = (name,callback) => {
    nativeEvents.set(name,callback);
    const handle = { remove:async () => { removedListeners++; nativeEvents.delete(name); } };
    if (lateNative) { const result = deferred(); pendingListeners.push(() => result.resolve(handle)); return result.promise; }
    return Promise.resolve(handle);
  };
  const supabase = {
    channel(topic,config) {
      const channel = { topic,config,events:[],on(kind,filter,callback) { this.events.push({ kind,filter,callback }); return this; },
        subscribe(callback) { subscribeCallback = callback; return this; } };
      channels.push(channel);
      return channel;
    },
    removeChannel:async () => { removedChannels++; },
  };
  const modules = {
    react:{ useEffect:fn => { effect = fn; },useEffectEvent:fn => fn },
    '@capacitor/core':{ Capacitor:{ isNativePlatform:() => native } },
    '@capacitor/app':{ App:{ addListener } },
    '@capacitor/push-notifications':{ PushNotifications:{ addListener } },
    '@/lib/supabase/client':{ supabase },
    '@/lib/utils/refresh-queue':{ createRefreshQueue },
  };
  const exports = {};
  vm.runInNewContext(hookSource,{ exports,require:name => {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  },window:windowSurface,document:documentSurface,navigator:navigatorSurface,AbortController });
  exports.useLiveRefresh(refresh,options);
  cleanup = effect();
  return { channels,timers,nativeEvents,pendingListeners,window:windowSurface,document:documentSurface,navigator:navigatorSurface,
    cleanup:() => cleanup?.(),connected:() => subscribeCallback?.('SUBSCRIBED'),
    stats:() => ({ removedChannels,removedListeners }) };
}

test('active delivery refreshes on order events and polling, then stops after unmount',async () => {
  let serverOrder = { id:'order-1',status:'cooking' };
  const observed = [];
  const fixture = liveRefreshFixture(async signal => { if (!signal.aborted) observed.push(serverOrder); },{
    key:'active-driver-1',table:'orders',filter:'driver_id=eq.driver-1',
  });
  fixture.connected();
  await flush();
  assert.equal(observed.at(-1).status,'cooking');
  assert.equal(fixture.channels[0].events[0].filter.filter,'driver_id=eq.driver-1');
  serverOrder = { id:'order-1',status:'ready' };
  fixture.channels[0].events[0].callback();
  await flush();
  assert.equal(observed.at(-1).status,'ready');
  serverOrder = null; // cancellation/reassignment may no longer pass the old driver's RLS
  for (const tick of fixture.timers.values()) tick();
  await flush();
  assert.equal(observed.at(-1),null);
  fixture.cleanup();
  const before = observed.length;
  fixture.channels[0].events[0].callback();
  await flush();
  assert.equal(observed.length,before);
  assert.equal(fixture.timers.size,0);
  assert.equal(fixture.stats().removedChannels,1);
});
test('private wallet/profile signals and resume events revalidate without background polling',async () => {
  let calls = 0;
  const fixture = liveRefreshFixture(async () => { calls++; },{ key:'wallet-driver',privateTopic:'driver-wallet-user' },{ native:true });
  await flush();
  assert.equal(fixture.channels[0].topic,'driver-wallet-user');
  assert.equal(fixture.channels[0].config.config.private,true);
  fixture.document.visibilityState = 'hidden';
  for (const tick of fixture.timers.values()) tick();
  await flush();
  assert.equal(calls,1);
  fixture.document.visibilityState = 'visible';
  fixture.document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.equal(calls,2);
  fixture.channels[0].events[0].callback();
  await flush();
  assert.equal(calls,3);
  fixture.nativeEvents.get('appStateChange')({ isActive:false });
  for (const tick of fixture.timers.values()) tick();
  await flush();
  assert.equal(calls,3);
  fixture.nativeEvents.get('appStateChange')({ isActive:true });
  await flush();
  assert.equal(calls,4);
  fixture.navigator.onLine = false;
  for (const tick of fixture.timers.values()) tick();
  await flush();
  assert.equal(calls,4);
  fixture.navigator.onLine = true;
  fixture.window.dispatchEvent(new Event('online'));
  await flush();
  assert.equal(calls,5);
  fixture.cleanup();
  await flush();
  assert.equal(fixture.stats().removedListeners,2);
});
test('late native listener registrations are removed once and cancelled work receives an abort signal',async () => {
  let calls = 0;
  const fixture = liveRefreshFixture(async () => { calls++; },{ key:'profile',privateTopic:'driver-state-user' },{ native:true,lateNative:true });
  fixture.cleanup();
  for (const resolve of fixture.pendingListeners) resolve();
  await flush();
  assert.equal(calls,0);
  assert.equal(fixture.stats().removedListeners,2);

  let signal;
  const pending = deferred();
  const second = liveRefreshFixture(async current => { signal = current; await pending.promise; },{ key:'active' });
  await flush();
  second.cleanup();
  assert.equal(signal.aborted,true);
  pending.resolve();
  await flush();
});
