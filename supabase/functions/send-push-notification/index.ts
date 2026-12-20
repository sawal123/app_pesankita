// Supabase Edge Function: send-push-notification
// Mengirim Push Notification via Firebase Cloud Messaging (FCM HTTP v1)
// Dipanggil oleh trigger PostgreSQL (pg_net) saat order dibuat / berubah status / ditugaskan.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

interface OrderEventPayload {
  event: "order_created" | "order_updated";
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
  const bytes =
    typeof data === "string" ? new TextEncoder().encode(data) : data;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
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
    })
  );

  const keyData = pemToArrayBuffer(sa.private_key);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyData,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signingInput = new TextEncoder().encode(`${header}.${claim}`);
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    signingInput
  );
  const jwt = `${header}.${claim}.${base64UrlEncode(new Uint8Array(signature))}`;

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
  urgent = false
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
    }
  );

  if (res.ok) return { ok: true };

  const errText = await res.text();
  const unregistered =
    res.status === 404 ||
    errText.includes("UNREGISTERED") ||
    errText.includes("INVALID_ARGUMENT");
  return { ok: false, unregistered, error: errText };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const expectedSecret = Deno.env.get("PUSH_WEBHOOK_SECRET") ?? "";
  const providedSecret = req.headers.get("x-push-secret") ?? "";
  if (!expectedSecret || providedSecret !== expectedSecret) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const rawSa = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON") ?? "";
  if (!rawSa) {
    return new Response(
      JSON.stringify({ error: "FIREBASE_SERVICE_ACCOUNT_JSON belum disetel" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  let serviceAccount: ServiceAccount;
  try {
    serviceAccount = JSON.parse(rawSa) as ServiceAccount;
  } catch {
    return new Response(
      JSON.stringify({ error: "FIREBASE_SERVICE_ACCOUNT_JSON bukan JSON valid" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  const payload = (await req.json()) as OrderEventPayload;
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  );

  const targets: PushTarget[] = [];

  // 1. Order baru masuk -> Notifikasi ke Pemilik Warung
  if (payload.event === "order_created" && payload.branch_id) {
    const { data: branch } = await supabase
      .from("merchant_branches")
      .select("branch_name, merchants(owner_id, name)")
      .eq("id", payload.branch_id)
      .maybeSingle();

    const merchantObj = Array.isArray(branch?.merchants)
      ? branch?.merchants[0]
      : branch?.merchants;
    const ownerId = (merchantObj as { owner_id?: string } | null)?.owner_id;

    if (ownerId) {
      targets.push({
        userIds: [ownerId],
        title: "Pesanan Baru Masuk!",
        body: `Pesanan ${payload.order_code} menunggu konfirmasi warung.`,
        route: "/merchant",
        urgent: true,
      });
    }
  }

  // 2. Order diterima warung (cooking / ready) & belum ada driver -> Notifikasi ke Driver Online & Aktif
  const becameAvailableForDriver =
    payload.event === "order_updated" &&
    !payload.driver_id &&
    (payload.status === "cooking" || payload.status === "ready") &&
    payload.status !== payload.old_status &&
    payload.old_status !== "cooking";

  if (becameAvailableForDriver) {
    const { data: settings } = await supabase
      .from("platform_settings")
      .select("driver_min_deposit")
      .eq("id", 1)
      .maybeSingle();

    const minDeposit = Number(settings?.driver_min_deposit ?? 0);

    const { data: onlineDrivers } = await supabase
      .from("drivers")
      .select("user_id, wallet_balance")
      .eq("status", "active")
      .eq("is_online", true);

    const eligibleUserIds = (onlineDrivers ?? [])
      .filter((d) => Number(d.wallet_balance ?? 0) >= minDeposit)
      .map((d) => d.user_id)
      .filter(Boolean);

    if (eligibleUserIds.length > 0) {
      targets.push({
        userIds: eligibleUserIds,
        title: "Order Baru Siap Diambil!",
        body: `Pesanan ${payload.order_code} sudah siap diambil. Tap untuk buka & klaim order.`,
        route: "/driver",
        urgent: true,
      });
    }
  }

  // 3. Driver ditugaskan -> Notifikasi ke Customer & Driver yang ditugaskan
  if (
    payload.event === "order_updated" &&
    payload.driver_id &&
    payload.driver_id !== payload.old_driver_id
  ) {
    targets.push({
      userIds: [payload.customer_id],
      title: "Driver Ditemukan!",
      body: `Driver sedang menuju warung untuk pesanan ${payload.order_code}.`,
      route: `/orders/detail?id=${payload.order_id}`,
    });

    const { data: assignedDriver } = await supabase
      .from("drivers")
      .select("user_id")
      .eq("id", payload.driver_id)
      .maybeSingle();

    if (assignedDriver?.user_id) {
      targets.push({
        userIds: [assignedDriver.user_id],
        title: "Pesanan Ditugaskan ke Anda!",
        body: `Segera proses pesanan ${payload.order_code} di menu Pengantaran Aktif.`,
        route: "/driver/active",
        urgent: true,
      });
    }
  }

  // 4. Perubahan status ke Customer (cooking, ready, delivering, completed, cancelled)
  if (
    payload.event === "order_updated" &&
    payload.status !== payload.old_status
  ) {
    const statusMap: Record<string, { title: string; body: string }> = {
      cooking: {
        title: "Pesanan Sedang Dimasak",
        body: `Warung menerima pesanan ${payload.order_code} Anda.`,
      },
      ready: {
        title: "Pesanan Siap Diambil Driver",
        body: `Pesanan ${payload.order_code} sudah siap di warung.`,
      },
      delivering: {
        title: "Pesanan Sedang Diantar!",
        body: `Driver sedang dalam perjalanan mengantar ${payload.order_code}.`,
      },
      completed: {
        title: "Pesanan Selesai!",
        body: `Terima kasih telah memesan di Kita Pesan (${payload.order_code}).`,
      },
      cancelled: {
        title: "Pesanan Dibatalkan",
        body: `Pesanan ${payload.order_code} telah dibatalkan.`,
      },
    };

    const msg = statusMap[payload.status];
    if (msg) {
      targets.push({
        userIds: [payload.customer_id],
        title: msg.title,
        body: msg.body,
        route: `/orders/detail?id=${payload.order_id}`,
      });
    }
  }

  if (targets.length === 0) {
    return new Response(JSON.stringify({ sent: 0 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const allUserIds = Array.from(new Set(targets.flatMap((t) => t.userIds)));
  const { data: tokenRows } = await supabase
    .from("device_tokens")
    .select("user_id, token")
    .in("user_id", allUserIds);

  if (!tokenRows || tokenRows.length === 0) {
    return new Response(JSON.stringify({ sent: 0, reason: "no_tokens" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const accessToken = await getGoogleAccessToken(serviceAccount);
  let sentCount = 0;
  const staleTokens: string[] = [];

  for (const target of targets) {
    const targetSet = new Set(target.userIds);
    const matchingTokens = tokenRows
      .filter((r) => targetSet.has(r.user_id))
      .map((r) => r.token);

    for (const token of matchingTokens) {
      const result = await sendFcmMessage(
        serviceAccount.project_id,
        accessToken,
        token,
        target.title,
        target.body,
        target.route,
        payload.order_id,
        Boolean(target.urgent)
      );
      if (result.ok) {
        sentCount++;
      } else if (result.unregistered) {
        staleTokens.push(token);
      } else {
        console.error("FCM send error:", result.error);
      }
    }
  }

  if (staleTokens.length > 0) {
    await supabase.from("device_tokens").delete().in("token", staleTokens);
  }

  return new Response(
    JSON.stringify({ sent: sentCount, cleaned: staleTokens.length }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
});
