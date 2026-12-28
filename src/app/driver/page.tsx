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
  Clock,
  ShieldAlert,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { DriverStateGate } from "@/components/driver/DriverStateGate";
import { useDriverContext } from "@/lib/store/use-driver-context";
import { supabase } from "@/lib/supabase/client";
import {
  getDriverActiveOrder,
  getDriverTodayMetrics,
  getMyActiveOrderOffers,
  getNearbyActiveBranches,
  respondDriverOffer,
  toggleDriverOnline,
  type DriverOrderOfferRow,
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

function formatCountdown(totalSec: number): string {
  const safe = Math.max(0, Math.ceil(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (
    typeof err === "object" &&
    err !== null &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string" &&
    (err as { message: string }).message.trim()
  ) {
    return (err as { message: string }).message;
  }
  return fallback;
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
  const [offers, setOffers] = useState<DriverOrderOfferRow[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeOrder, setActiveOrder] = useState<DriverOrderRow | null>(null);
  const [nearbyBranches, setNearbyBranches] = useState<NearbyBranchRow[]>([]);
  const [scanRadiusKm, setScanRadiusKm] = useState<number>(5);
  const [scanningBranches, setScanningBranches] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [respondingOfferId, setRespondingOfferId] = useState<string | null>(
    null
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [penaltyNotice, setPenaltyNotice] = useState<string | null>(null);
  const knownOfferIdsRef = useRef<Set<string> | null>(null);
  const expiredHandledRef = useRef<Set<string>>(new Set());
  const scanRadiusRef = useRef<number>(5);

  const loadDashboardData = useCallback(async () => {
    if (!driver || driver.status !== "active") return;
    setActionError(null);
    try {
      const driverCoords =
        driver.current_lat != null && driver.current_lng != null
          ? { lat: driver.current_lat, lng: driver.current_lng }
          : null;
      const [m, incomingOffers, active, branches] = await Promise.all([
        getDriverTodayMetrics(driver.id),
        getMyActiveOrderOffers(),
        getDriverActiveOrder(driver.id),
        getNearbyActiveBranches(driverCoords, scanRadiusRef.current),
      ]);
      setMetrics(m);
      setOffers(incomingOffers);
      setActiveOrder(active);
      setNearbyBranches(branches);

      if (incomingOffers.length > 0 && incomingOffers[0].server_now) {
        const serverTs = new Date(incomingOffers[0].server_now).getTime();
        if (Number.isFinite(serverTs)) {
          setClockOffsetMs(serverTs - Date.now());
        }
      }

      // Bunyikan dering alarm jika ada tawaran eksklusif baru masuk saat driver online
      const incomingIds = new Set(
        incomingOffers.map((o) => `${o.offer_id}:${o.offered_at}`)
      );
      if (knownOfferIdsRef.current !== null && driver.is_online && !active) {
        const hasNewOffer = incomingOffers.some(
          (o) => !knownOfferIdsRef.current!.has(`${o.offer_id}:${o.offered_at}`)
        );
        if (hasNewOffer) {
          playOrderAlarm();
        }
      }
      knownOfferIdsRef.current = incomingIds;
    } catch (err) {
      setActionError(extractErrorMessage(err, "Gagal memuat data order."));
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
      .channel(`driver-dispatch-feed-${driver.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "order_offers",
          filter: `driver_id=eq.${driver.id}`,
        },
        () => {
          loadDashboardData();
        }
      )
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

    // Poll ringan setiap 6 detik saat online & tidak sedang mengantar
    // agar rotasi antrean dari driver lain yang timeout tetap mulus
    const pollTimer = window.setInterval(() => {
      if (driver.is_online) {
        loadDashboardData();
      }
    }, 6000);

    return () => {
      window.clearInterval(pollTimer);
      supabase.removeChannel(channel);
    };
  }, [driver, loadDashboardData]);

  const cooldownUntilMs = useMemo(() => {
    if (!driver?.cooldown_until) return 0;
    const ts = new Date(driver.cooldown_until).getTime();
    return Number.isFinite(ts) ? ts : 0;
  }, [driver?.cooldown_until]);

  const cooldownRemainingSec = Math.max(
    0,
    Math.ceil((cooldownUntilMs - (nowMs + clockOffsetMs)) / 1000)
  );
  const isInCooldown = cooldownRemainingSec > 0;

  // Tick 1 detik saat ada tawaran aktif atau sedang cooldown
  useEffect(() => {
    if (offers.length === 0 && !isInCooldown) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, [offers.length, isInCooldown]);

  const handleRespondOffer = useCallback(
    async (offerId: string, action: "accept" | "reject" | "expire") => {
      stopOrderAlarm();
      setRespondingOfferId(offerId);
      setActionError(null);
      try {
        const res = await respondDriverOffer(offerId, action);
        if (res.accepted) {
          router.push("/driver/active");
          return;
        }
        setOffers((prev) => prev.filter((o) => o.offer_id !== offerId));
        if (res.auto_offline && driver) {
          setDriver({
            ...driver,
            is_online: false,
            cooldown_until: res.cooldown_until,
            consecutive_rejects: res.consecutive_rejects ?? 0,
            daily_reject_count:
              res.daily_reject_count ?? driver.daily_reject_count,
          });
          setPenaltyNotice(
            res.reason ||
              "Status Anda diubah menjadi Offline sementara karena penolakan/pengabaian order."
          );
        } else if (action === "reject" || action === "expire") {
          await reloadDriver(true);
        }
        await loadDashboardData();
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : "Gagal memproses respon tawaran order."
        );
        await loadDashboardData();
      } finally {
        setRespondingOfferId(null);
      }
    },
    [driver, loadDashboardData, reloadDriver, router, setDriver]
  );

  // Otomatis teruskan ke driver berikutnya begitu timer 20 detik habis
  useEffect(() => {
    if (offers.length === 0) return;
    const syncedNow = nowMs + clockOffsetMs;
    for (const offer of offers) {
      const offerKey = `${offer.offer_id}:${offer.offered_at}`;
      const expiresMs = new Date(offer.expires_at).getTime();
      if (
        Number.isFinite(expiresMs) &&
        syncedNow >= expiresMs &&
        !expiredHandledRef.current.has(offerKey)
      ) {
        expiredHandledRef.current.add(offerKey);
        handleRespondOffer(offer.offer_id, "expire");
      }
    }
  }, [offers, nowMs, clockOffsetMs, handleRespondOffer]);

  const handleToggleOnline = async () => {
    if (!driver || togglingOnline) return;
    const nextOnline = !driver.is_online;
    if (nextOnline && isInCooldown) {
      setActionError(
        `Anda sedang dalam masa jeda (cooldown). Silakan tunggu ${formatCountdown(
          cooldownRemainingSec
        )} lagi sebelum kembali Online.`
      );
      return;
    }
    setTogglingOnline(true);
    setActionError(null);
    if (nextOnline) setPenaltyNotice(null);

    const updateStatus = async (coords?: { lat: number; lng: number }) => {
      try {
        const updated = await toggleDriverOnline(driver.id, nextOnline, coords);
        setDriver({ ...driver, ...updated });
      } catch (err) {
        setActionError(
          extractErrorMessage(err, "Gagal mengubah status online.")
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
      </header>

      <main className="px-page-margin flex flex-col gap-gutter-xl">
        {/* Prominent ON / OFF Control Button */}
        <section>
          <button
            type="button"
            disabled={togglingOnline || (!driver.is_online && isInCooldown)}
            onClick={handleToggleOnline}
            className={`w-full rounded-2xl p-4 flex items-center justify-between gap-gutter-md text-left shadow-sm transition-all active:scale-[0.98] cursor-pointer disabled:opacity-70 ${
              driver.is_online
                ? "bg-success text-on-success shadow-success/25"
                : isInCooldown
                ? "bg-light-error-container text-light-on-error-container border border-light-error/30"
                : "bg-ink text-on-ink shadow-ink/20"
            }`}
          >
            <div className="flex items-center gap-gutter-md min-w-0">
              <span
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                  driver.is_online
                    ? "bg-white/20 text-on-success"
                    : isInCooldown
                    ? "bg-light-error/15 text-light-on-error-container"
                    : "bg-brand-gold text-on-brand-gold"
                }`}
              >
                {togglingOnline ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : driver.is_online ? (
                  <Radio className="w-6 h-6 animate-pulse" />
                ) : isInCooldown ? (
                  <Clock className="w-6 h-6" />
                ) : (
                  <Power className="w-6 h-6" />
                )}
              </span>

              <div className="flex flex-col min-w-0">
                <span className="font-headline text-title-md leading-tight">
                  {togglingOnline
                    ? "Memperbarui Status..."
                    : driver.is_online
                    ? "Status Aktif (ON)"
                    : isInCooldown
                    ? `Masa Jeda (${formatCountdown(cooldownRemainingSec)})`
                    : "Status Offline (OFF)"}
                </span>
                <span
                  className={`font-body text-body-sm truncate mt-0.5 ${
                    driver.is_online
                      ? "text-on-success/85"
                      : isInCooldown
                      ? "text-light-on-error-container/85"
                      : "text-on-ink/75"
                  }`}
                >
                  {driver.is_online
                    ? "Siap terima order · Ketuk untuk OFF"
                    : isInCooldown
                    ? "Tunggu waktu jeda selesai untuk ON"
                    : "Ketuk tombol ini untuk mulai terima order"}
                </span>
              </div>
            </div>

            {/* Visual ON/OFF Switch Pill */}
            <div
              className={`shrink-0 w-14 h-8 rounded-full p-1 flex items-center transition-colors ${
                driver.is_online
                  ? "bg-white/25 justify-end"
                  : isInCooldown
                  ? "bg-light-error/20 justify-start"
                  : "bg-white/15 justify-start"
              }`}
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shadow-xs ${
                  driver.is_online
                    ? "bg-white text-success"
                    : isInCooldown
                    ? "bg-light-error text-on-error"
                    : "bg-brand-gold text-on-brand-gold"
                }`}
              >
                {driver.is_online ? "ON" : "OFF"}
              </span>
            </div>
          </button>
        </section>
        {isInCooldown ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-md flex items-start gap-gutter-sm">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="flex flex-col gap-0.5">
              <p className="font-label text-label-md">
                Masa Jeda Aktif ({formatCountdown(cooldownRemainingSec)})
              </p>
              <p className="font-body text-body-sm opacity-90">
                {penaltyNotice ||
                  "Status Anda diubah menjadi Offline sementara karena penolakan/pengabaian order. Anda dapat kembali Online setelah waktu jeda selesai."}
              </p>
            </div>
          </div>
        ) : penaltyNotice ? (
          <div className="rounded-xl bg-brand-gold/20 border border-brand-gold/40 text-light-on-surface px-gutter-md py-gutter-sm font-body text-body-sm">
            {penaltyNotice}
          </div>
        ) : null}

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
        ) : driver.is_online && offers.length > 0 ? (
          <div className="flex flex-col gap-gutter-md">
            {offers.map((offer) => {
              const order = offer.order;
              const isResponding = respondingOfferId === offer.offer_id;
              const offeredMs = new Date(offer.offered_at).getTime();
              const expiresMs = new Date(offer.expires_at).getTime();
              const totalMs = Math.max(1000, expiresMs - offeredMs);
              const remainingMs = Math.max(
                0,
                expiresMs - (nowMs + clockOffsetMs)
              );
              const remainingSec = Math.ceil(remainingMs / 1000);
              const progressPct = Math.max(
                0,
                Math.min(100, (remainingMs / totalMs) * 100)
              );

              return (
                <section
                  key={offer.offer_id}
                  className="rounded-xl bg-ink text-on-ink p-gutter-lg flex flex-col gap-gutter-md"
                >
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="inline-flex items-center gap-gutter-xs rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-gutter-xs font-label text-label-sm">
                      <BellRing className="w-3.5 h-3.5" />
                      {order.status === "ready"
                        ? "Tawaran • Siap Diambil"
                        : "Tawaran • Sedang Dimasak"}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-mono-sm font-bold tabular-nums ${
                        remainingSec <= 5
                          ? "bg-light-error text-on-error animate-pulse"
                          : "bg-dark-surface-container-high text-brand-gold"
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      {remainingSec} dtk
                    </span>
                  </div>

                  {/* Progress Bar Countdown */}
                  <div className="w-full h-1.5 rounded-full bg-dark-surface-container-high overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${
                        remainingSec <= 5 ? "bg-light-error" : "bg-brand-gold"
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>

                  <div className="flex items-baseline justify-between gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-body text-body-sm text-on-ink/80">
                        Ongkos Pengantaran ·{" "}
                        <span className="font-mono">{order.order_code}</span>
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
                      disabled={isResponding}
                      onClick={() =>
                        handleRespondOffer(offer.offer_id, "reject")
                      }
                      className="inline-flex items-center justify-center rounded-full bg-dark-surface-container-high text-on-ink px-gutter-lg py-gutter-md font-label text-label-md cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
                    >
                      Lewati
                    </button>
                    <button
                      type="button"
                      disabled={isResponding}
                      onClick={() =>
                        handleRespondOffer(offer.offer_id, "accept")
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold px-gutter-lg py-gutter-md font-label text-label-md cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
                    >
                      {isResponding ? (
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
