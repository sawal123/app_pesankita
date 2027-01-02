export interface MidtransStatus {
  order_id: string;
  gross_amount: string;
  transaction_status: string;
  transaction_id: string;
  fraud_status?: string;
  currency?: string;
}

export function adminHeaders(): Record<string, string> {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
}

export async function databaseRequest(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${path}`, {
    ...init,
    headers: { ...adminHeaders(), ...init.headers },
    signal: AbortSignal.timeout(10000),
  });
}

export async function getMidtransStatus(
  orderId: string,
): Promise<MidtransStatus> {
  const production = Deno.env.get("MIDTRANS_IS_PRODUCTION") === "true";
  const origin = production
    ? "https://api.midtrans.com"
    : "https://api.sandbox.midtrans.com";
  const response = await fetch(
    `${origin}/v2/${encodeURIComponent(orderId)}/status`,
    {
      headers: {
        Accept: "application/json",
        Authorization: `Basic ${
          btoa(`${Deno.env.get("MIDTRANS_SERVER_KEY")}:`)
        }`,
      },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Status Midtrans belum dapat diperiksa (${response.status}).`,
    );
  }
  const status = await response.json() as MidtransStatus;
  const amount = Number(status.gross_amount);
  if (
    status.order_id !== orderId || !status.transaction_id ||
    !status.transaction_status ||
    !/^\d+(\.\d{1,2})?$/.test(status.gross_amount) ||
    !Number.isSafeInteger(amount) || amount <= 0 ||
    (status.currency && status.currency !== "IDR")
  ) {
    throw new Error("Data status Midtrans tidak valid.");
  }
  return status;
}

export async function applyMidtransStatus(
  status: MidtransStatus,
): Promise<{ status: string }> {
  const response = await databaseRequest("rpc/apply_midtrans_topup_status", {
    method: "POST",
    body: JSON.stringify({
      p_provider_order_id: status.order_id,
      p_gross_amount: Number(status.gross_amount),
      p_status: status.transaction_status,
      p_fraud_status: status.fraud_status ?? "",
      p_transaction_id: status.transaction_id,
    }),
  });
  if (!response.ok) {
    throw new Error(`Pencatatan pembayaran gagal (${response.status}).`);
  }
  const result = await response.json() as {
    found?: boolean;
    applied?: boolean;
    status: string;
  };
  if (result.found !== true || result.applied !== true) {
    throw new Error(
      "Transaksi lokal belum ditemukan atau belum berhasil dicatat.",
    );
  }
  return result;
}
