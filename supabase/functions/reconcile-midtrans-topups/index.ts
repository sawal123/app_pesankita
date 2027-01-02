import {
  applyMidtransStatus,
  databaseRequest,
  getMidtransStatus,
} from "../_shared/midtrans.ts";

Deno.serve(async (req: Request) => {
  const secret = Deno.env.get("PUSH_WEBHOOK_SECRET");
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (!secret || req.headers.get("x-push-secret") !== secret) {
    return new Response("Unauthorized", { status: 401 });
  }
  const response = await databaseRequest("rpc/claim_midtrans_reconciliation", {
    method: "POST",
    body: "{}",
  });
  if (!response.ok) {
    return new Response("Antrean rekonsiliasi tidak tersedia", { status: 503 });
  }
  const requests = await response.json() as Array<
    { id: string; provider_order_id: string }
  >;
  let processed = 0;
  await Promise.all(requests.map(async (request) => {
    try {
      await applyMidtransStatus(
        await getMidtransStatus(request.provider_order_id),
      );
      processed++;
    } catch (error) {
      console.error("Rekonsiliasi top-up tertunda:", request.id, error);
      await databaseRequest(`driver_topup_requests?id=eq.${request.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          provider_error:
            "Status provider belum berhasil direkonsiliasi. Akan dicoba kembali.",
        }),
      });
    }
  }));
  return Response.json({ processed, total: requests.length });
});
