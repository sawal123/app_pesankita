// Supabase Edge Function: send-push-notification
// Mengirim Push Notification via Firebase Cloud Messaging (FCM HTTP v1)
// Dipanggil oleh trigger PostgreSQL (pg_net) saat order dibuat / berubah status / ditugaskan.

// @deno-types="npm:@types/web-push@3.6.4"
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

interface OrderEventPayload {
  event: "order_created" | "order_updated" | "offer_created";
  order_id: string;
  order_code: string;
  status: string;
  old_status: string | null;
  branch_id: string | null;
  customer_id: string;
  driver_id: string | null;
  old_driver_id: string | null;
}

interface PushTarget {
  userIds: string[];
  title: string;
  body: string;
  route: string;
  urgent?: boolean;
}

function base64UrlEncode(data: Uint8Array | string): string {
  const bytes = typeof data === "string"
    ? new TextEncoder().encode(data)
    : data;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(
    /=+$/,
    "",
  );
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getGoogleAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );

  const keyData = pemToArrayBuffer(sa.private_key);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyData,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signingInput = new TextEncoder().encode(`${header}.${claim}`);
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    signingInput,
  );
  const jwt = `${header}.${claim}.${
    base64UrlEncode(new Uint8Array(signature))
  }`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`OAuth token error (${tokenRes.status}): ${errText}`);
  }

  const tokenJson = (await tokenRes.json()) as { access_token: string };
  return tokenJson.access_token;
}

async function sendFcmMessage(
  projectId: string,
  accessToken: string,
  deviceToken: string,
  title: string,
  body: string,
  route: string,
  orderId: string,
  urgent = false,
  ttlSeconds = 1800,
): Promise<{ ok: boolean; unregistered?: boolean; error?: string }> {
  // Untuk notifikasi mendesak (Warung & Driver): kirim data-only high priority
  // agar Android selalu memanggil KitaPesanMessagingService.onMessageReceived()
  // dan memutar dering jalur ALARM walau HP dalam mode senyap/background.
  const messagePayload = urgent
    ? {
      token: deviceToken,
      data: {
        title,
        body,
        route,
        order_id: orderId,
        urgent: "true",
      },
      android: {
        priority: "high",
        ttl: `${ttlSeconds}s`,
        collapse_key: orderId,
      },
    }
    : {
      token: deviceToken,
      notification: { title, body },
      data: {
        route,
        order_id: orderId,
        urgent: "false",
      },
      android: {
        priority: "high",
        ttl: `${ttlSeconds}s`,
        collapse_key: orderId,
        notification: {
          channel_id: "orders",
          sound: "default",
          default_vibrate_timings: true,
        },
      },
    };

  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: messagePayload,
      }),
      signal: AbortSignal.timeout(10000),
    },
  );

  if (res.ok) return { ok: true };

  const errText = await res.text();
  const unregistered = errText.includes("UNREGISTERED");
  return { ok: false, unregistered, error: errText };
}

interface PushJob {
  id: string;
  lease_token: string;
  expires_at: string;
  payload: OrderEventPayload & {
    event: "order_created" | "order_updated" | "offer_created";
    offer_id?: string;
    offered_at?: string;
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  const secret = Deno.env.get("PUSH_WEBHOOK_SECRET");
  if (!secret || req.headers.get("x-push-secret") !== secret) {
    return new Response("Unauthorized", { status: 401 });
  }
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );
  let job: PushJob | null = null;
  try {
    const { job_id } = await req.json() as { job_id?: string };
    if (!job_id || !/^[0-9a-f-]{36}$/i.test(job_id)) {
      return new Response("Invalid job", { status: 400 });
    }
    const claimed = await supabase.rpc("claim_push_job", { p_job_id: job_id });
    if (claimed.error) throw claimed.error;
    if (!claimed.data?.id) {
      return Response.json({ skipped: true }, { status: 202 });
    }
    job = claimed.data as PushJob;
    const payload = job.payload;
    const targets: PushTarget[] = [];
    const orderResult = await supabase.from("orders").select(
      "id,order_code,status,customer_id,branch_id,driver_id",
    ).eq("id", payload.order_id).maybeSingle();
    if (orderResult.error) throw orderResult.error;
    const order = orderResult.data;
    if (!order) throw new Error("Order not found");
    if (payload.event === "offer_created") {
      const offered = await supabase.from("order_offers").select(
        "id,status,offered_at,expires_at,driver_id,order_id",
      ).eq("id", payload.offer_id).maybeSingle();
      if (offered.error) throw offered.error;
      const offer = offered.data;
      if (
        offer?.status === "offered" && offer.order_id === order.id &&
        !order.driver_id &&
        ["cooking", "ready"].includes(order.status) &&
        Date.parse(offer.expires_at) > Date.now() &&
        Date.parse(offer.offered_at) === Date.parse(payload.offered_at ?? "")
      ) {
        const driver = await supabase.from("drivers").select("user_id").eq(
          "id",
          offer.driver_id,
        ).eq("status", "active").eq("is_online", true).maybeSingle();
        if (driver.error) throw driver.error;
        if (driver.data) {
          targets.push({
            userIds: [driver.data.user_id],
            title: "Tawaran Pengantaran Baru",
            body:
              `Pesanan ${order.order_code} ditawarkan khusus untuk Anda. Segera beri jawaban.`,
            route: "/driver",
            urgent: true,
          });
        }
      }
    } else if (
      payload.event === "order_created" && order.status === "pending" &&
      order.branch_id
    ) {
      const branch = await supabase.from("merchant_branches").select(
        "merchants(owner_id)",
      ).eq("id", order.branch_id).maybeSingle();
      if (branch.error) throw branch.error;
      const merchant = Array.isArray(branch.data?.merchants)
        ? branch.data.merchants[0]
        : branch.data?.merchants;
      const owner = (merchant as { owner_id?: string } | null)?.owner_id;
      if (owner) {
        targets.push({
          userIds: [owner],
          title: "Pesanan Baru Masuk!",
          body: `Pesanan ${order.order_code} menunggu konfirmasi warung.`,
          route: "/merchant",
          urgent: true,
        });
      }
    } else if (payload.event === "order_updated") {
      if (
        order.driver_id && order.driver_id === payload.driver_id &&
        payload.driver_id !== payload.old_driver_id &&
        !["completed", "cancelled"].includes(order.status)
      ) {
        targets.push({
          userIds: [order.customer_id],
          title: "Driver Ditemukan!",
          body: `Driver sedang menuju warung untuk ${order.order_code}.`,
          route: `/orders/detail?id=${order.id}`,
        });
        const driver = await supabase.from("drivers").select("user_id").eq(
          "id",
          order.driver_id,
        ).maybeSingle();
        if (driver.error) throw driver.error;
        if (driver.data) {
          targets.push({
            userIds: [driver.data.user_id],
            title: "Pesanan Ditugaskan ke Anda",
            body: `Segera proses pesanan ${order.order_code}.`,
            route: "/driver/active",
            urgent: true,
          });
        }
      }
      if (
        payload.status !== payload.old_status && order.status === payload.status
      ) {
        const labels: Record<string, string> = {
          cooking: "Pesanan Sedang Dimasak",
          ready: "Pesanan Siap Diambil Driver",
          delivering: "Pesanan Sedang Diantar",
          completed: "Pesanan Selesai",
          cancelled: "Pesanan Dibatalkan",
        };
        if (labels[order.status]) {
          targets.push({
            userIds: [order.customer_id],
            title: labels[order.status],
            body: `Kabar terbaru untuk pesanan ${order.order_code}.`,
            route: `/orders/detail?id=${order.id}`,
          });
        }
      }
    }
    const userIds = [...new Set(targets.flatMap((t) => t.userIds))];
    const activeProfiles = userIds.length
      ? await supabase.from("profiles").select("id").in("id", userIds).eq(
        "is_blocked",
        false,
      ).is("deleted_at", null)
      : { data: [], error: null };
    if (activeProfiles.error) throw activeProfiles.error;
    const active = new Set((activeProfiles.data ?? []).map((p) => p.id));
    const [native, web] = active.size
      ? await Promise.all([
        supabase.from("device_tokens").select("user_id,token").in("user_id", [
          ...active,
        ]),
        supabase.from("web_push_subscriptions").select(
          "id,user_id,endpoint,p256dh,auth_key",
        ).in("user_id", [...active]),
      ])
      : [{ data: [], error: null }, { data: [], error: null }];
    if (native.error) throw native.error;
    if (web.error) throw web.error;
    const errors: string[] = [];
    const nativeRows = native.data ?? [];
    const webRows = web.data ?? [];
    let account: ServiceAccount | undefined;
    let accessToken = "";
    if (nativeRows.length) {
      try {
        account = JSON.parse(
          Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON") ?? "",
        ) as ServiceAccount;
        accessToken = await getGoogleAccessToken(account);
      } catch {
        errors.push("Konfigurasi/koneksi FCM belum tersedia.");
      }
    }
    const vapid = {
      subject: Deno.env.get("WEB_PUSH_VAPID_SUBJECT") ?? "",
      publicKey: Deno.env.get("WEB_PUSH_VAPID_PUBLIC_KEY") ?? "",
      privateKey: Deno.env.get("WEB_PUSH_VAPID_PRIVATE_KEY") ?? "",
    };
    let sent = 0;
    const ttl = Math.min(
      1800,
      Math.max(0, Math.floor((Date.parse(job.expires_at) - Date.now()) / 1000)),
    );
    for (const target of targets) {
      if (ttl <= 0) break;
      for (
        const token of nativeRows.filter((t) =>
          target.userIds.includes(t.user_id)
        )
      ) {
        if (!account || !accessToken) continue;
        try {
          const result = await sendFcmMessage(
            account.project_id,
            accessToken,
            token.token,
            target.title,
            target.body,
            target.route,
            order.id,
            target.urgent,
            ttl,
          );
          if (result.ok) sent++;
          else if (result.unregistered) {
            const removed = await supabase.from("device_tokens").delete().eq(
              "token",
              token.token,
            );
            if (removed.error) throw removed.error;
          } else errors.push("FCM mengembalikan kegagalan sementara.");
        } catch {
          errors.push("Koneksi FCM gagal.");
        }
      }
      for (
        const subscription of webRows.filter((t) =>
          target.userIds.includes(t.user_id)
        )
      ) {
        try {
          // Allowlist yang sama dengan RPC: endpoint user tidak boleh menjadi SSRF.
          const endpoint = new URL(subscription.endpoint);
          if (
            endpoint.protocol !== "https:" || endpoint.port ||
            endpoint.username || endpoint.password ||
            !/^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com|web\.push\.apple\.com)$/
              .test(endpoint.hostname)
          ) throw new Error("Endpoint tidak valid");
          const details = webpush.generateRequestDetails(
            {
              endpoint: subscription.endpoint,
              keys: {
                p256dh: subscription.p256dh,
                auth: subscription.auth_key,
              },
            },
            JSON.stringify({
              title: target.title,
              body: target.body,
              route: target.route,
              urgent: target.urgent,
              tag: job.id,
              expires_at: job.expires_at,
            }),
            { vapidDetails: vapid, TTL: ttl, urgency: "high" },
          );
          const result = await fetch(details.endpoint, {
            method: "POST",
            headers: details.headers,
            body: new Uint8Array(details.body ?? []),
            redirect: "error",
            signal: AbortSignal.timeout(10000),
          });
          if (result.ok) sent++;
          else if (result.status === 404 || result.status === 410) {
            const removed = await supabase.from("web_push_subscriptions")
              .delete().eq("id", subscription.id);
            if (removed.error) throw removed.error;
          } else {errors.push(
              "Layanan Web Push belum berhasil menerima notifikasi.",
            );}
        } catch {
          errors.push("Pengiriman Web Push gagal.");
        }
      }
    }
    const finished = await supabase.rpc("finish_push_job", {
      p_job_id: job.id,
      p_lease_token: job.lease_token,
      p_error: errors.length ? errors.join(" ") : null,
    });
    if (finished.error) throw finished.error;
    return Response.json({ sent, retry: errors.length > 0 }, {
      status: errors.length ? 503 : 200,
    });
  } catch (err) {
    console.error("Push job failed:", job?.id, err);
    if (job) {
      await supabase.rpc("finish_push_job", {
        p_job_id: job.id,
        p_lease_token: job.lease_token,
        p_error: "Pengiriman belum berhasil. Akan dicoba kembali.",
      });
    }
    return new Response("Pengiriman tertunda", { status: 503 });
  }
});
