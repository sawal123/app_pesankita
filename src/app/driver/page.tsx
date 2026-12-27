"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BellRing,
  Store,
  MapPin,
  Power,
  Radio,
  Loader2,
  Navigation,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { DriverStateGate } from "@/components/driver/DriverStateGate";
import { useDriverContext } from "@/lib/store/use-driver-context";
import { supabase } from "@/lib/supabase/client";
import {
  claimDriverOrder,
  getAvailableOrdersForDriver,
  getDriverActiveOrder,
  getDriverTodayMetrics,
  getNearbyActiveBranches,
  toggleDriverOnline,
  type DriverOrderRow,
  type NearbyBranchRow,
} from "@/lib/supabase/queries/driver";
import { formatIDR } from "@/lib/utils/format";
import { haversineKm } from "@/lib/utils/distance";
import { playOrderAlarm, stopOrderAlarm } from "@/lib/utils/order-sound";

const SCAN_RADIUS_OPTIONS = [5, 10, 15, 20, 30] as const;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function DriverHomePage() {
  const router = useRouter();
  const {
    user,
    profile,
    driver,
    setDriver,
    loading: ctxLoading,
    error: ctxError,
    reloadDriver,
  } = useDriverContext();

  const [togglingOnline, setTogglingOnline] = useState(false);
  const [metrics, setMetrics] = useState({ todayEarnings: 0, tripCount: 0 });
  const [availableOrders, setAvailableOrders] = useState<DriverOrderRow[]>([]);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [activeOrder, setActiveOrder] = useState<DriverOrderRow | null>(null);
  const [nearbyBranches, setNearbyBranches] = useState<NearbyBranchRow[]>([]);
  const [scanRadiusKm, setScanRadiusKm] = useState<number>(5);
  const [scanningBranches, setScanningBranches] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const knownOrderIdsRef = useRef<Set<string> | null>(null);
  const skippedIdsRef = useRef<Set<string>>(new Set());
  const scanRadiusRef = useRef<number>(5);

  const skippedStorageKey = driver
    ? `kitapesan_driver_rejected_orders_${driver.id}`
    : null;

  useEffect(() => {
    if (!skippedStorageKey) return;
    try {
      const raw = localStorage.getItem(skippedStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (id): id is string => typeof id === "string"
          );
          setSkippedIds(valid);
          skippedIdsRef.current = new Set(valid);
        }
      }
    } catch {
      // Ignore storage read error
    }
  }, [skippedStorageKey]);

  const handleSkipOrder = useCallback(
    (orderId: string) => {
      stopOrderAlarm();
      setSkippedIds((prev) => {
        if (prev.includes(orderId)) return prev;
        const next = [...prev, orderId].slice(-100);
        skippedIdsRef.current = new Set(next);
        if (skippedStorageKey) {
          try {
            localStorage.setItem(skippedStorageKey, JSON.stringify(next));
          } catch {
            // Ignore storage write error
          }
        }
        return next;
      });
    },
    [skippedStorageKey]
  );

  const loadDashboardData = useCallback(async () => {
    if (!driver || driver.status !== "active") return;
    setActionError(null);
    try {
      const driverCoords =
        driver.current_lat != null && driver.current_lng != null
          ? { lat: driver.current_lat, lng: driver.current_lng }
          : null;
      const [m, avail, active, branches] = await Promise.all([
        getDriverTodayMetrics(driver.id),
        getAvailableOrdersForDriver(),
        getDriverActiveOrder(driver.id),
        getNearbyActiveBranches(driverCoords, scanRadiusRef.current),
      ]);
      setMetrics(m);
      setAvailableOrders(avail);
      setActiveOrder(active);
      setNearbyBranches(branches);

      // Bunyikan dering alarm jika ada order baru masuk (yang belum ditolak) saat driver online
      const incomingIds = new Set(avail.map((o) => o.id));
      if (knownOrderIdsRef.current !== null && driver.is_online && !active) {
        const hasNewOrder = avail.some(
          (o) =>
            !knownOrderIdsRef.current!.has(o.id) &&
            !skippedIdsRef.current.has(o.id)
        );
        if (hasNewOrder) {
          playOrderAlarm();
        }
      }
      knownOrderIdsRef.current = incomingIds;
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Gagal memuat data order."
      );
    } finally {
      setLoadingData(false);
    }
  }, [driver]);

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([
        loadDashboardData(),
        new Promise((resolve) => setTimeout(resolve, 450)),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleChangeScanRadius = async (nextRadius: number) => {
    if (nextRadius === scanRadiusKm && !scanningBranches) return;
    setScanRadiusKm(nextRadius);
    scanRadiusRef.current = nextRadius;
    if (!driver || driver.current_lat == null || driver.current_lng == null) {
      return;
    }
    setScanningBranches(true);
    try {
      const branches = await getNearbyActiveBranches(
        { lat: driver.current_lat, lng: driver.current_lng },
        nextRadius
      );
      setNearbyBranches(branches);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Gagal memindai warung terdekat."
      );
    } finally {
      setScanningBranches(false);
    }
  };

  useEffect(() => {
    if (!driver || driver.status !== "active") return;
    setLoadingData(true);
    loadDashboardData();

    const channel = supabase
      .channel(`driver-orders-feed-${driver.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders",
        },
        () => {
          loadDashboardData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [driver, loadDashboardData]);

  const handleToggleOnline = async () => {
    if (!driver || togglingOnline) return;
    const nextOnline = !driver.is_online;
    setTogglingOnline(true);
    setActionError(null);

    const updateStatus = async (coords?: { lat: number; lng: number }) => {
      try {
        const updated = await toggleDriverOnline(driver.id, nextOnline, coords);
        setDriver({ ...driver, ...updated });
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : "Gagal mengubah status online."
        );
      } finally {
        setTogglingOnline(false);
      }
    };

    if (nextOnline && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          updateStatus({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          });
        },
        () => {
          updateStatus();
        },
        { timeout: 3000 }
      );
    } else {
      await updateStatus();
    }
  };

  const handleClaimOrder = async (orderId: string) => {
    stopOrderAlarm();
    setClaimingId(orderId);
    setActionError(null);
    try {
      await claimDriverOrder(orderId);
      router.push("/driver/active");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Gagal mengambil order."
      );
      setClaimingId(null);
      loadDashboardData();
    }
  };

  const visibleOrders = useMemo(
    () => availableOrders.filter((o) => !skippedIds.includes(o.id)),
    [availableOrders, skippedIds]
  );

  if (
    ctxLoading ||
    ctxError ||
    !user ||
    !driver ||
    driver.status !== "active"
  ) {
    return (
      <DriverStateGate
        loading={ctxLoading}
        isAuthenticated={Boolean(user)}
        driver={driver}
        requireActive={true}
        error={ctxError}
        onRetry={reloadDriver}
      />
    );
  }

  const displayName = profile?.full_name || "Mitra Driver";

  return (
    <MobileShell className="pb-24" onRefresh={loadDashboardData}>
      {/* Driver Header */}
      <header className="px-page-margin pt-gutter-lg pb-gutter-md flex items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-md min-w-0">
          <div className="w-11 h-11 rounded-full bg-ink text-brand-gold flex items-center justify-center font-headline text-title-md shrink-0">
            {getInitials(displayName)}
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-headline text-title-md text-light-on-surface truncate">
              {displayName}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant truncate">
              {driver.vehicle_brand} • {driver.plate_number}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={togglingOnline}
          onClick={handleToggleOnline}
          className={`shrink-0 inline-flex items-center gap-gutter-xs rounded-full px-gutter-md py-gutter-xs font-label text-label-md cursor-pointer transition-colors disabled:opacity-60 ${
            driver.is_online
              ? "bg-success text-on-success"
              : "bg-light-surface-container text-light-on-surface-variant border border-light-outline-variant"
          }`}
        >
          {togglingOnline ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : driver.is_online ? (
            <Radio className="w-4 h-4" />
          ) : (
            <Power className="w-4 h-4" />
          )}
          <span>{driver.is_online ? "Aktif" : "Offline"}</span>
        </button>
      </header>

      <main className="px-page-margin flex flex-col gap-gutter-xl">
        {actionError ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {actionError}
          </div>
        ) : null}

        {/* Today's Performance Metrics */}
        <section className="grid grid-cols-3 gap-gutter-md">
          <div className="rounded-xl bg-light-surface-container-low p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Hari Ini
            </span>
            <span className="font-headline text-title-md text-light-on-surface tabular-nums truncate">
              {formatIDR(metrics.todayEarnings)}
            </span>
          </div>
          <div className="rounded-xl bg-light-surface-container-low p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Pengantaran
            </span>
            <span className="font-headline text-title-md text-light-on-surface tabular-nums">
              {metrics.tripCount} Trip
            </span>
          </div>
          <Link
            href="/driver/wallet"
            className="rounded-xl bg-light-surface-container-low p-gutter-md flex flex-col gap-gutter-xs"
          >
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Dompet
            </span>
            <span className="inline-flex items-center gap-gutter-xs font-headline text-title-md text-light-on-surface tabular-nums truncate">
              <Wallet className="w-4 h-4 text-brand-gold shrink-0" />
              {formatIDR(Number(driver.wallet_balance))}
            </span>
          </Link>
        </section>

        {/* Active Delivery Banner */}
        {activeOrder ? (
          <section className="rounded-xl bg-ink text-on-ink p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold px-3 py-1 font-label text-label-sm">
                <Navigation className="w-3.5 h-3.5" />
                Pengantaran Berlangsung
              </span>
              <span className="font-mono text-mono-sm text-on-ink/80">
                {activeOrder.order_code}
              </span>
            </div>
            <div>
              <p className="font-label text-label-lg text-on-ink">
                {activeOrder.branch?.merchants?.name || "Warung"} —{" "}
                {activeOrder.branch?.branch_name}
              </p>
              <p className="font-body text-body-sm text-on-ink/80 truncate">
                Antar ke: {activeOrder.dropoff_address}
              </p>
            </div>
            <Link
              href="/driver/active"
              className="w-full inline-flex items-center justify-center rounded-full bg-brand-gold text-on-brand-gold py-2.5 font-label text-label-md"
            >
              Lanjutkan Pengantaran
            </Link>
          </section>
        ) : loadingData ? (
          <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Mencari order tersedia...</span>
          </div>
        ) : driver.is_online && visibleOrders.length > 0 ? (
          <div className="flex flex-col gap-gutter-md">
            {visibleOrders.map((order) => {
              const isClaiming = claimingId === order.id;
              return (
                <section
                  key={order.id}
                  className="rounded-xl bg-ink text-on-ink p-gutter-lg flex flex-col gap-gutter-lg"
                >
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="inline-flex items-center gap-gutter-xs rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-gutter-xs font-label text-label-sm">
                      <BellRing className="w-3.5 h-3.5" />
                      {order.status === "ready"
                        ? "Siap Diambil"
                        : "Sedang Dimasak"}
                    </span>
                    <span className="font-mono text-mono-sm text-on-ink/80 tabular-nums">
                      {order.order_code}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-body text-body-sm text-on-ink/80">
                        Ongkos Pengantaran
                      </span>
                      <span className="font-headline text-headline-lg text-brand-gold tabular-nums">
                        {formatIDR(Number(order.delivery_fee))}
                      </span>
                    </div>
                    <span className="font-label text-label-md text-on-ink tabular-nums">
                      Jarak {Number(order.distance_km).toFixed(1)} km
                    </span>
                  </div>

                  {/* Pickup & Dropoff Route */}
                  <div className="flex flex-col gap-gutter-md rounded-lg bg-dark-surface-container p-gutter-md">
                    <div className="flex items-start gap-gutter-md">
                      <Store className="w-5 h-5 text-brand-gold shrink-0 mt-0.5" />
                      <div className="flex flex-col gap-gutter-xs min-w-0">
                        <span className="font-label text-label-sm text-on-ink/80">
                          Ambil di Cabang
                        </span>
                        <span className="font-label text-label-lg text-on-ink">
                          {order.branch?.merchants?.name || "Warung"} —{" "}
                          {order.branch?.branch_name}
                        </span>
                        <span className="font-body text-body-sm text-on-ink/70 truncate">
                          {order.pickup_address}
                        </span>
                      </div>
                    </div>
                    <div className="h-px bg-dark-outline-variant" />
                    <div className="flex items-start gap-gutter-md">
                      <MapPin className="w-5 h-5 text-on-ink shrink-0 mt-0.5" />
                      <div className="flex flex-col gap-gutter-xs min-w-0">
                        <span className="font-label text-label-sm text-on-ink/80">
                          Antar ke Pembeli
                        </span>
                        <span className="font-label text-label-lg text-on-ink truncate">
                          {order.dropoff_address}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-gutter-md">
                    <button
                      type="button"
                      disabled={isClaiming}
                      onClick={() => handleSkipOrder(order.id)}
                      className="inline-flex items-center justify-center rounded-full bg-dark-surface-container-high text-on-ink px-gutter-lg py-gutter-md font-label text-label-md cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
                    >
                      Lewati
                    </button>
                    <button
                      type="button"
                      disabled={isClaiming}
                      onClick={() => handleClaimOrder(order.id)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold px-gutter-lg py-gutter-md font-label text-label-md cursor-pointer disabled:opacity-50"
                    >
                      {isClaiming ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : null}
                      Terima Order
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
            <p className="font-headline text-title-md text-light-on-surface">
              {driver.is_online
                ? "Menunggu Order Masuk..."
                : "Anda Sedang Offline"}
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              {driver.is_online
                ? "Tetap berada di dekat area warung ramai untuk mendapat order lebih cepat."
                : "Aktifkan status Online untuk mulai menerima orderan."}
            </p>
            {driver.is_online ? (
              <button
                type="button"
                disabled={refreshing}
                onClick={handleManualRefresh}
                className="inline-flex items-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold px-gutter-lg py-2 font-label text-label-sm mt-2 cursor-pointer active:scale-95 transition-all disabled:opacity-75"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
                />
                <span>
                  {refreshing ? "Memuat ulang..." : "Muat Ulang Order"}
                </span>
              </button>
            ) : null}
          </section>
        )}

        {/* Busy Branches Nearby (Radius 5 - 30 km) */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Cabang Buka Terdekat
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant shrink-0">
              {nearbyBranches.length} cabang (≤ {scanRadiusKm} km)
            </span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="font-label text-label-sm text-light-on-surface-variant shrink-0 mr-0.5">
              Radius:
            </span>
            {SCAN_RADIUS_OPTIONS.map((km) => {
              const active = scanRadiusKm === km;
              return (
                <button
                  key={km}
                  type="button"
                  disabled={scanningBranches}
                  onClick={() => handleChangeScanRadius(km)}
                  className={`shrink-0 rounded-full px-3 py-1 font-label text-label-sm transition-all active:scale-95 cursor-pointer disabled:opacity-60 ${
                    active
                      ? "bg-ink text-brand-gold"
                      : "bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant hover:text-light-on-surface"
                  }`}
                >
                  {km} km
                </button>
              );
            })}
          </div>

          {scanningBranches ? (
            <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Memindai warung dalam radius {scanRadiusKm} km...</span>
            </div>
          ) : nearbyBranches.length === 0 ? (
            <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg text-center font-body text-body-sm text-light-on-surface-variant">
              {driver.current_lat == null || driver.current_lng == null
                ? `Lokasi GPS belum tersimpan. Aktifkan status Online agar lokasi terdeteksi dan warung dalam radius ${scanRadiusKm} km tampil.`
                : `Belum ada cabang warung buka dalam radius ${scanRadiusKm} km dari lokasi Anda.`}
            </div>
          ) : (
            <div className="flex flex-col gap-gutter-sm">
              {nearbyBranches.map((branch) => {
                const distKm =
                  typeof branch.distance_km === "number"
                    ? branch.distance_km
                    : driver.current_lat != null && driver.current_lng != null
                    ? haversineKm(
                        driver.current_lat,
                        driver.current_lng,
                        branch.lat,
                        branch.lng
                      )
                    : null;
                return (
                  <div
                    key={branch.id}
                    className="rounded-xl bg-light-surface-container-low p-gutter-md flex items-center justify-between gap-gutter-md"
                  >
                    <div className="flex items-center gap-gutter-md min-w-0">
                      <span className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant inline-flex items-center justify-center shrink-0">
                        <Store className="w-4 h-4 text-light-on-surface" />
                      </span>
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <h3 className="font-label text-label-lg text-light-on-surface truncate">
                          {branch.merchants?.name || "Warung"} •{" "}
                          {branch.branch_name}
                        </h3>
                        <span className="font-body text-body-sm text-light-on-surface-variant truncate tabular-nums">
                          {distKm !== null ? `${distKm} km • ` : ""}
                          {branch.address_text}
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-success/15 text-success px-gutter-md py-1 font-label text-label-sm">
                      Buka
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <BottomNav role="driver" />
    </MobileShell>
  );
}
