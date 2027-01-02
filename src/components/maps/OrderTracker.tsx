"use client";

import { useEffect, useRef, useState } from "react";
import { Crosshair, Radio } from "lucide-react";
import "leaflet/dist/leaflet.css";
import type L from "leaflet";
import { getOrderDriverLocation } from "@/lib/supabase/queries/customer";
import { useLiveRefresh } from "@/lib/store/use-live-refresh";
import { haversineKm } from "@/lib/utils/distance";
import {
  freshLocation,
  validCoordinates,
  MAP_TILE_URL,
  MAP_ATTRIBUTION,
  type LocationFix,
} from "@/lib/utils/location";

interface OrderTrackerProps {
  orderId: string;
  status: string;
  driverId: string | null;
  pickupLat: number;
  pickupLng: number;
  pickupLabel: string;
  dropoffLat: number;
  dropoffLng: number;
  dropoffLabel: string;
}
function labelNode(text: string) {
  const node = document.createElement("span");
  node.textContent = text;
  return node;
}
function icon(leaflet: typeof L, label: string, color: string) {
  const node = document.createElement("span");
  node.textContent = label;
  node.style.cssText = `background:${color};color:white;border:2px solid white;border-radius:20px;padding:4px 8px;font-size:11px;white-space:nowrap`;
  return leaflet.divIcon({
    html: node,
    className: "order-pin",
    iconSize: [40, 28],
    iconAnchor: [20, 14],
  });
}
export function OrderTracker({
  orderId,
  status,
  driverId,
  pickupLat,
  pickupLng,
  pickupLabel,
  dropoffLat,
  dropoffLng,
  dropoffLabel,
}: OrderTrackerProps) {
  const container = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const leafletRef = useRef<typeof L | null>(null);
  const driverMarker = useRef<L.Marker | null>(null);
  const route = useRef<L.Polyline | null>(null);
  const lastRoute = useRef({ key: "", at: 0, lat: 0, lng: 0 });
  const version = useRef(0);
  const [mapVersion, setMapVersion] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [sample, setSample] = useState<{
    scope: string;
    fix: LocationFix | null;
  }>({ scope: "", fix: null });
  const [eta, setEta] = useState<{
    km: number;
    minutes: number;
    road: boolean;
  } | null>(null);
  const [mapError, setMapError] = useState(false);
  const scope = `${orderId}:${driverId ?? "none"}`;
  const active = Boolean(
    driverId && ["cooking", "ready", "delivering"].includes(status),
  );
  const fix =
    active &&
    sample.scope === scope &&
    freshLocation(sample.fix, 120000, 100, now)
      ? sample.fix
      : null;

  useLiveRefresh(
    async (signal) => {
      const request = ++version.current;
      try {
        const location = await getOrderDriverLocation(orderId);
        if (!signal.aborted && request === version.current)
          setSample({ scope, fix: location });
      } catch {
        if (!signal.aborted && request === version.current)
          setSample({ scope, fix: null });
      }
    },
    {
      key: active ? scope : null,
      privateTopic: `order-tracking-${orderId}`,
      intervalMs: 15000,
    },
  );
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") setNow(Date.now());
    }, 5000);
    const resume = () => setNow(Date.now());
    window.addEventListener("focus", resume);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", resume);
    };
  }, []);

  useEffect(() => {
    if (
      !container.current ||
      !validCoordinates(pickupLat, pickupLng) ||
      !validCoordinates(dropoffLat, dropoffLng)
    )
      return;
    let disposed = false;
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => mapRef.current?.invalidateSize())
        : null;
    import("leaflet")
      .then((mod) => {
        if (disposed || !container.current) return;
        const leaflet = mod.default ?? mod;
        leafletRef.current = leaflet;
        const map = leaflet.map(container.current, { zoomControl: false });
        mapRef.current = map;
        leaflet
          .tileLayer(MAP_TILE_URL, {
            maxZoom: 19,
            attribution: MAP_ATTRIBUTION,
          })
          .addTo(map);
        leaflet
          .marker([pickupLat, pickupLng], {
            icon: icon(leaflet, "Warung", "#EA580C"),
          })
          .addTo(map)
          .bindPopup(labelNode(pickupLabel));
        leaflet
          .marker([dropoffLat, dropoffLng], {
            icon: icon(leaflet, "Tujuan", "#0F172A"),
          })
          .addTo(map)
          .bindPopup(labelNode(dropoffLabel));
        map.fitBounds(
          [
            [pickupLat, pickupLng],
            [dropoffLat, dropoffLng],
          ],
          { padding: [36, 36], maxZoom: 16 },
        );
        observer?.observe(container.current);
        setMapVersion((value) => value + 1);
      })
      .catch(() => {
        if (!disposed) setMapError(true);
      });
    return () => {
      disposed = true;
      observer?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      driverMarker.current = null;
      route.current = null;
      lastRoute.current.key = "";
    };
  }, [pickupLat, pickupLng, pickupLabel, dropoffLat, dropoffLng, dropoffLabel]);

  useEffect(() => {
    const map = mapRef.current;
    const leaflet = leafletRef.current;
    if (
      !map ||
      !leaflet ||
      !validCoordinates(pickupLat, pickupLng) ||
      !validCoordinates(dropoffLat, dropoffLng)
    )
      return;
    if (fix) {
      if (driverMarker.current)
        driverMarker.current.setLatLng([fix.lat, fix.lng]);
      else
        driverMarker.current = leaflet
          .marker([fix.lat, fix.lng], {
            icon: icon(leaflet, "Driver", "#B45309"),
            zIndexOffset: 1000,
          })
          .addTo(map);
    } else {
      driverMarker.current?.remove();
      driverMarker.current = null;
    }
    const points = fix
      ? status === "delivering"
        ? [fix, { lat: dropoffLat, lng: dropoffLng }]
        : [
            fix,
            { lat: pickupLat, lng: pickupLng },
            { lat: dropoffLat, lng: dropoffLng },
          ]
      : [
          { lat: pickupLat, lng: pickupLng },
          { lat: dropoffLat, lng: dropoffLng },
        ];
    const coords = points.map(
      (point) => [point.lat, point.lng] as [number, number],
    );
    const km = points
      .slice(1)
      .reduce(
        (sum, point, index) =>
          sum +
          haversineKm(
            points[index].lat,
            points[index].lng,
            point.lat,
            point.lng,
          ),
        0,
      );
    const key = `${scope}:${status}:${Boolean(fix)}:${pickupLat}:${pickupLng}:${dropoffLat}:${dropoffLng}`;
    const prior = lastRoute.current;
    if (
      route.current &&
      prior.key === key &&
      Date.now() - prior.at < 30000 &&
      haversineKm(prior.lat, prior.lng, points[0].lat, points[0].lng) < 0.05
    )
      return;
    route.current?.remove();
    route.current = leaflet
      .polyline(coords, { color: "#EA580C", weight: 3, dashArray: "6 6" })
      .addTo(map);
    setEta({
      km,
      minutes: Math.max(1, Math.round((km / 25) * 60)),
      road: false,
    });
    lastRoute.current = {
      key,
      at: Date.now(),
      lat: points[0].lat,
      lng: points[0].lng,
    };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const endpoint =
      process.env.NEXT_PUBLIC_ROUTING_URL ?? "https://router.project-osrm.org";
    void fetch(
      `${endpoint.replace(/\/$/, "")}/route/v1/driving/${points.map((point) => `${point.lng},${point.lat}`).join(";")}?overview=full&geometries=geojson`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) return;
        const json = await response.json();
        const result = json.routes?.[0];
        if (
          controller.signal.aborted ||
          mapRef.current !== map ||
          !result?.geometry?.coordinates?.length
        )
          return;
        const line = result.geometry.coordinates as [number, number][];
        if (
          !line.every(([lng, lat]) => validCoordinates(lat, lng)) ||
          !Number.isFinite(result.distance) ||
          !Number.isFinite(result.duration)
        )
          return;
        route.current?.remove();
        route.current = leaflet
          .polyline(
            line.map(([lng, lat]) => [lat, lng]),
            { color: "#EA580C", weight: 4 },
          )
          .addTo(map);
        setEta({
          km: result.distance / 1000,
          minutes: Math.max(1, Math.round(result.duration / 60)),
          road: true,
        });
      })
      .catch(() => {})
      .finally(() => clearTimeout(timeout));
    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  }, [
    mapVersion,
    fix,
    scope,
    status,
    pickupLat,
    pickupLng,
    dropoffLat,
    dropoffLng,
  ]);

  return (
    <section className="rounded-xl overflow-hidden border border-light-outline-variant">
      <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs inline-flex gap-1 items-center">
          <Radio className="w-3 h-3" />
          {fix
            ? "GPS diperbarui " +
              Math.max(0, Math.floor((now - fix.timestamp) / 1000)) +
              " dtk lalu"
            : active
              ? "GPS belum tersedia / kedaluwarsa"
              : "Peta rute"}
        </span>
        <button
          type="button"
          className="text-xs flex gap-1 items-center"
          onClick={() =>
            mapRef.current?.fitBounds(
              [
                [pickupLat, pickupLng],
                [dropoffLat, dropoffLng],
                ...(fix ? [[fix.lat, fix.lng] as [number, number]] : []),
              ],
              { padding: [36, 36], maxZoom: 16 },
            )
          }
        >
          <Crosshair className="w-3 h-3" />
          Pusatkan
        </button>
        {eta ? (
          <span className="text-xs text-light-on-surface-variant">
            {eta.road ? "Perkiraan rute jalan" : "Perkiraan garis lurus"}:{" "}
            {eta.km.toFixed(1)} km, ±{eta.minutes} menit
          </span>
        ) : null}
      </div>
      {mapError ? (
        <p role="status" className="p-3 text-sm">
          Peta belum dapat dimuat. Alamat pengantaran tetap tersedia di detail
          pesanan.
        </p>
      ) : null}
      <div ref={container} className="h-56 w-full relative z-0" />
    </section>
  );
}
