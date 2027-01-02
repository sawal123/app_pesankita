// ============================================================================
// Edge Function: midtrans-webhook
// Menerima HTTP Notification dari Midtrans, memverifikasi signature SHA-512,
// dan otomatis menambah saldo deposit driver saat status settlement/capture.
// ============================================================================

import { applyMidtransStatus, getMidtransStatus } from "../_shared/midtrans.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MIDTRANS_SERVER_KEY = Deno.env.get("MIDTRANS_SERVER_KEY") ?? "";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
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

    if (!orderId || !statusCode || !grossAmount || !signatureKey) {
      return json({ error: "Payload notifikasi Midtrans tidak lengkap" }, 400);
    }

    // 1. Verifikasi signature SHA-512 resmi Midtrans
    const expectedSig = await sha512Hex(
      `${orderId}${statusCode}${grossAmount}${MIDTRANS_SERVER_KEY}`,
    );
    if (expectedSig !== signatureKey.toLowerCase()) {
      console.error("Invalid Midtrans signature for order:", orderId);
      return json({ error: "Invalid signature" }, 403);
    }

    // Jangan mempercayai status pada body notifikasi: ambil status resmi provider.
    // RPC juga mencocokkan nominal dengan intent lokal dan mengunci baris top-up.
    const result = await applyMidtransStatus(await getMidtransStatus(orderId));
    return json({ ok: true, status: result.status, order_id: orderId });
  } catch (err) {
    console.error("midtrans-webhook error:", err);
    return json({ error: "Internal server error" }, 500);
  }
});
