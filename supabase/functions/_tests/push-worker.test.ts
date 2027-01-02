import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
// @deno-types="npm:@types/web-push@3.6.4"
import webpush from "npm:web-push@3.6.7";

const JOB = "10000000-0000-4000-8000-000000000001";
const OFFER = "20000000-0000-4000-8000-000000000001";
const ORDER = "30000000-0000-4000-8000-000000000001";
const DRIVER = "40000000-0000-4000-8000-000000000001";
const USER = "50000000-0000-4000-8000-000000000001";
const now = new Date().toISOString();
Deno.env.set("SUPABASE_URL", "https://db.example.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-test");
Deno.env.set("PUSH_WEBHOOK_SECRET", "secret-test");
let handler: (req: Request) => Promise<Response>;
const originalServe = Deno.serve;
Deno.serve = ((fn: typeof handler) => {
  handler = fn;
}) as typeof Deno.serve;
await import("../send-push-notification/index.ts");
Deno.serve = originalServe;

function request(secret = "secret-test") {
  return new Request("https://edge.example.test", {
    method: "POST",
    headers: { "x-push-secret": secret },
    body: JSON.stringify({ job_id: JOB }),
  });
}

function mock(
  { expired = false, webStatus = null as number | null, invalidOffer = false } =
    {},
) {
  const calls: Array<{ url: URL; body: Record<string, unknown> | null }> = [];
  const keys = webpush.generateVAPIDKeys();
  Deno.env.set("WEB_PUSH_VAPID_SUBJECT", "mailto:ops@example.test");
  Deno.env.set("WEB_PUSH_VAPID_PUBLIC_KEY", keys.publicKey);
  Deno.env.set("WEB_PUSH_VAPID_PRIVATE_KEY", keys.privateKey);
  const subscriber = createECDH("prime256v1");
  subscriber.generateKeys();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const body = init?.body && typeof init.body === "string"
      ? JSON.parse(init.body)
      : null;
    calls.push({ url, body });
    if (url.hostname === "fcm.googleapis.com") {
      return new Response(null, { status: webStatus ?? 201 });
    }
    if (url.pathname.endsWith("/rpc/claim_push_job")) {
      return Response.json({
        id: JOB,
        lease_token: JOB,
        expires_at: new Date(Date.now() + 60000).toISOString(),
        payload: {
          event: "offer_created",
          order_id: ORDER,
          driver_id: DRIVER,
          offer_id: OFFER,
          offered_at: now,
        },
      });
    }
    if (url.pathname.endsWith("/rpc/finish_push_job")) {
      return Response.json(null);
    }
    if (url.pathname.endsWith("/orders")) {
      return Response.json([{
        id: ORDER,
        order_code: "TEST",
        status: "cooking",
        driver_id: null,
        customer_id: USER,
      }]);
    }
    if (url.pathname.endsWith("/order_offers")) {
      return Response.json([{
        id: OFFER,
        order_id: ORDER,
        driver_id: DRIVER,
        status: invalidOffer ? "accepted" : "offered",
        offered_at: now,
        expires_at: new Date(Date.now() + (expired ? -60000 : 60000))
          .toISOString(),
      }]);
    }
    if (url.pathname.endsWith("/drivers")) {
      return Response.json([{ user_id: USER }]);
    }
    if (url.pathname.endsWith("/profiles")) {
      return Response.json([{ id: USER }]);
    }
    if (url.pathname.endsWith("/device_tokens")) return Response.json([]);
    if (
      url.pathname.endsWith("/web_push_subscriptions") &&
      init?.method === "DELETE"
    ) return new Response(null, { status: 204 });
    if (url.pathname.endsWith("/web_push_subscriptions")) {
      return Response.json(
        webStatus === null ? [] : [{
          id: JOB,
          user_id: USER,
          endpoint: "https://fcm.googleapis.com/fcm/send/test",
          p256dh: subscriber.getPublicKey().toString("base64url"),
          auth_key: randomBytes(16).toString("base64url"),
        }],
      );
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  return {
    calls,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

Deno.test("push worker rejects callers without the internal secret", async () => {
  assert.equal((await handler(request("wrong"))).status, 401);
});
Deno.test("each exclusive offer targets only its assigned driver", async () => {
  const state = mock();
  try {
    assert.equal((await handler(request())).status, 200);
    const driverQuery = state.calls.find((c) =>
      c.url.pathname.endsWith("/drivers")
    );
    assert.equal(driverQuery?.url.searchParams.get("id"), `eq.${DRIVER}`);
    assert.equal(state.calls.some((c) => c.body?.p_error), false);
  } finally {
    state.restore();
  }
});
Deno.test("expired or already accepted offers never produce notifications", async () => {
  for (const options of [{ expired: true }, { invalidOffer: true }]) {
    const state = mock(options);
    try {
      assert.equal((await handler(request())).status, 200);
      assert.equal(
        state.calls.some((c) => c.url.pathname.endsWith("/drivers")),
        false,
      );
    } finally {
      state.restore();
    }
  }
});
Deno.test("Web Push is encrypted and delivered through the existing durable job", async () => {
  const state = mock({ webStatus: 201 });
  try {
    const response = await handler(request());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).sent, 1);
    assert.ok(state.calls.some((c) => c.url.hostname === "fcm.googleapis.com"));
  } finally {
    state.restore();
  }
});
Deno.test("temporary push failures request retry; expired subscriptions are removed", async () => {
  for (const status of [503, 410]) {
    const state = mock({ webStatus: status });
    try {
      const response = await handler(request());
      assert.equal(response.status, status === 503 ? 503 : 200);
      const ack = state.calls.find((c) =>
        c.url.pathname.endsWith("/rpc/finish_push_job")
      );
      assert.equal(Boolean(ack?.body?.p_error), status === 503);
      if (status === 410) {
        assert.ok(
          state.calls.some((c) => c.url.searchParams.get("id") === `eq.${JOB}`),
        );
      }
    } finally {
      state.restore();
    }
  }
});
