"use client";

import React, { useEffect, useRef, useState } from "react";
import { Crosshair, Radio } from "lucide-react";
import "leaflet/dist/leaflet.css";
import type L from "leaflet";
import { supabase } from "@/lib/supabase/client";
import { getOrderDriverLocation } from "@/lib/supabase/queries/customer";
import { haversineKm } from "@/lib/utils/distance";

interface OrderTrackerProps {
  orderId: string;
  status: string;
  hasDriver: boolean;
  pickupLat: number;
  pickupLng: number;
  pickupLabel: string;
  dropoffLat: number;
  dropoffLng: number;
  dropoffLabel: string;
}

interface LatLngPoint {
  lat: number;
  lng: number;
}

function makeDivIcon(
  leaflet: typeof L,
  label: string,
  bgColor: string,
  textColor: string,
  pulse = false
) {
  return leaflet.divIcon({
    className: "custom-order-tracker-pin",
    html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;">
      ${
        pulse
          ? `<span style="position:absolute;width:36px;height:36px;border-radius:9999px;background:${bgColor};opacity:0.35;animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>`
          : ""
      }
      <div style="position:relative;min-width:28px;height:28px;padding:0 8px;border-radius:9999px;background:${bgColor};color:${textColor};border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;white-space:nowrap;">${label}</div>
    </div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

async function fetchOsrmRoute(
  points: LatLngPoint[]
): Promise<{ coords: [number, number][]; distanceKm: number; durationMin: number } | null> {
  if (points.length < 2) return null;
  const coordStr = points.map((p) => `${p.lng},${p.lat}`).join(";");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: { coordinates: [number, number][] };
      }>;
    };
    const route = json.routes?.[0];
    if (!route?.geometry?.coordinates?.length) return null;
    return {
      coords: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      distanceKm: route.distance / 1000,
      durationMin: Math.max(1, Math.round(route.duration / 60)),
    };
  } catch {
    return null;
  }
}

export function OrderTracker({
  orderId,
  status,
  hasDriver,
  pickupLat,
  pickupLng,
  pickupLabel,
  dropoffLat,
  dropoffLng,
  dropoffLabel,
}: OrderTrackerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const leafletRef = useRef<typeof L | null>(null);
  const driverMarkerRef = useRef<L.Marker | null>(null);
  const routeLayerRef = useRef<L.Polyline | null>(null);
  const lastRouteFetchRef = useRef<{ lat: number; lng: number; ts: number }>({
    lat: 0,
    lng: 0,
    ts: 0,
  });

  const [driverPos, setDriverPos] = useState<LatLngPoint | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [etaInfo, setEtaInfo] = useState<{
    distanceKm: number;
    durationMin: number;
  } | null>(null);

  // 1. Inisialisasi peta Leaflet
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    let cancelled = false;

    import("leaflet").then((mod) => {
      if (cancelled || !containerRef.current) return;
      const leaflet = mod.default ?? mod;
      leafletRef.current = leaflet;

      const map = leaflet.map(containerRef.current, {
        zoomControl: false,
        attributionControl: false,
      });

      leaflet
        .tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
        })
        .addTo(map);

      leaflet
        .marker([pickupLat, pickupLng], {
          icon: makeDivIcon(leaflet, "Warung", "#EA580C", "#FFFFFF"),
        })
        .addTo(map)
        .bindPopup(pickupLabel);

      leaflet
        .marker([dropoffLat, dropoffLng], {
          icon: makeDivIcon(leaflet, "Tujuan", "#0F172A", "#FFFFFF"),
        })
        .addTo(map)
        .bindPopup(dropoffLabel);

      const bounds = leaflet.latLngBounds([
        [pickupLat, pickupLng],
        [dropoffLat, dropoffLng],
      ]);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
      mapRef.current = map;
    });

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      driverMarkerRef.current = null;
      routeLayerRef.current = null;
    };
  }, [pickupLat, pickupLng, pickupLabel, dropoffLat, dropoffLng, dropoffLabel]);

  // 2. Ambil posisi awal driver dari DB + subscribe Broadcast realtime
  useEffect(() => {
    if (!hasDriver || !["cooking", "ready", "delivering"].includes(status)) {
      setDriverPos(null);
      setLiveConnected(false);
      return;
    }

    let active = true;

    const loadInitial = () => {
      getOrderDriverLocation(orderId)
        .then((loc) => {
          if (active && loc) setDriverPos(loc);
        })
        .catch(() => {});
    };

    loadInitial();
    const pollTimer = setInterval(loadInitial, 15000);

    const channel = supabase
      .channel(`order-tracking-${orderId}`)
      .on("broadcast", { event: "driver_location" }, (msg) => {
        const p = msg.payload as { lat?: unknown; lng?: unknown } | undefined;
        if (typeof p?.lat === "number" && typeof p?.lng === "number") {
          setDriverPos({ lat: p.lat, lng: p.lng });
          setLiveConnected(true);
        }
      })
      .subscribe((subStatus) => {
        if (active && subStatus === "SUBSCRIBED") {
          setLiveConnected(true);
        }
      });

    return () => {
      active = false;
      clearInterval(pollTimer);
      supabase.removeChannel(channel);
    };
  }, [orderId, hasDriver, status]);

  // 3. Perbarui marker driver & gambar rute jalan (OSRM + fallback)
  useEffect(() => {
    const map = mapRef.current;
    const leaflet = leafletRef.current;
    if (!map || !leaflet) return;

    if (driverPos) {
      if (driverMarkerRef.current) {
        driverMarkerRef.current.setLatLng([driverPos.lat, driverPos.lng]);
      } else {
        driverMarkerRef.current = leaflet
          .marker([driverPos.lat, driverPos.lng], {
            icon: makeDivIcon(leaflet, "Driver", "#F59E0B", "#0F172A", true),
            zIndexOffset: 1000,
          })
          .addTo(map)
          .bindPopup("Posisi Driver Saat Ini");
      }
    } else if (driverMarkerRef.current) {
      driverMarkerRef.current.remove();
      driverMarkerRef.current = null;
    }

    // Tentukan waypoints rute
    const waypoints: LatLngPoint[] = driverPos
      ? status === "delivering"
        ? [driverPos, { lat: dropoffLat, lng: dropoffLng }]
        : [
            driverPos,
            { lat: pickupLat, lng: pickupLng },
            { lat: dropoffLat, lng: dropoffLng },
          ]
      : [
          { lat: pickupLat, lng: pickupLng },
          { lat: dropoffLat, lng: dropoffLng },
        ];

    const now = Date.now();
    const prev = lastRouteFetchRef.current;
    const movedKm = driverPos
      ? haversineKm(prev.lat, prev.lng, driverPos.lat, driverPos.lng)
      : 1;
    const shouldFetchRoute =
      !routeLayerRef.current ||
      (driverPos && (movedKm >= 0.05 || now - prev.ts >= 15000));

    if (!shouldFetchRoute) return;

    lastRouteFetchRef.current = {
      lat: driverPos?.lat ?? pickupLat,
      lng: driverPos?.lng ?? pickupLng,
      ts: now,
    };

    let cancelled = false;
    fetchOsrmRoute(waypoints).then((res) => {
      if (cancelled || !mapRef.current || !leafletRef.current) return;

      if (routeLayerRef.current) {
        routeLayerRef.current.remove();
        routeLayerRef.current = null;
      }

      if (res) {
        routeLayerRef.current = leafletRef.current
          .polyline(res.coords, {
            color: "#EA580C",
            weight: 4,
            opacity: 0.9,
          })
          .addTo(mapRef.current);
        setEtaInfo({
          distanceKm: res.distanceKm,
          durationMin: res.durationMin,
        });
      } else {
        const fallbackCoords: [number, number][] = waypoints.map((p) => [
          p.lat,
          p.lng,
        ]);
        routeLayerRef.current = leafletRef.current
          .polyline(fallbackCoords, {
            color: "#EA580C",
            weight: 3,
            dashArray: "6 6",
            opacity: 0.85,
          })
          .addTo(mapRef.current);

        const target =
          status === "delivering"
            ? { lat: dropoffLat, lng: dropoffLng }
            : { lat: pickupLat, lng: pickupLng };
        const origin = driverPos ?? { lat: pickupLat, lng: pickupLng };
        const dist = haversineKm(origin.lat, origin.lng, target.lat, target.lng);
        setEtaInfo({
          distanceKm: dist,
          durationMin: Math.max(2, Math.round((dist / 25) * 60)),
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [driverPos, status, pickupLat, pickupLng, dropoffLat, dropoffLng]);

  const handleRecenter = () => {
    const map = mapRef.current;
    const leaflet = leafletRef.current;
    if (!map || !leaflet) return;
    const pts: [number, number][] = [
      [pickupLat, pickupLng],
      [dropoffLat, dropoffLng],
    ];
    if (driverPos) pts.push([driverPos.lat, driverPos.lng]);
    map.fitBounds(leaflet.latLngBounds(pts), { padding: [36, 36], maxZoom: 16 });
  };

  return (
    <section className="rounded-xl overflow-hidden border border-light-outline-variant bg-light-surface-container-low">
      <div className="px-gutter-md py-2.5 border-b border-light-outline-variant flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              driverPos && liveConnected
                ? "bg-emerald-50 text-emerald-700"
                : "bg-amber-50 text-amber-700"
            }`}
          >
            <Radio
              className={`w-3 h-3 ${
                driverPos && liveConnected ? "animate-pulse" : ""
              }`}
            />
            {driverPos ? "Live GPS" : hasDriver ? "Menunggu GPS Driver" : "Peta Rute"}
          </span>
          {etaInfo ? (
            <span className="font-body text-xs text-light-on-surface-variant truncate tabular-nums">
              ±{etaInfo.distanceKm.toFixed(1)} km · ±{etaInfo.durationMin} mnt
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={handleRecenter}
          className="inline-flex items-center gap-1 rounded-full bg-light-surface-container px-2.5 py-1 text-[11px] font-semibold text-light-on-surface cursor-pointer shrink-0"
        >
          <Crosshair className="w-3 h-3" />
          Pusatkan
        </button>
      </div>

      <div ref={containerRef} className="w-full h-56 z-0 relative" />
    </section>
  );
}
