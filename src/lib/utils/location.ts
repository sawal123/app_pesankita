export interface LocationFix {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

export function validCoordinates(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

export function freshLocation(
  fix: LocationFix | null,
  maxAgeMs = 30000,
  maxAccuracy = 100,
  now = Date.now(),
): fix is LocationFix {
  return Boolean(
    fix &&
    validCoordinates(fix.lat, fix.lng) &&
    Number.isFinite(fix.timestamp) &&
    now - fix.timestamp >= -10000 &&
    now - fix.timestamp <= maxAgeMs &&
    Number.isFinite(fix.accuracy) &&
    fix.accuracy >= 0 &&
    fix.accuracy <= maxAccuracy,
  );
}

/** Each user intent invalidates all older asynchronous responses. */
export function createLocationRequests() {
  let version = 0;
  let controller: AbortController | null = null;
  return {
    begin() {
      controller?.abort();
      controller = new AbortController();
      const request = ++version;
      const signal = controller.signal;
      return { signal, current: () => request === version && !signal.aborted };
    },
    cancel() {
      ++version;
      controller?.abort();
    },
  };
}

export const MAP_TILE_URL =
  process.env.NEXT_PUBLIC_MAP_TILE_URL ??
  "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
