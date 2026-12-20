"use client";

import React, { useEffect, useRef, useState } from "react";
import { Search, Navigation, Loader2, MapPin, Link2, Move, Check, X } from "lucide-react";
import "leaflet/dist/leaflet.css";
import type L from "leaflet";
import { supabase } from "@/lib/supabase/client";

export interface PickedLocation {
  lat: number;
  lng: number;
  address: string;
}

interface NominatimResult {
  place_id: string | number;
  display_name: string;
  lat: string;
  lon: string;
  addresstype?: string;
  precision?: "house" | "street";
}

interface GeocodeFunctionResult {
  lat?: number;
  lng?: number;
  address?: string;
  precision?: "house" | "street" | "area";
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_id?: number;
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

function normalizeAddressQuery(raw: string): {
  expanded: string;
  withoutHouseNumber: string;
} {
  const expanded = raw
    .replace(/\b(jln\.?|jl\.?)\s+/gi, "Jalan ")
    .replace(/\b(gg\.?)\s+/gi, "Gang ")
    .replace(/\s+/g, " ")
    .trim();

  const withoutHouseNumber = expanded
    .replace(/\b(no\.?|nomor)\s*\d+[a-zA-Z]?\b/gi, "")
    .replace(/\b(rt|rw)\.?\s*\d+\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  return { expanded, withoutHouseNumber };
}

function formatPhotonLabel(p: PhotonFeature["properties"]): string {
  const parts = [
    p.name || p.street,
    p.housenumber ? `No. ${p.housenumber}` : null,
    p.district,
    p.city || p.county,
    p.state,
  ].filter(Boolean);
  return Array.from(new Set(parts)).join(", ");
}

interface Coords {
  lat: number;
  lng: number;
}

// Ordered from most specific (Google Maps URL formats) to least specific (plain "lat, lng" text).
const COORD_PATTERNS: RegExp[] = [
  // .../data=!4m6!3m5!1s0x...!8m2!3d3.59123!4d98.67123 (pin sebenarnya)
  /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  // ?q=3.59123,98.67123 (also %2C encoded)
  /[?&](?:q|query|ll|sll|center|destination|daddr)=(-?\d{1,3}\.\d+)(?:%2C|,)(-?\d{1,3}\.\d+)/i,
  // https://www.google.com/maps/place/.../@3.59123,98.67123,17z (pusat viewport)
  /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/,
  // Share text: "Jl. Laksana No.98, Medan 3.59123, 98.67123"
  /(-?\d{1,3}\.\d{3,})\s*[,;]\s*(-?\d{1,3}\.\d{3,})/,
];

const HOUSE_NUMBER_PATTERN = /\b(?:no\.?|nomor)\s*(\d+[a-zA-Z]?)\b/i;

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  parentSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", onParentAbort);
  }
}

function extractCoords(raw: string): Coords | null {
  if (!raw) return null;
  let text = raw;
  try {
    text = decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    text = raw;
  }

  for (const pattern of COORD_PATTERNS) {
    const match = text.match(pattern);
    if (!match) continue;
    const lat = parseFloat(match[1]);
    const lng = parseFloat(match[2]);
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    return { lat, lng };
  }
  return null;
}

function isShortMapLink(raw: string): boolean {
  return /(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)/i.test(raw);
}

// Pick the human-readable line from pasted Google Maps share text (coordinates/link lines excluded).
function extractAddressLabel(raw: string): string | null {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (/^https?:\/\//i.test(line)) continue;
    const coordIndex = line.search(/\(?-?\d{1,3}\.\d{3,}\s*[,;]\s*-?\d{1,3}\.\d{3,}\)?/);
    const label = (coordIndex >= 0 ? line.slice(0, coordIndex) : line)
      .replace(/[(\s,;·|\-]+$/, "")
      .trim();
    if (label.length >= 5) return label;
  }
  return null;
}

function appendHouseNumber(address: string, houseNumber: string | null | undefined): string {
  const trimmed = address.trim();
  if (!houseNumber) return trimmed;
  const housePattern = new RegExp(`\\b(?:no\\.?|nomor)\\s*${houseNumber}\\b`, "i");
  if (housePattern.test(trimmed)) return trimmed;

  const parts = trimmed.split(",");
  parts[0] = `${parts[0].trim()} No. ${houseNumber}`;
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}

interface MapPickerProps {
  lat: number;
  lng: number;
  address: string;
  onChange: (loc: PickedLocation) => void;
  heightClass?: string;
}

export function MapPicker({
  lat,
  lng,
  address,
  onChange,
  heightClass = "h-52",
}: MapPickerProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const coordsRef = useRef({ lat, lng });
  coordsRef.current = { lat, lng };

  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [reversing, setReversing] = useState(false);
  const [refining, setRefining] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [suggestions, setSuggestions] = useState<NominatimResult[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteValue, setPasteValue] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [pinHint, setPinHint] = useState<{
    kind: "house" | "street" | "manual";
    houseNumber?: string | null;
  } | null>(null);
  const desiredZoomRef = useRef(16);
  const houseNumberRef = useRef<string | null>(null);

  const reverseGeocode = async (
    nextLat: number,
    nextLng: number,
    houseNumber?: string | null
  ) => {
    setReversing(true);
    try {
      const res = await fetchWithTimeout(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${nextLat}&lon=${nextLng}&accept-language=id`,
        5000
      );
      if (!res.ok) throw new Error("Reverse geocode gagal");
      const data = (await res.json()) as { display_name?: string };
      const resolvedAddress =
        data.display_name ||
        `Titik Peta (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})`;
      onChangeRef.current({
        lat: nextLat,
        lng: nextLng,
        address: appendHouseNumber(resolvedAddress, houseNumber),
      });
    } catch {
      onChangeRef.current({
        lat: nextLat,
        lng: nextLng,
        address: appendHouseNumber(
          address || `Titik Peta (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})`,
          houseNumber
        ),
      });
    } finally {
      setReversing(false);
    }
  };

  // Initialize Leaflet Map once on mount
  useEffect(() => {
    let mounted = true;
    let mapInstance: L.Map | null = null;

    async function initMap() {
      if (!mapContainerRef.current || mapRef.current) return;
      const leaflet = (await import("leaflet")).default;
      if (!mounted || !mapContainerRef.current) return;

      mapInstance = leaflet.map(mapContainerRef.current, {
        center: [lat, lng],
        zoom: 16,
        zoomControl: true,
      });

      leaflet
        .tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
          maxZoom: 19,
        })
        .addTo(mapInstance);

      const pinIcon = leaflet.divIcon({
        className: "custom-leaflet-pin",
        html: `<div style="width:32px;height:32px;border-radius:9999px;background:#1A1A1A;border:3px solid #F6B900;box-shadow:0 4px 12px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;">
          <div style="width:8px;height:8px;border-radius:9999px;background:#F6B900;"></div>
        </div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const marker = leaflet
        .marker([lat, lng], {
          draggable: true,
          icon: pinIcon,
        })
        .addTo(mapInstance);

      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        setPinHint({ kind: "manual", houseNumber: houseNumberRef.current });
        reverseGeocode(pos.lat, pos.lng, houseNumberRef.current);
      });

      mapInstance.on("click", (e: L.LeafletMouseEvent) => {
        marker.setLatLng(e.latlng);
        setPinHint({ kind: "manual", houseNumber: houseNumberRef.current });
        reverseGeocode(e.latlng.lat, e.latlng.lng, houseNumberRef.current);
      });

      mapRef.current = mapInstance;
      markerRef.current = marker;

      // Ensure tiles render properly inside modals
      setTimeout(() => {
        mapInstance?.invalidateSize();
      }, 200);
    }

    initMap();

    return () => {
      mounted = false;
      if (mapInstance) {
        mapInstance.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external lat/lng changes (e.g. GPS or autocomplete selection)
  useEffect(() => {
    if (mapRef.current && markerRef.current) {
      const current = markerRef.current.getLatLng();
      if (
        Math.abs(current.lat - lat) > 0.00001 ||
        Math.abs(current.lng - lng) > 0.00001
      ) {
        markerRef.current.setLatLng([lat, lng]);
        mapRef.current.setView([lat, lng], desiredZoomRef.current, { animate: true });
      }
    }
  }, [lat, lng]);

  // Debounced address search (Photon -> Nominatim -> Supabase Edge Function `geocode`)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setHasSearched(false);
      setSearching(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      if (cancelled) return;
      setSearching(true);
      setHasSearched(false);
      try {
        const { lat: biasLat, lng: biasLng } = coordsRef.current;
        const { expanded, withoutHouseNumber } = normalizeAddressQuery(q);
        const searchTerms = Array.from(
          new Set([expanded, withoutHouseNumber].filter((t) => t.length >= 3))
        );

        let results: NominatimResult[] = [];

        // 1. Try Photon (tolerates house numbers & biases to current map lat/lng)
        for (const term of searchTerms) {
          if (cancelled) break;
          try {
            const photonRes = await fetchWithTimeout(
              `https://photon.komoot.io/api/?q=${encodeURIComponent(
                term
              )}&lat=${biasLat}&lon=${biasLng}&limit=6`,
              4000,
              controller.signal
            );
            if (!photonRes.ok) break;
            const photonJson = (await photonRes.json()) as {
              features?: PhotonFeature[];
            };
            const mapped = (photonJson.features ?? [])
              .filter((f) => {
                const c = f.properties.country?.toLowerCase();
                return !c || c.includes("indonesia");
              })
              .map((f, idx) => ({
                place_id: `photon-${f.properties.osm_id ?? idx}-${idx}`,
                display_name: formatPhotonLabel(f.properties),
                lat: String(f.geometry.coordinates[1]),
                lon: String(f.geometry.coordinates[0]),
                precision: f.properties.housenumber ? ("house" as const) : ("street" as const),
              }))
              .filter((r) => r.display_name.length > 0);

            if (mapped.length > 0) {
              results = mapped;
              break;
            }
          } catch {
            // Photon timeout / blocked — langsung lanjut ke Nominatim
            break;
          }
        }

        // 2. Fallback to Nominatim if Photon returned nothing or timed out
        if (results.length === 0 && !cancelled) {
          for (const term of searchTerms) {
            if (cancelled) break;
            try {
              const nomRes = await fetchWithTimeout(
                `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=id&limit=5&accept-language=id&q=${encodeURIComponent(
                  term
                )}`,
                4500,
                controller.signal
              );
              if (!nomRes.ok) break;
              const nomData = (await nomRes.json()) as NominatimResult[];
              if (nomData.length > 0) {
                results = nomData.map((item) => ({
                  ...item,
                  precision: ["house", "building", "address", "place"].includes(
                    item.addresstype ?? ""
                  )
                    ? ("house" as const)
                    : ("street" as const),
                }));
                break;
              }
            } catch {
              break;
            }
          }
        }

        // 3. Fallback terakhir: Supabase Edge Function `geocode` (server-side, lolos blokir/CORS browser)
        if (results.length === 0 && !cancelled) {
          try {
            const edgePromise = supabase.functions.invoke("geocode", {
              body: { query: q, lat: biasLat, lng: biasLng },
            });
            const timeoutPromise = new Promise<{ data: null; error: Error }>(
              (resolve) =>
                setTimeout(
                  () => resolve({ data: null, error: new Error("timeout") }),
                  5000
                )
            );
            const { data, error } = await Promise.race([
              edgePromise,
              timeoutPromise,
            ]);
            const geo = !error ? (data as GeocodeFunctionResult | null) : null;
            if (
              geo &&
              typeof geo.lat === "number" &&
              typeof geo.lng === "number" &&
              geo.address
            ) {
              results = [
                {
                  place_id: `edge-${geo.lat}-${geo.lng}`,
                  display_name: geo.address,
                  lat: String(geo.lat),
                  lon: String(geo.lng),
                  precision: geo.precision === "house" ? "house" : "street",
                },
              ];
            }
          } catch {
            // abaikan jika Edge Function tidak tersedia
          }
        }

        if (!cancelled) {
          setSuggestions(results);
          setShowDropdown(true);
          setHasSearched(true);
        }
      } catch {
        if (!cancelled) {
          setSuggestions([]);
          setShowDropdown(true);
          setHasSearched(true);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
      setSearching(false);
    };
  }, [searchQuery]);

  const handleApplyPastedText = (raw: string) => {
    const coords = extractCoords(raw);
    if (!coords) {
      setPasteError(
        isShortMapLink(raw)
          ? "Link pendek Google Maps tidak bisa dibaca langsung. Buka link-nya sampai lokasi tampil, tahan titiknya, lalu salin koordinat (contoh: 3.59521, 98.67120)."
          : "Koordinat tidak ditemukan. Salin teks lokasi dari Google Maps yang berisi angka seperti 3.59521, 98.67120."
      );
      return;
    }

    const houseNumber = raw.match(HOUSE_NUMBER_PATTERN)?.[1] ?? null;
    const label = extractAddressLabel(raw);
    houseNumberRef.current = houseNumber;

    setPasteError(null);
    setPasteOpen(false);
    setPasteValue("");
    setShowDropdown(false);
    setSuggestions([]);
    setSearchQuery("");

    if (label) {
      onChange({ lat: coords.lat, lng: coords.lng, address: appendHouseNumber(label, houseNumber) });
    } else {
      reverseGeocode(coords.lat, coords.lng, houseNumber);
    }
    desiredZoomRef.current = 17;
    setPinHint({ kind: "house", houseNumber });
  };

  const handleSelectSuggestion = async (item: NominatimResult) => {
    const nextLat = parseFloat(item.lat);
    const nextLng = parseFloat(item.lon);
    const query = searchQuery;
    const houseNumber = query.match(HOUSE_NUMBER_PATTERN)?.[1] ?? null;
    const finalAddress = appendHouseNumber(item.display_name, houseNumber);
    houseNumberRef.current = houseNumber;
    setShowDropdown(false);
    setSearchQuery("");
    desiredZoomRef.current = item.precision === "house" ? 17 : 18;
    setPinHint({ kind: item.precision ?? "street", houseNumber });
    onChange({
      lat: nextLat,
      lng: nextLng,
      address: finalAddress,
    });

    // Hasil masih level jalan padahal ada nomor rumah: minta Edge Function
    // `geocode` mengecek titik presisi (Photon -> Google bila perlu).
    if (!houseNumber || item.precision === "house") return;

    setRefining(true);
    try {
      const { data, error } = await supabase.functions.invoke("geocode", {
        body: { query, lat: nextLat, lng: nextLng },
      });
      if (error) return;

      const refined = data as GeocodeFunctionResult | null;
      if (
        refined?.precision !== "house" ||
        typeof refined.lat !== "number" ||
        typeof refined.lng !== "number"
      ) {
        return;
      }

      desiredZoomRef.current = 17;
      setPinHint({ kind: "house", houseNumber });
      onChange({
        lat: refined.lat,
        lng: refined.lng,
        address: appendHouseNumber(refined.address ?? finalAddress, houseNumber),
      });
    } catch {
      // Function belum di-deploy / offline: pertahankan hasil pencarian biasa.
    } finally {
      setRefining(false);
    }
  };

  const handleUseGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        setLocatingGps(false);
        desiredZoomRef.current = 17;
        setPinHint({ kind: "manual" });
        reverseGeocode(nextLat, nextLng);
      },
      () => {
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="flex flex-col gap-2">
      {/* Search Bar + GPS */}
      <div className="relative">
        <div className="flex items-center gap-2">
          <label className="flex-1 flex items-center gap-2 rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2 focus-within:border-ink">
            {searching ? (
              <Loader2 className="w-4 h-4 animate-spin text-brand-gold shrink-0" />
            ) : (
              <Search className="w-4 h-4 text-light-on-surface-variant shrink-0" />
            )}
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => {
                if (suggestions.length > 0) setShowDropdown(true);
              }}
              placeholder="Cari nama jalan, gedung, atau area..."
              className="w-full bg-transparent border-0 p-0 font-body text-body-sm text-light-on-surface focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSuggestions([]);
                  setShowDropdown(false);
                  setHasSearched(false);
                  setSearching(false);
                }}
                aria-label="Hapus pencarian"
                className="text-light-on-surface-variant hover:text-ink cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            ) : null}
          </label>
          <button
            type="button"
            disabled={locatingGps}
            onClick={handleUseGps}
            className="px-3 py-2 rounded-xl bg-ink text-on-ink inline-flex items-center gap-1 font-label text-label-sm cursor-pointer shrink-0 disabled:opacity-60"
          >
            {locatingGps ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Navigation className="w-3.5 h-3.5 text-brand-gold" />
            )}
            <span>GPS</span>
          </button>
        </div>

        {/* Autocomplete Dropdown */}
        {showDropdown && suggestions.length > 0 ? (
          <div className="absolute left-0 right-0 top-full mt-1 z-[1000] rounded-xl bg-light-surface-container-lowest border border-light-outline-variant shadow-lg max-h-48 overflow-y-auto">
            {suggestions.map((item) => (
              <button
                key={item.place_id}
                type="button"
                onClick={() => handleSelectSuggestion(item)}
                className="w-full text-left px-3 py-2.5 hover:bg-light-surface-container-low border-b last:border-b-0 border-light-outline-variant flex items-start gap-2 cursor-pointer"
              >
                <MapPin className="w-4 h-4 text-brand-gold shrink-0 mt-0.5" />
                <span className="font-body text-body-sm text-light-on-surface line-clamp-2">
                  {item.display_name}
                </span>
              </button>
            ))}
          </div>
        ) : showDropdown && hasSearched && !searching && searchQuery.trim().length >= 3 ? (
          <div className="absolute left-0 right-0 top-full mt-1 z-[1000] rounded-xl bg-light-surface-container-lowest border border-light-outline-variant shadow-lg p-3 text-xs text-light-on-surface-variant">
            Jalan tidak ditemukan di peta. Coba ketik nama jalan tanpa nomor rumah, atau geser pin langsung di peta.
          </div>
        ) : null}
      </div>

      {/* Tempel link/koordinat Google Maps */}
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            setPasteOpen((prev) => !prev);
            setPasteError(null);
          }}
          className="self-start inline-flex items-center gap-1 font-label text-label-sm text-light-primary underline underline-offset-2 cursor-pointer"
        >
          <Link2 className="w-3.5 h-3.5" />
          {pasteOpen ? "Tutup tempel link Maps" : "Punya titik presisi? Tempel link Google Maps"}
        </button>

        {pasteOpen ? (
          <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-2.5 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={pasteValue}
                onChange={(e) => {
                  setPasteValue(e.target.value);
                  setPasteError(null);
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData("text");
                  if (!pasted) return;
                  e.preventDefault();
                  setPasteValue(pasted);
                  handleApplyPastedText(pasted);
                }}
                placeholder="Tempel di sini (Ctrl+V)..."
                className="flex-1 min-w-0 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant px-2.5 py-1.5 font-body text-body-sm text-light-on-surface focus:outline-none focus:border-ink"
              />
              <button
                type="button"
                disabled={!pasteValue.trim()}
                onClick={() => handleApplyPastedText(pasteValue)}
                className="px-3 py-1.5 rounded-lg bg-ink text-on-ink font-label text-label-sm cursor-pointer shrink-0 disabled:opacity-50"
              >
                Terapkan
              </button>
            </div>
            <p className="font-body text-[11px] text-light-on-surface-variant">
              Buka Google Maps → pilih titik rumah → Bagikan/Salin → tempel teks atau link-nya di sini.
            </p>
            {pasteError ? (
              <p className="font-body text-[11px] text-light-error">{pasteError}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Interactive Leaflet Map */}
      <div className="relative isolate rounded-xl overflow-hidden border border-light-outline-variant">
        <div ref={mapContainerRef} className={`w-full ${heightClass} z-0`} />
        {pinHint ? (
          <div
            className={`absolute top-2 left-2 right-2 z-[400] rounded-lg px-2.5 py-2 flex items-start gap-2 shadow-md ${
              pinHint.kind === "street"
                ? "bg-brand-gold text-on-brand-gold"
                : "bg-success text-on-success"
            }`}
          >
            {pinHint.kind === "street" ? (
              <Move className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <p className="font-label text-label-sm leading-snug">
              {pinHint.kind === "street"
                ? `Pin masih di tengah jalan. Geser ke depan rumah${
                    pinHint.houseNumber ? ` No. ${pinHint.houseNumber}` : ""
                  } — ongkir dihitung dari titik ini.`
                : pinHint.kind === "house"
                ? "Titik sudah sesuai lokasi. Cek sekali lagi sebelum menyimpan."
                : "Titik dipilih manual. Pastikan pin tepat di atas rumah."}
            </p>
          </div>
        ) : null}
        {reversing ? (
          <div className="absolute bottom-2 left-2 z-[400] rounded-full bg-ink/85 text-on-ink px-3 py-1 font-label text-label-sm inline-flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin text-brand-gold" />
            Mengambil nama alamat...
          </div>
        ) : (
          <div className="absolute bottom-2 left-2 z-[400] rounded-full bg-ink/80 text-on-ink px-2.5 py-1 font-body text-[11px] pointer-events-none">
            Geser pin atau ketuk peta untuk sesuaikan titik
          </div>
        )}
        {refining ? (
          <div className="absolute bottom-2 right-2 z-[400] rounded-full bg-ink/90 text-on-ink px-3 py-1 font-label text-label-sm inline-flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin text-brand-gold" />
            Mencari titik nomor rumah...
          </div>
        ) : null}
      </div>
    </div>
  );
}
