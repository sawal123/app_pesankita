// ============================================================================
// Edge Function: geocode
// Geocoding hybrid untuk alamat Indonesia:
//   1. Photon (gratis) dijadikan sumber utama.
//   2. Google Geocoding hanya dipanggil bila query memuat nomor rumah dan
//      Photon belum menemukan titik level rumah (hemat kuota berbayar).
//   3. Hasil disimpan di public.geocode_cache supaya alamat berulang gratis.
// ============================================================================

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PHOTON_URL = "https://photon.komoot.io/api/";
// Geocoding API v4: didukung Maps Demo Key (gratis, 100 req/hari) maupun key berbayar.
const GOOGLE_URL = "https://geocode.googleapis.com/v4/geocode/address/";
const GOOGLE_FIELD_MASK = "results.location,results.granularity,results.formattedAddress";
const HOUSE_NUMBER_RE = /\b(?:no|nomor)\s*\d+[a-z]?\b/i;
const PROVIDER_TIMEOUT_MS = 5000;
const BIAS_DEGREES = 0.05;

type Precision = "house" | "street" | "area";
type Provider = "photon" | "google";

interface GeoResult {
  lat: number;
  lng: number;
  address: string;
  precision: Precision;
  provider: Provider;
}

interface Bias {
  lat: number;
  lng: number;
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    country?: string;
  };
}

interface GoogleGeocodeResponse {
  results?: Array<{
    formattedAddress?: string;
    location?: { latitude?: number; longitude?: number };
    granularity?: string;
  }>;
}

const PRECISION_RANK: Record<Precision, number> = { house: 3, street: 2, area: 1 };

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function normalizeQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(jln\.?|jl\.?)\s+/g, "jalan ")
    .replace(/\b(gg\.?)\s+/g, "gang ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function photonPrecision(props: PhotonFeature["properties"]): Precision {
  if (props.housenumber) return "house";
  if (props.street) return "street";
  return "area";
}

function formatPhotonAddress(props: PhotonFeature["properties"]): string {
  const street = props.name || props.street;
  const firstLine = [street, props.housenumber ? `No. ${props.housenumber}` : null]
    .filter(Boolean)
    .join(" ");
  const parts = [firstLine, props.district, props.city || props.county, props.state].filter(
    Boolean
  );
  return Array.from(new Set(parts)).join(", ");
}

function googlePrecision(granularity: string | undefined): Precision {
  if (granularity === "ROOFTOP" || granularity === "RANGE_INTERPOLATED") return "house";
  if (granularity === "GEOMETRIC_CENTER") return "street";
  return "area";
}

async function searchPhoton(query: string, bias: Bias | null): Promise<GeoResult | null> {
  const params = new URLSearchParams({ q: query, limit: "5" });
  if (bias) {
    params.set("lat", String(bias.lat));
    params.set("lon", String(bias.lng));
  }

  try {
    const res = await fetch(`${PHOTON_URL}?${params}`, {
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const data = (await res.json()) as { features?: PhotonFeature[] };
    const features = (data.features ?? []).filter((feature) => {
      const country = feature.properties.country?.toLowerCase();
      return !country || country.includes("indonesia");
    });

    let best: GeoResult | null = null;
    for (const feature of features) {
      const candidate: GeoResult = {
        lat: feature.geometry.coordinates[1],
        lng: feature.geometry.coordinates[0],
        address: formatPhotonAddress(feature.properties),
        precision: photonPrecision(feature.properties),
        provider: "photon",
      };
      if (candidate.address.length === 0) continue;
      if (!best || PRECISION_RANK[candidate.precision] > PRECISION_RANK[best.precision]) {
        best = candidate;
      }
    }
    return best;
  } catch {
    return null;
  }
}

async function searchGoogle(
  query: string,
  bias: Bias | null,
  apiKey: string
): Promise<GeoResult | null> {
  const params = new URLSearchParams({
    key: apiKey,
    languageCode: "id",
    regionCode: "id",
  });

  if (bias) {
    const round = (value: number) => Number(value.toFixed(4));
    params.set("locationBias.rectangle.low.latitude", String(round(bias.lat - BIAS_DEGREES)));
    params.set("locationBias.rectangle.low.longitude", String(round(bias.lng - BIAS_DEGREES)));
    params.set("locationBias.rectangle.high.latitude", String(round(bias.lat + BIAS_DEGREES)));
    params.set("locationBias.rectangle.high.longitude", String(round(bias.lng + BIAS_DEGREES)));
  }

  try {
    const res = await fetch(`${GOOGLE_URL}${encodeURIComponent(query)}?${params}`, {
      headers: { "X-Goog-FieldMask": GOOGLE_FIELD_MASK },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const data = (await res.json()) as GoogleGeocodeResponse;
    const result = data.results?.[0];
    const lat = result?.location?.latitude;
    const lng = result?.location?.longitude;
    if (typeof lat !== "number" || typeof lng !== "number") return null;

    return {
      lat,
      lng,
      address: result?.formattedAddress ?? query,
      precision: googlePrecision(result?.granularity),
      provider: "google",
    };
  } catch {
    return null;
  }
}

function adminHeaders(): Record<string, string> | null {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
}

async function readCache(queryKey: string): Promise<GeoResult | null> {
  const headers = adminHeaders();
  if (!headers) return null;

  try {
    const res = await fetch(
      `${Deno.env.get("SUPABASE_URL")}/rest/v1/geocode_cache?query_key=eq.${encodeURIComponent(
        queryKey
      )}&select=lat,lng,address,precision,provider&limit=1`,
      { headers, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) }
    );
    if (!res.ok) return null;

    const rows = (await res.json()) as GeoResult[];
    const row = rows[0];
    if (!row) return null;

    return {
      lat: row.lat,
      lng: row.lng,
      address: row.address,
      precision: row.precision,
      provider: row.provider,
    };
  } catch {
    return null;
  }
}

async function writeCache(queryKey: string, queryText: string, result: GeoResult): Promise<void> {
  const headers = adminHeaders();
  if (!headers) return;

  try {
    await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/geocode_cache`, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({
        query_key: queryKey,
        query_text: queryText,
        lat: result.lat,
        lng: result.lng,
        address: result.address,
        precision: result.precision,
        provider: result.provider,
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch {
    // Cache bersifat opsional: kegagalan menyimpan tidak boleh menggagalkan request.
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  let body: { query?: string; lat?: number; lng?: number };
  try {
    body = (await req.json()) as { query?: string; lat?: number; lng?: number };
  } catch {
    return json({ error: "invalid_body" }, 400);
  }

  const query = (body.query ?? "").trim();
  if (query.length < 3 || query.length > 200) {
    return json({ error: "invalid_query" }, 400);
  }

  const bias: Bias | null =
    typeof body.lat === "number" && typeof body.lng === "number"
      ? { lat: body.lat, lng: body.lng }
      : null;

  const queryKey = normalizeQuery(query);
  const cached = await readCache(queryKey);
  if (cached) {
    return json({ ...cached, cached: true });
  }

  const needsHouseNumber = HOUSE_NUMBER_RE.test(queryKey);

  let best = await searchPhoton(query, bias);

  if (needsHouseNumber && best?.precision !== "house") {
    const apiKey = Deno.env.get("GOOGLE_MAPS_API_KEY");
    if (apiKey) {
      const google = await searchGoogle(query, bias, apiKey);
      if (google && (!best || PRECISION_RANK[google.precision] > PRECISION_RANK[best.precision])) {
        best = google;
      }
    }
  }

  if (!best) {
    return json({ error: "not_found" }, 404);
  }

  await writeCache(queryKey, query, best);
  return json({ ...best, cached: false });
});
