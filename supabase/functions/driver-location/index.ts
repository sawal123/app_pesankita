// Dedicated, revocable GPS capability. This token grants no order/payment/account access.
Deno.serve(async (request: Request) => {
  const headers = { "Content-Type": "application/json" };
  const reply = (status: number) =>
    new Response(JSON.stringify({ ok: status === 200 }), { status, headers });
  if (request.method !== "POST") return reply(405);
  const token =
    request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
  if (!/^[0-9a-f-]{72}$/i.test(token)) return reply(401);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply(503);
  try {
    const raw = await request.text();
    if (raw.length > 2048) return reply(400);
    const body = JSON.parse(raw);
    if (
      !body ||
      typeof body !== "object" ||
      !Number.isFinite(body.p_lat) ||
      Math.abs(body.p_lat) > 90 ||
      !Number.isFinite(body.p_lng) ||
      Math.abs(body.p_lng) > 180 ||
      !Number.isFinite(body.p_accuracy_m) ||
      body.p_accuracy_m < 0 ||
      body.p_accuracy_m > 100 ||
      typeof body.p_observed_at !== "string" ||
      !Number.isFinite(Date.parse(body.p_observed_at))
    )
      return reply(400);
    const result = await fetch(
      `${url}/rest/v1/rpc/publish_native_driver_location`,
      {
        method: "POST",
        signal: AbortSignal.timeout(5000),
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_token: token,
          p_lat: body.p_lat,
          p_lng: body.p_lng,
          p_accuracy_m: body.p_accuracy_m,
          p_observed_at: body.p_observed_at,
        }),
      },
    );
    return reply(result.ok ? 200 : result.status >= 500 ? 503 : 403);
  } catch {
    return reply(503);
  }
});
