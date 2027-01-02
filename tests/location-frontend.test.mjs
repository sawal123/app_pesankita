import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import {
  validCoordinates,
  freshLocation,
  createLocationRequests,
  MAP_ATTRIBUTION,
  MAP_TILE_URL,
} from "../src/lib/utils/location.ts";
import { haversineKm } from "../src/lib/utils/distance.ts";

const source = async (path) =>
  ts.transpileModule(await readFile(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
const pickerSource = await source("../src/components/maps/MapPicker.tsx");
const trackerSource = await source("../src/components/maps/OrderTracker.tsx");
const geocodeSource = await source("../supabase/functions/geocode/index.ts");
const nativeSource = await source(
  "../supabase/functions/driver-location/index.ts",
);
const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};

test("location validators reject nonfinite/range errors, retain valid zeroes, and expire inaccurate samples", () => {
  for (const [lat, lng] of [
    [91, 0],
    [0, -181],
    [NaN, 0],
    [Infinity, 0],
    [null, 0],
    ["1", 2],
  ])
    assert.equal(validCoordinates(lat, lng), false);
  assert.equal(validCoordinates(0, 0), true);
  const fix = { lat: 0, lng: 0, accuracy: 10, timestamp: 100000 };
  assert.equal(freshLocation(fix, 30000, 100, 120000), true);
  assert.equal(freshLocation(fix, 30000, 100, 140000), false);
  assert.equal(
    freshLocation({ ...fix, accuracy: 101 }, 30000, 100, 120000),
    false,
  );
  assert.equal(
    freshLocation({ ...fix, timestamp: 200000 }, 30000, 100, 120000),
    false,
  );
});
test("40 metre completion distance is preserved; rounding is only for display", () => {
  const metres = haversineKm(-6.2, 106.8, -6.19964, 106.8) * 1000;
  assert.ok(metres > 39 && metres < 41);
  assert.ok(metres > 20);
  assert.equal(haversineKm(0, 0, 0, 0), 0);
  assert.ok(Number.isFinite(haversineKm(0, 0, 0, 180)));
});
test("location requests abort previous intents and make late responses ineligible", () => {
  const requests = createLocationRequests();
  const first = requests.begin();
  const second = requests.begin();
  assert.equal(first.signal.aborted, true);
  assert.equal(first.current(), false);
  assert.equal(second.current(), true);
  requests.cancel();
  assert.equal(second.current(), false);
});

function reactFixture() {
  const cells = [],
    effects = [];
  let index = 0;
  return {
    effects,
    reset() {
      index = 0;
      effects.length = 0;
    },
    react: {
      useRef(initial) {
        const i = index++;
        return (cells[i] ??= { current: initial });
      },
      useState(initial) {
        const i = index++;
        if (!(i in cells))
          cells[i] = typeof initial === "function" ? initial() : initial;
        return [
          cells[i],
          (v) => {
            cells[i] = typeof v === "function" ? v(cells[i]) : v;
          },
        ];
      },
      useEffect(fn) {
        effects.push(fn);
      },
    },
  };
}
const jsx = {
  jsx: (type, props, key) => ({ type, props, key }),
  jsxs: (type, props, key) => ({ type, props, key }),
};
function mapSurface() {
  const events = {},
    state = { popups: [], lines: [], attribution: null, markers: [] };
  const map = {
    on(name, fn) {
      events[name] = fn;
    },
    remove() {},
    invalidateSize() {},
    setView() {},
    fitBounds() {},
  };
  const leaflet = {
    map: () => map,
    divIcon: (o) => o,
    tileLayer(url, options) {
      state.attribution = options.attribution;
      state.tileUrl = url;
      return { addTo() {} };
    },
    marker(coords) {
      const marker = {
        coords,
        on() {
          return this;
        },
        addTo() {
          state.markers.push(marker);
          return this;
        },
        setLatLng(value) {
          this.coords = value;
          return this;
        },
        getLatLng() {
          return { lat: this.coords[0], lng: this.coords[1] };
        },
        bindPopup(label) {
          state.popups.push(label);
          return this;
        },
        remove() {},
      };
      return marker;
    },
    polyline(coords, options) {
      state.lines.push({ coords, options });
      return {
        addTo() {
          return this;
        },
        remove() {},
      };
    },
  };
  return { events, state, leaflet };
}
function loadComponent(code, modules, globals = {}) {
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: (name) => {
      if (!(name in modules)) throw Error(`Unknown module ${name}`);
      return modules[name];
    },
    AbortController,
    process: { env: {} },
    setTimeout: () => 1,
    clearTimeout() {},
    ...globals,
  });
  return exports;
}
test("MapPicker preserves the newest pin and ignores reverse-geocode completion after unmount", async () => {
  const hooks = reactFixture(),
    surface = mapSurface(),
    changes = [],
    pending = [];
  const react = {
    ...hooks.react,
    useRef(initial) {
      const ref = hooks.react.useRef(initial);
      if (initial === null && !react.container) {
        ref.current = {};
        react.container = true;
      }
      return ref;
    },
  };
  const component = loadComponent(pickerSource, {
    react,
    "react/jsx-runtime": jsx,
    "lucide-react": {},
    "leaflet/dist/leaflet.css": {},
    leaflet: { default: surface.leaflet },
    "@/lib/utils/location": {
      validCoordinates,
      createLocationRequests,
      MAP_ATTRIBUTION,
      MAP_TILE_URL,
    },
    "@/lib/supabase/client": {
      supabase: {
        functions: {
          invoke: () => new Promise((resolve) => pending.push(resolve)),
        },
      },
    },
  });
  component.MapPicker({
    lat: 0,
    lng: 0,
    address: "Initial",
    onChange: (value) => changes.push(value),
  });
  const cleanups = hooks.effects.map((effect) => effect());
  await flush();
  surface.events.click({ latlng: { lat: 1, lng: 2 } });
  surface.events.click({ latlng: { lat: 3, lng: 4 } });
  pending[1]({ data: { address: "Newest point" }, error: null });
  await flush();
  pending[0]({ data: { address: "Old point" }, error: null });
  await flush();
  assert.equal(changes.at(-1).lat, 3);
  assert.equal(changes.at(-1).address, "Newest point");
  surface.events.click({ latlng: { lat: 5, lng: 6 } });
  const count = changes.length;
  for (const cleanup of cleanups) if (typeof cleanup === "function") cleanup();
  pending[2]({ data: { address: "Unmounted point" }, error: null });
  await flush();
  assert.equal(changes.length, count);
  assert.equal(
    surface.state.tileUrl,
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  );
});
test("OrderTracker renders merchant popup as text, displays attribution, and draws the first route once Leaflet is ready", async () => {
  const hooks = reactFixture(),
    surface = mapSurface();
  let containerSet = false;
  const timers = new Map();
  const react = {
    ...hooks.react,
    useRef(initial) {
      const ref = hooks.react.useRef(initial);
      if (initial === null && !containerSet) {
        ref.current = {};
        containerSet = true;
      }
      return ref;
    },
  };
  const component = loadComponent(
    trackerSource,
    {
      react,
      "react/jsx-runtime": jsx,
      "lucide-react": {},
      "leaflet/dist/leaflet.css": {},
      leaflet: { default: surface.leaflet },
      "@/lib/utils/location": {
        validCoordinates,
        freshLocation,
        MAP_ATTRIBUTION,
        MAP_TILE_URL,
      },
      "@/lib/utils/distance": { haversineKm },
      "@/lib/store/use-live-refresh": { useLiveRefresh() {} },
      "@/lib/supabase/queries/customer": {
        getOrderDriverLocation: async () => null,
      },
    },
    {
      document: {
        createElement: () => ({ textContent: "", style: { cssText: "" } }),
        visibilityState: "visible",
      },
      window: {
        setInterval(fn) {
          timers.set(1, fn);
          return 1;
        },
        clearInterval(id) {
          timers.delete(id);
        },
        addEventListener() {},
        removeEventListener() {},
      },
      fetch: async () => {
        throw Error("routing offline");
      },
      Date,
    },
  );
  const props = {
    orderId: "order",
    status: "pending",
    driverId: null,
    pickupLat: -6.2,
    pickupLng: 106.8,
    pickupLabel: "<img onerror=attack()>",
    dropoffLat: -6.201,
    dropoffLng: 106.801,
    dropoffLabel: "Tujuan",
  };
  component.OrderTracker(props);
  const cleanups = hooks.effects.map((effect) => effect());
  await flush();
  assert.equal(surface.state.popups[0].textContent, "<img onerror=attack()>");
  assert.ok(!("innerHTML" in surface.state.popups[0]));
  assert.ok(surface.state.attribution.includes("OpenStreetMap"));
  hooks.reset();
  component.OrderTracker(props);
  // The route effect runs again when async initialization increments mapVersion.
  hooks.effects.at(-1)();
  await flush();
  assert.ok(surface.state.lines.length > 0);
  assert.deepEqual(
    JSON.parse(JSON.stringify(surface.state.lines.at(-1).coords)),
    [
      [-6.2, 106.8],
      [-6.201, 106.801],
    ],
  );
  for (const cleanup of cleanups) if (typeof cleanup === "function") cleanup();
  assert.equal(timers.size, 0);
});

function geocodeFixture({
  quota = true,
  googleQuota = true,
  photonHouse = true,
} = {}) {
  let handler;
  const calls = [],
    cache = new Map();
  vm.runInNewContext(geocodeSource, {
    exports: {},
    URLSearchParams,
    AbortSignal,
    Request,
    Response,
    Deno: {
      env: {
        get: (name) =>
          ({
            SUPABASE_URL: "https://db.test",
            SUPABASE_SERVICE_ROLE_KEY: "service-test",
            GOOGLE_MAPS_API_KEY: "google-test",
          })[name],
      },
      serve: (fn) => {
        handler = fn;
      },
    },
    fetch: async (raw, init = {}) => {
      const url = new URL(raw);
      calls.push({ url, init });
      if (url.pathname === "/auth/v1/user")
        return init.headers.Authorization === "Bearer user"
          ? Response.json({ id: "user" })
          : Response.json({ error: "invalid" }, { status: 401 });
      if (url.pathname.endsWith("/reserve_geocode_request"))
        return Response.json(
          JSON.parse(init.body).p_kind === "google" ? googleQuota : quota,
        );
      if (url.hostname === "photon.komoot.io")
        return Response.json({
          features: [
            {
              geometry: {
                coordinates: [
                  Number(url.searchParams.get("lon")),
                  Number(url.searchParams.get("lat")),
                ],
              },
              properties: {
                name: "Jalan Mawar",
                street: "Jalan Mawar",
                ...(photonHouse ? { housenumber: "1" } : {}),
                country: "Indonesia",
              },
            },
          ],
        });
      if (url.hostname === "geocode.googleapis.com")
        return Response.json({
          results: [
            {
              location: { latitude: -6.2, longitude: 106.8 },
              formattedAddress: "Jalan Mawar No 1",
              granularity: "ROOFTOP",
            },
          ],
        });
      if (init.method === "POST") {
        const body = JSON.parse(init.body);
        cache.set(body.query_key, body);
        return new Response(null, { status: 201 });
      }
      assert.ok(url.searchParams.has("created_at"));
      const key = url.searchParams.get("query_key")?.replace(/^eq\./, "");
      return Response.json(cache.has(key) ? [cache.get(key)] : []);
    },
  });
  return {
    calls,
    request: (body, token = "user") =>
      handler(
        new Request("https://edge.test/geocode", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify(body),
        }),
      ),
  };
}
test("geocode rejects unauthenticated and malformed requests before contacting providers", async () => {
  const fixture = geocodeFixture();
  assert.equal(
    (await fixture.request({ query: "Jalan Mawar" }, "bad")).status,
    401,
  );
  assert.equal(
    (await fixture.request({ query: "Jalan Mawar", lat: 1000, lng: 0 })).status,
    400,
  );
  assert.equal(
    (await fixture.request({ query: { invalid: true } })).status,
    400,
  );
  assert.equal(
    fixture.calls.filter((c) => c.url.hostname === "photon.komoot.io").length,
    0,
  );
});
test("geocode cache keys distinguish location bias and repeat requests use the scoped cache", async () => {
  const fixture = geocodeFixture();
  const a = await (
    await fixture.request({ query: "Jalan Mawar No 1", lat: -6.2, lng: 106.8 })
  ).json();
  const b = await (
    await fixture.request({ query: "Jalan Mawar No 1", lat: 3.59, lng: 98.67 })
  ).json();
  const repeat = await (
    await fixture.request({ query: "Jalan Mawar No 1", lat: 3.59, lng: 98.67 })
  ).json();
  assert.notEqual(a.lat, b.lat);
  assert.equal(b.lat, 3.59);
  assert.equal(repeat.cached, true);
  assert.equal(
    fixture.calls.filter((c) => c.url.hostname === "photon.komoot.io").length,
    2,
  );
});
test("geocode quotas fail closed, including Google budget, while manual pin reverse lookup preserves the chosen point", async () => {
  const limited = geocodeFixture({ quota: false });
  assert.equal((await limited.request({ query: "Jalan Mawar" })).status, 429);
  assert.equal(
    limited.calls.filter((c) => c.url.hostname === "photon.komoot.io").length,
    0,
  );
  const google = geocodeFixture({ googleQuota: false, photonHouse: false });
  assert.equal(
    (await google.request({ query: "Jalan Mawar No 1", lat: -6.2, lng: 106.8 }))
      .status,
    200,
  );
  assert.equal(
    google.calls.filter((c) => c.url.hostname === "geocode.googleapis.com")
      .length,
    0,
  );
  const result = await (
    await google.request({ mode: "reverse", lat: -6.201, lng: 106.801 })
  ).json();
  assert.equal(result.lat, -6.201);
  assert.equal(result.lng, 106.801);
});
test("native GPS endpoint validates its limited token and forwards only allowlisted GPS fields", async () => {
  let handler;
  const forwarded = [];
  vm.runInNewContext(nativeSource, {
    exports: {},
    Request,
    Response,
    AbortSignal,
    Deno: {
      env: {
        get: (name) =>
          ({
            SUPABASE_URL: "https://db.test",
            SUPABASE_SERVICE_ROLE_KEY: "service-test",
          })[name],
      },
      serve: (fn) => {
        handler = fn;
      },
    },
    fetch: async (url, options) => {
      forwarded.push({ url, body: JSON.parse(options.body) });
      return new Response(null, { status: 200 });
    },
  });
  const request = (body, token = "a".repeat(72)) =>
    handler(
      new Request("https://edge.test/driver-location", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }),
    );
  assert.equal((await request({}, "bad")).status, 401);
  assert.equal(
    (
      await request({
        p_lat: 1000,
        p_lng: 0,
        p_accuracy_m: 10,
        p_observed_at: new Date().toISOString(),
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request({
        p_lat: -6.2,
        p_lng: 106.8,
        p_accuracy_m: 10,
        p_observed_at: new Date().toISOString(),
        p_driver_id: "other",
        wallet_balance: 1000000,
      })
    ).status,
    200,
  );
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].body.p_driver_id, undefined);
  assert.equal(forwarded[0].body.wallet_balance, undefined);
});
