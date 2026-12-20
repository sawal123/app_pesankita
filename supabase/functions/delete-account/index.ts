// ============================================================================
// Edge Function: delete-account
// Menghapus akun pengguna sesuai syarat Google Play:
//   1. Menolak jika masih ada pesanan aktif (customer/driver/merchant).
//   2. Menghapus data pribadi (alamat tersimpan, tiket bantuan, dokumen driver).
//   3. Menganonimkan profil & alamat pesanan; riwayat transaksi tetap utuh.
//   4. Menyensor email auth lalu soft-delete akun (login tidak bisa dipakai).
// ============================================================================

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const ACTIVE_ORDER_STATUSES = "(pending,cooking,ready,delivering)";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function adminHeaders(): Record<string, string> {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
  };
}

async function rest(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...adminHeaders(), Prefer: "return=minimal", ...(init.headers ?? {}) },
  });
}

async function getUserFromRequest(req: Request): Promise<{ id: string } | null> {
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return null;

  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SERVICE_KEY, Authorization: authorization },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string };
    return user.id ? { id: user.id } : null;
  } catch {
    return null;
  }
}

async function getProfile(
  userId: string
): Promise<{ is_admin: boolean; deleted_at: string | null } | null> {
  const res = await rest(`profiles?id=eq.${userId}&select=is_admin,deleted_at&limit=1`);
  if (!res.ok) return null;
  const rows = (await res.json()) as Array<{
    is_admin: boolean;
    deleted_at: string | null;
  }>;
  return rows[0] ?? null;
}

async function getDriver(
  userId: string
): Promise<{ id: string; wallet_balance: number } | null> {
  const res = await rest(
    `drivers?user_id=eq.${userId}&select=id,wallet_balance&limit=1`
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as Array<{
    id: string;
    wallet_balance: number;
  }>;
  return rows[0] ?? null;
}

async function hasPendingTopup(driverId: string): Promise<boolean> {
  const res = await rest(
    `driver_topup_requests?driver_id=eq.${driverId}&status=eq.pending&select=id&limit=1`
  );
  if (!res.ok) return true;
  const rows = (await res.json()) as Array<{ id: string }>;
  return rows.length > 0;
}

async function hasActiveOrder(
  filter: string
): Promise<boolean> {
  const res = await rest(
    `orders?${filter}&status=in.${ACTIVE_ORDER_STATUSES}&select=id&limit=1`
  );
  if (!res.ok) return true;
  const rows = (await res.json()) as Array<{ id: string }>;
  return rows.length > 0;
}

async function hasActiveMerchantOrder(userId: string): Promise<boolean> {
  const merchantsRes = await rest(`merchants?owner_id=eq.${userId}&select=id`);
  if (!merchantsRes.ok) return false;
  const merchants = (await merchantsRes.json()) as Array<{ id: string }>;
  if (merchants.length === 0) return false;

  const ids = merchants.map((m) => m.id).join(",");
  const branchesRes = await rest(
    `merchant_branches?merchant_id=in.(${ids})&select=id`
  );
  if (!branchesRes.ok) return false;
  const branches = (await branchesRes.json()) as Array<{ id: string }>;
  if (branches.length === 0) return false;

  const branchIds = branches.map((b) => b.id).join(",");
  return hasActiveOrder(`branch_id=in.(${branchIds})`);
}

async function deleteDriverDocuments(userId: string): Promise<void> {
  try {
    const listRes = await fetch(
      `${SUPABASE_URL}/storage/v1/object/list/driver-documents`,
      {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({ prefix: userId, limit: 100 }),
      }
    );
    if (!listRes.ok) return;

    const files = (await listRes.json()) as Array<{ name: string }>;
    if (files.length === 0) return;

    await fetch(`${SUPABASE_URL}/storage/v1/object/driver-documents`, {
      method: "DELETE",
      headers: adminHeaders(),
      body: JSON.stringify({
        prefixes: files.map((file) => `${userId}/${file.name}`),
      }),
    });
  } catch {
    // Penghapusan file bersifat best-effort.
  }
}

async function anonymizeAccount(userId: string, driverId: string | null) {
  await rest(`saved_addresses?user_id=eq.${userId}`, { method: "DELETE" });
  await rest(`support_tickets?user_id=eq.${userId}`, { method: "DELETE" });
  await deleteDriverDocuments(userId);

  // Anonimisasi alamat & catatan pesanan (termasuk item_note) secara atomik.
  await rest(`rpc/anonymize_customer_orders`, {
    method: "POST",
    body: JSON.stringify({ p_user_id: userId }),
  });

  // Anonimkan data warung milik pengguna (nomor WA & alamat publik).
  const merchantsRes = await rest(`merchants?owner_id=eq.${userId}&select=id`);
  if (merchantsRes.ok) {
    const merchants = (await merchantsRes.json()) as Array<{ id: string }>;
    for (const m of merchants) {
      await rest(`merchants?id=eq.${m.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: "Warung Dihapus",
          description: null,
          logo_url: null,
          banner_url: null,
          is_active: false,
        }),
      });
      await rest(`merchant_branches?merchant_id=eq.${m.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          branch_name: "Dihapus",
          phone_wa: "",
          address_text: "Alamat dihapus",
          district: null,
          lat: 0,
          lng: 0,
          is_open: false,
          is_active: false,
        }),
      });
    }
  }

  if (driverId) {
    await rest(`drivers?id=eq.${driverId}`, {
      method: "PATCH",
      body: JSON.stringify({
        address_domicile: null,
        plate_number: `DIHAPUS-${driverId}`,
        vehicle_brand: "DIHAPUS",
        vehicle_year: null,
        rejection_reason: null,
        is_online: false,
        current_lat: null,
        current_lng: null,
        status: "suspended",
        ktp_url: null,
        sim_url: null,
        stnk_url: null,
        selfie_ktp_url: null,
      }),
    });
  }

  await rest(`profiles?id=eq.${userId}`, {
    method: "PATCH",
    body: JSON.stringify({
      full_name: "Akun Dihapus",
      phone: null,
      avatar_url: null,
      is_customer: false,
      is_merchant: false,
      is_driver: false,
      is_blocked: true,
      deleted_at: new Date().toISOString(),
    }),
  });
}

async function scrubbingAuthUser(userId: string): Promise<boolean> {
  try {
    const scrubRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
      method: "PUT",
      headers: adminHeaders(),
      body: JSON.stringify({
        email: `deleted+${userId}@deleted.invalid`,
        phone: null,
        email_confirm: true,
        user_metadata: {},
        app_metadata: {},
      }),
    });
    if (!scrubRes.ok) return false;

    const deleteRes = await fetch(
      `${SUPABASE_URL}/auth/v1/admin/users/${userId}?should_soft_delete=true`,
      { method: "DELETE", headers: adminHeaders() }
    );
    return deleteRes.ok;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const user = await getUserFromRequest(req);
  if (!user) {
    return json({ error: "unauthorized" }, 401);
  }

  const profile = await getProfile(user.id);
  if (!profile) {
    return json({ error: "profile_not_found" }, 404);
  }
  if (profile.deleted_at) {
    return json(
      { error: "already_deleted", message: "Akun ini sudah dihapus." },
      410
    );
  }
  if (profile.is_admin) {
    return json(
      { error: "admin_account", message: "Akun admin tidak dapat dihapus lewat menu ini." },
      403
    );
  }

  const driver = await getDriver(user.id);
  const driverId = driver?.id ?? null;

  if (await hasActiveOrder(`customer_id=eq.${user.id}`)) {
    return json(
      {
        error: "active_orders",
        message:
          "Masih ada pesanan aktif. Selesaikan atau batalkan semua pesanan terlebih dahulu.",
      },
      409
    );
  }

  if (driverId && (await hasActiveOrder(`driver_id=eq.${driverId}`))) {
    return json(
      {
        error: "active_orders",
        message:
          "Masih ada pengantaran aktif. Selesaikan semua pesanan sebagai driver terlebih dahulu.",
      },
      409
    );
  }

  if (await hasActiveMerchantOrder(user.id)) {
    return json(
      {
        error: "active_orders",
        message:
          "Warung Anda masih memiliki pesanan aktif. Selesaikan pesanan tersebut terlebih dahulu.",
      },
      409
    );
  }

  if (driver) {
    const balance = Number(driver.wallet_balance ?? 0);
    if (balance > 0) {
      return json(
        {
          error: "wallet_balance",
          message:
            "Saldo deposit Anda masih tersisa. Tarik saldo di menu Dompet Driver terlebih dahulu.",
        },
        409
      );
    }
    if (balance < 0) {
      return json(
        {
          error: "wallet_balance",
          message:
            "Masih ada kewajiban saldo deposit. Hubungi admin sebelum menghapus akun.",
        },
        409
      );
    }
    if (await hasPendingTopup(driver.id)) {
      return json(
        {
          error: "pending_topup",
          message:
            "Masih ada pengajuan top-up menunggu verifikasi admin. Tunggu hingga diproses.",
        },
        409
      );
    }
  }

  try {
    await anonymizeAccount(user.id, driverId);
  } catch {
    return json({ error: "anonymize_failed" }, 500);
  }

  const authScrubbed = await scrubbingAuthUser(user.id);

  return json({
    success: true,
    anonymized: true,
    login_disabled: authScrubbed,
  });
});
