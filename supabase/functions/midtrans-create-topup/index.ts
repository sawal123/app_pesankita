// ============================================================================
// Edge Function: midtrans-create-topup
// Membuat transaksi Midtrans Snap untuk Top-Up Saldo Deposit Driver
// menggunakan konfigurasi metode & fee dari tabel `public.payment_methods`.
// ============================================================================

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MIDTRANS_SERVER_KEY = Deno.env.get("MIDTRANS_SERVER_KEY") ?? "";
const MIDTRANS_IS_PRODUCTION =
  (Deno.env.get("MIDTRANS_IS_PRODUCTION") ?? "false").toLowerCase() === "true";

const SNAP_URL = MIDTRANS_IS_PRODUCTION
  ? "https://app.midtrans.com/snap/v1/transactions"
  : "https://app.sandbox.midtrans.com/snap/v1/transactions";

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

async function getCallerUser(
  req: Request
): Promise<{ id: string; email?: string } | null> {
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SERVICE_KEY, Authorization: authorization },
    });
    if (!res.ok) return null;
    const u = (await res.json()) as { id?: string; email?: string };
    return u.id ? { id: u.id, email: u.email } : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "Method tidak diizinkan." }, 405);
  }
  if (!SUPABASE_URL || !SERVICE_KEY) {
    return json({ error: "Konfigurasi Supabase belum lengkap." }, 500);
  }
  if (!MIDTRANS_SERVER_KEY) {
    return json(
      { error: "MIDTRANS_SERVER_KEY belum disetel di Supabase Secrets." },
      500
    );
  }

  try {
    const caller = await getCallerUser(req);
    if (!caller) {
      return json({ error: "Sesi tidak valid. Silakan masuk ulang." }, 401);
    }

    const body = (await req.json().catch(() => ({}))) as {
      amount?: number;
      payment_method_id?: string;
      note?: string;
      finish_url?: string;
    };

    const amount = Math.round(Number(body.amount ?? 0));
    const paymentMethodId = (body.payment_method_id ?? "").trim();
    const note = (body.note ?? "").trim();
    const finishUrl = (body.finish_url ?? "").trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      return json({ error: "Nominal top-up tidak valid." }, 400);
    }
    if (!paymentMethodId) {
      return json({ error: "Metode pembayaran wajib dipilih." }, 400);
    }

    // 1. Ambil data driver & profil
    const [driverRes, profileRes, methodRes] = await Promise.all([
      fetch(
        `${SUPABASE_URL}/rest/v1/drivers?user_id=eq.${caller.id}&select=id,status,plate_number&limit=1`,
        { headers: adminHeaders() }
      ),
      fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${caller.id}&select=full_name,phone,is_blocked,deleted_at&limit=1`,
        { headers: adminHeaders() }
      ),
      fetch(
        `${SUPABASE_URL}/rest/v1/payment_methods?id=eq.${paymentMethodId}&is_active=eq.true&select=*&limit=1`,
        { headers: adminHeaders() }
      ),
    ]);

    const drivers = (await driverRes.json().catch(() => [])) as Array<{
      id: string;
      status: string;
      plate_number: string;
    }>;
    const profiles = (await profileRes.json().catch(() => [])) as Array<{
      full_name: string;
      phone: string | null;
      is_blocked: boolean;
      deleted_at: string | null;
    }>;
    const methods = (await methodRes.json().catch(() => [])) as Array<{
      id: string;
      code: string;
      name: string;
      provider: string;
      midtrans_payment_type: string | null;
      fee_type: "percent" | "fixed";
      fee_value: number;
      min_amount: number;
      max_amount: number | null;
    }>;

    const driver = drivers[0];
    const profile = profiles[0];
    const method = methods[0];

    if (!driver) {
      return json({ error: "Akun driver tidak ditemukan." }, 404);
    }
    if (!profile || profile.is_blocked || profile.deleted_at) {
      return json({ error: "Akun sedang dibatasi." }, 403);
    }
    if (!method || method.provider !== "midtrans") {
      return json(
        { error: "Metode pembayaran Midtrans tidak ditemukan atau nonaktif." },
        400
      );
    }

    const minAmt = Number(method.min_amount ?? 0);
    const maxAmt = method.max_amount != null ? Number(method.max_amount) : null;
    if (amount < minAmt) {
      return json(
        { error: `Minimal top-up untuk ${method.name} adalah Rp${minAmt.toLocaleString("id-ID")}.` },
        400
      );
    }
    if (maxAmt !== null && amount > maxAmt) {
      return json(
        { error: `Maksimal top-up untuk ${method.name} adalah Rp${maxAmt.toLocaleString("id-ID")}.` },
        400
      );
    }

    // 2. Hitung fee Midtrans di sisi server (otoritas server)
    const feeVal = Number(method.fee_value ?? 0);
    const feeAmount =
      method.fee_type === "percent"
        ? Math.round((amount * feeVal) / 100)
        : Math.round(feeVal);
    const totalPayable = amount + feeAmount;

    const randSuffix = crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
    const providerOrderId = `TOPUP-${Date.now()}-${randSuffix}`;

    const itemDetails: Array<{
      id: string;
      price: number;
      quantity: number;
      name: string;
    }> = [
      {
        id: "TOPUP-SALDO",
        price: amount,
        quantity: 1,
        name: "Top-Up Saldo Deposit Driver",
      },
    ];

    if (feeAmount > 0) {
      itemDetails.push({
        id: "MIDTRANS-FEE",
        price: feeAmount,
        quantity: 1,
        name: `Biaya ${method.name}`.slice(0, 50),
      });
    }

    const snapBody: Record<string, unknown> = {
      transaction_details: {
        order_id: providerOrderId,
        gross_amount: totalPayable,
      },
      item_details: itemDetails,
      customer_details: {
        first_name: (profile.full_name || "Mitra Driver").slice(0, 50),
        email: caller.email || undefined,
        phone: profile.phone || undefined,
      },
    };

    if (method.midtrans_payment_type) {
      // Di Midtrans Snap API, kode untuk QRIS adalah "other_qris" (bukan "qris")
      const snapPaymentType =
        method.midtrans_payment_type === "qris"
          ? "other_qris"
          : method.midtrans_payment_type;
      snapBody.enabled_payments = [snapPaymentType];
    }
    if (finishUrl && /^https?:\/\//i.test(finishUrl)) {
      snapBody.callbacks = { finish: finishUrl };
    }

    // 3. Panggil Midtrans Snap API
    const basicAuth = btoa(`${MIDTRANS_SERVER_KEY}:`);
    const snapRes = await fetch(SNAP_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Basic ${basicAuth}`,
      },
      body: JSON.stringify(snapBody),
    });

    const snapPayload = (await snapRes.json().catch(() => ({}))) as {
      token?: string;
      redirect_url?: string;
      error_messages?: string[];
    };

    if (!snapRes.ok || !snapPayload.redirect_url) {
      const errMsg =
        snapPayload.error_messages?.join("; ") ||
        "Gagal membuat transaksi Midtrans.";
      console.error("Midtrans Snap error:", snapRes.status, errMsg);
      return json({ error: errMsg }, 502);
    }

    // 4. Simpan ke driver_topup_requests (status pending, menunggu webhook)
    const combinedNote = [method.name, note || null].filter(Boolean).join(" • ");
    const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/driver_topup_requests`, {
      method: "POST",
      headers: {
        ...adminHeaders(),
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        driver_id: driver.id,
        amount,
        fee_amount: feeAmount,
        total_payable: totalPayable,
        payment_method_id: method.id,
        provider_order_id: providerOrderId,
        payment_url: snapPayload.redirect_url,
        note: combinedNote,
        status: "pending",
      }),
    });

    if (!insertRes.ok) {
      const errText = await insertRes.text().catch(() => "");
      console.error("Gagal menyimpan topup request:", errText);
      return json({ error: "Gagal menyimpan data transaksi top-up." }, 500);
    }

    const inserted = (await insertRes.json()) as Array<{ id: string }>;

    return json({
      request_id: inserted[0]?.id ?? null,
      order_id: providerOrderId,
      token: snapPayload.token ?? null,
      redirect_url: snapPayload.redirect_url,
      amount,
      fee_amount: feeAmount,
      total_payable: totalPayable,
      is_production: MIDTRANS_IS_PRODUCTION,
    });
  } catch (err) {
    console.error("midtrans-create-topup error:", err);
    return json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat membuat pembayaran Midtrans.",
      },
      500
    );
  }
});
