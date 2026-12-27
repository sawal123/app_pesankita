// ============================================================================
// Edge Function: midtrans-webhook
// Menerima HTTP Notification dari Midtrans, memverifikasi signature SHA-512,
// dan otomatis menambah saldo deposit driver saat status settlement/capture.
// ============================================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MIDTRANS_SERVER_KEY = Deno.env.get("MIDTRANS_SERVER_KEY") ?? "";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function adminHeaders(): Record<string, string> {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
  };
}

async function sha512Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuf = await crypto.subtle.digest("SHA-512", bytes);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return json({ error: "Method Not Allowed" }, 405);
  }
  if (!SUPABASE_URL || !SERVICE_KEY || !MIDTRANS_SERVER_KEY) {
    return json({ error: "Konfigurasi server belum lengkap" }, 500);
  }

  try {
    const payload = (await req.json()) as {
      order_id?: string;
      status_code?: string;
      gross_amount?: string;
      signature_key?: string;
      transaction_status?: string;
      fraud_status?: string;
      payment_type?: string;
    };

    const orderId = String(payload.order_id ?? "");
    const statusCode = String(payload.status_code ?? "");
    const grossAmount = String(payload.gross_amount ?? "");
    const signatureKey = String(payload.signature_key ?? "");
    const txStatus = String(payload.transaction_status ?? "").toLowerCase();
    const fraudStatus = String(payload.fraud_status ?? "").toLowerCase();
    const paymentType = String(payload.payment_type ?? "midtrans");

    if (!orderId || !statusCode || !grossAmount || !signatureKey) {
      return json({ error: "Payload notifikasi Midtrans tidak lengkap" }, 400);
    }

    // 1. Verifikasi signature SHA-512 resmi Midtrans
    const expectedSig = await sha512Hex(
      `${orderId}${statusCode}${grossAmount}${MIDTRANS_SERVER_KEY}`
    );
    if (expectedSig !== signatureKey.toLowerCase()) {
      console.error("Invalid Midtrans signature for order:", orderId);
      return json({ error: "Invalid signature" }, 403);
    }

    // 2. Pembayaran berhasil -> selesaikan top-up secara atomik & idempoten
    const isPaid =
      txStatus === "settlement" ||
      (txStatus === "capture" &&
        (!fraudStatus || fraudStatus === "accept"));

    if (isPaid) {
      const rpcRes = await fetch(
        `${SUPABASE_URL}/rest/v1/rpc/complete_midtrans_topup`,
        {
          method: "POST",
          headers: adminHeaders(),
          body: JSON.stringify({
            p_provider_order_id: orderId,
            p_review_note: `Lunas otomatis via Midtrans (${paymentType})`,
          }),
        }
      );

      if (!rpcRes.ok) {
        const errText = await rpcRes.text().catch(() => "");
        console.error("complete_midtrans_topup failed:", errText);
        return json({ error: "Gagal memproses top-up" }, 500);
      }

      return json({ ok: true, status: "approved", order_id: orderId });
    }

    // 3. Pembayaran gagal / kedaluwarsa / dibatalkan -> tandai rejected jika masih pending
    if (txStatus === "deny" || txStatus === "cancel" || txStatus === "expire") {
      await fetch(
        `${SUPABASE_URL}/rest/v1/driver_topup_requests?provider_order_id=eq.${encodeURIComponent(
          orderId
        )}&status=eq.pending`,
        {
          method: "PATCH",
          headers: { ...adminHeaders(), Prefer: "return=minimal" },
          body: JSON.stringify({
            status: "rejected",
            reviewed_at: new Date().toISOString(),
            review_note: `Pembayaran Midtrans ${txStatus} (${paymentType})`,
          }),
        }
      );
      return json({ ok: true, status: "rejected", order_id: orderId });
    }

    // Status pending / lainnya
    return json({ ok: true, status: txStatus, order_id: orderId });
  } catch (err) {
    console.error("midtrans-webhook error:", err);
    return json({ error: "Internal server error" }, 500);
  }
});
