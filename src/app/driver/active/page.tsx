"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Navigation,
  Store,
  MapPin,
  MessageCircle,
  Phone,
  CheckCircle2,
  Loader2,
  Bike,
  Banknote,
  Radio,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { DriverStateGate } from "@/components/driver/DriverStateGate";
import { useDriverContext } from "@/lib/store/use-driver-context";
import { supabase } from "@/lib/supabase/client";
import {
  completeDriverDelivery,
  confirmOrderPayment,
  getDriverActiveOrder,
  startOrderDelivery,
  updateMyDriverLocation,
  type DriverOrderRow,
} from "@/lib/supabase/queries/driver";
import { createWhatsAppLink, formatIDR } from "@/lib/utils/format";
import { haversineKm } from "@/lib/utils/distance";

function extractErrorMsg(err: unknown, fallback: string): string {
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

export default function DriverActiveDeliveryPage() {
  const {
    user,
    driver,
    loading: ctxLoading,
    error: ctxError,
    reloadDriver,
  } = useDriverContext();

  const [order, setOrder] = useState<DriverOrderRow | null>(null);
  const [loadingOrder, setLoadingOrder] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [completedFee, setCompletedFee] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [gpsStatus, setGpsStatus] = useState<
    "idle" | "tracking" | "denied" | "unsupported"
  >("idle");
  const [driverCoords, setDriverCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [maxCompleteRadiusM, setMaxCompleteRadiusM] = useState<number>(20);
  const lastBroadcastAtRef = useRef(0);
  const lastDbSyncAtRef = useRef(0);

  useEffect(() => {
    supabase
      .from("platform_settings")
      .select("driver_complete_radius_meters")
      .eq("id", 1)
      .maybeSingle()
      .then(({ data }) => {
        if (
          data &&
          typeof data.driver_complete_radius_meters === "number" &&
          Number.isFinite(data.driver_complete_radius_meters)
        ) {
          setMaxCompleteRadiusM(data.driver_complete_radius_meters);
        }
      });
  }, []);

  const loadActiveOrder = useCallback(
    async (silent = false) => {
      if (!driver) return;
      if (!silent) setLoadingOrder(true);
      setErrorMsg(null);
      try {
        const data = await getDriverActiveOrder(driver.id);
        setOrder(data);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal memuat pengantaran aktif."
        );
      } finally {
        setLoadingOrder(false);
      }
    },
    [driver]
  );

  useEffect(() => {
    if (driver && driver.status === "active") {
      loadActiveOrder();
    }
  }, [driver, loadActiveOrder]);

  // Kirim koordinat GPS driver secara realtime ke pelanggan selama order aktif
  useEffect(() => {
    if (
      !order ||
      !["cooking", "ready", "delivering"].includes(order.status)
    ) {
      setGpsStatus("idle");
      return;
    }

    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsStatus("unsupported");
      return;
    }

    const channel = supabase.channel(`order-tracking-${order.id}`, {
      config: { broadcast: { self: false } },
    });
    let subscribed = false;
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") subscribed = true;
    });

    const handleCoords = (lat: number, lng: number) => {
      setGpsStatus("tracking");
      setDriverCoords({ lat, lng });
      const now = Date.now();

      if (subscribed && now - lastBroadcastAtRef.current >= 4000) {
        lastBroadcastAtRef.current = now;
        channel.send({
          type: "broadcast",
          event: "driver_location",
          payload: { lat, lng, ts: now },
        });
      }

      if (now - lastDbSyncAtRef.current >= 12000) {
        lastDbSyncAtRef.current = now;
        updateMyDriverLocation(lat, lng).catch(() => {
          // Abaikan error jaringan sementara agar tracking tetap berjalan
        });
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        handleCoords(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsStatus("denied");
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
      supabase.removeChannel(channel);
    };
  }, [order?.id, order?.status]);

  const handleStartDelivery = async () => {
    if (!order) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await startOrderDelivery(order.id);
      await loadActiveOrder();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memperbarui status order."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPayment = async () => {
    if (!order) return;
    setConfirmingPayment(true);
    setErrorMsg(null);
    try {
      await confirmOrderPayment(order.id);
      await loadActiveOrder();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal mengonfirmasi pembayaran."
      );
    } finally {
      setConfirmingPayment(false);
    }
  };

  const distanceToDropoffM =
    order &&
    driverCoords &&
    order.dropoff_lat != null &&
    order.dropoff_lng != null
      ? Math.round(
          haversineKm(
            driverCoords.lat,
            driverCoords.lng,
            order.dropoff_lat,
            order.dropoff_lng
          ) * 1000
        )
      : null;

  const isWithinCompleteRadius =
    maxCompleteRadiusM <= 0 ||
    (distanceToDropoffM !== null && distanceToDropoffM <= maxCompleteRadiusM);

  const handleCompleteDelivery = async () => {
    if (!order) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      let latestCoords = driverCoords;
      if (
        maxCompleteRadiusM > 0 &&
        typeof navigator !== "undefined" &&
        "geolocation" in navigator
      ) {
        try {
          const freshPos = await new Promise<GeolocationPosition>(
            (resolve, reject) =>
              navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: true,
                maximumAge: 3000,
                timeout: 6000,
              })
          );
          latestCoords = {
            lat: freshPos.coords.latitude,
            lng: freshPos.coords.longitude,
          };
          setDriverCoords(latestCoords);
        } catch {
          // Gunakan koordinat terakhir dari watchPosition jika fresh GPS timeout
        }
      }

      if (maxCompleteRadiusM > 0 && !latestCoords) {
        throw new Error(
          "Lokasi GPS Anda belum terdeteksi. Aktifkan izin lokasi HP lalu coba lagi."
        );
      }

      const fee = Number(order.delivery_fee ?? 0);
      await completeDriverDelivery(order.id, latestCoords);
      setCompletedFee(fee);
      setOrder(null);
      await reloadDriver();
    } catch (err) {
      setErrorMsg(extractErrorMsg(err, "Gagal menyelesaikan pengantaran."));
    } finally {
      setSubmitting(false);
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

  return (
    <MobileShell className="pb-24" onRefresh={() => loadActiveOrder(true)}>
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center justify-between bg-light-surface sticky top-0 z-10">
        <div className="flex items-center gap-gutter-md">
          <Link
            href="/driver"
            aria-label="Kembali"
            className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Pengantaran Aktif
            </h1>
            {order ? (
              <p className="font-mono text-mono-sm text-light-on-surface-variant">
                {order.order_code} • {order.payment_method.toUpperCase()}{" "}
                {formatIDR(Number(order.total_amount))}
              </p>
            ) : null}
          </div>
        </div>
        {order ? (
          <span className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-1 font-label text-label-sm">
            {order.status === "delivering" ? "Diantar" : "Ke Warung"}
          </span>
        ) : null}
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg}
          </div>
        ) : null}

        {completedFee !== null ? (
          <section className="rounded-xl bg-success/10 border border-success/30 p-gutter-xl flex flex-col items-center text-center gap-gutter-md">
            <CheckCircle2 className="w-12 h-12 text-success" />
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Pengantaran Selesai!
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Ongkir {formatIDR(completedFee)} selesai dicatat dan potongan
              komisi otomatis diproses.
            </p>
            <Link
              href="/driver"
              className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-2.5 font-label text-label-md"
            >
              Cari Order Berikutnya
            </Link>
          </section>
        ) : loadingOrder ? (
          <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Memuat detail pengantaran...</span>
          </div>
        ) : !order ? (
          <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center text-center gap-gutter-md">
            <Bike className="w-10 h-10 text-light-on-surface-variant/60" />
            <h2 className="font-headline text-title-md text-light-on-surface">
              Belum Ada Pengantaran Aktif
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Ambil pesanan yang tersedia di halaman Beranda Order untuk mulai
              mengantar.
            </p>
            <Link
              href="/driver"
              className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-2.5 font-label text-label-md"
            >
              Lihat Order Masuk
            </Link>
          </section>
        ) : (
          <>
            {gpsStatus === "tracking" ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-gutter-md py-2 flex items-center gap-2 text-xs font-medium">
                <Radio className="w-3.5 h-3.5 text-emerald-600 animate-pulse shrink-0" />
                <span>GPS Live aktif — lokasi Anda tampil realtime di peta pelanggan.</span>
              </div>
            ) : gpsStatus === "denied" ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 px-gutter-md py-2 text-xs font-medium">
                Izin lokasi (GPS) ditolak. Aktifkan izin lokasi agar pelanggan dapat memantau posisi pengantaran.
              </div>
            ) : null}

            {/* Pickup Card */}
            <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex items-start gap-gutter-sm">
                <Store className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
                <div>
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    Titik Ambil ({order.status === "ready" ? "Siap Diambil" : "Dimasak"})
                  </span>
                  <h2 className="font-headline text-title-md text-light-on-surface">
                    {order.branch?.merchants?.name || "Warung"} •{" "}
                    {order.branch?.branch_name}
                  </h2>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    {order.pickup_address}
                  </p>
                </div>
              </div>

              <a
                href={`https://maps.google.com/?q=${order.pickup_lat},${order.pickup_lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-ink text-on-ink py-2.5 font-label text-label-md"
              >
                <Navigation className="w-4 h-4 text-brand-gold" />
                Buka Rute ke Warung
              </a>
            </section>

            {/* Dropoff Card */}
            <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex items-start gap-gutter-sm">
                <MapPin className="w-5 h-5 text-success shrink-0 mt-0.5" />
                <div>
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    Titik Antar ({Number(order.distance_km).toFixed(1)} km) •{" "}
                    {order.recipient_name ||
                      order.customer?.full_name ||
                      "Pelanggan"}
                    {(order.recipient_phone || order.customer?.phone)
                      ? ` (${order.recipient_phone || order.customer?.phone})`
                      : ""}
                  </span>
                  <h2 className="font-headline text-title-md text-light-on-surface">
                    {order.dropoff_address}
                  </h2>
                  {order.customer_note ? (
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Catatan: {order.customer_note}
                    </p>
                  ) : null}
                </div>
              </div>

              <a
                href={`https://maps.google.com/?q=${order.dropoff_lat},${order.dropoff_lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface py-2.5 font-label text-label-md"
              >
                <Navigation className="w-4 h-4 text-success" />
                Buka Rute ke Pembeli
              </a>

              {(order.recipient_phone || order.customer?.phone) ? (
                <div className="grid grid-cols-2 gap-gutter-sm">
                  <a
                    href={createWhatsAppLink(
                      (order.recipient_phone || order.customer?.phone)!,
                      `Halo Kak ${
                        order.recipient_name ||
                        order.customer?.full_name ||
                        "Pelanggan"
                      }, saya driver Kita Pesan sedang menuju lokasi Anda untuk pesanan ${
                        order.order_code
                      }.`
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-success text-on-success py-2.5 font-label text-label-md"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Chat Penerima
                  </a>
                  <a
                    href={`tel:${order.recipient_phone || order.customer?.phone}`}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface py-2.5 font-label text-label-md"
                  >
                    <Phone className="w-4 h-4" />
                    Telepon
                  </a>
                </div>
              ) : null}
            </section>

            {/* Items */}
            <section className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-xs">
              <h3 className="font-headline text-title-md text-light-on-surface mb-1">
                Detail Pesanan
              </h3>
              {order.order_items.map((item) => (
                <p
                  key={item.id}
                  className="font-body text-body-md text-light-on-surface"
                >
                  {item.quantity}× {item.menu_name_snapshot}
                </p>
              ))}
              <div className="pt-2 mt-2 border-t border-light-outline-variant flex justify-between font-label text-label-lg">
                <span>
                  {order.payment_method === "cod"
                    ? "Tagih COD ke Pembeli"
                    : "Total Pesanan (QRIS)"}
                </span>
                <span className="tabular-nums">
                  {formatIDR(Number(order.total_amount))}
                </span>
              </div>
            </section>

            {/* Payment Confirmation */}
            <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
              <div className="flex items-start justify-between gap-gutter-sm">
                <div className="flex items-start gap-gutter-sm">
                  <Banknote className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
                  <div>
                    <p className="font-label text-label-md text-light-on-surface">
                      Pembayaran{" "}
                      {order.payment_method === "cod"
                        ? "Tunai (COD)"
                        : "QRIS Statis"}
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      {order.payment_status === "paid"
                        ? "Pembayaran sudah dikonfirmasi."
                        : order.payment_method === "cod"
                        ? "Terima uang tunai sebelum menekan konfirmasi."
                        : "Pastikan notifikasi dana masuk sudah terlihat."}
                    </p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-3 py-1 font-label text-label-sm shrink-0 ${
                    order.payment_status === "paid"
                      ? "bg-success/15 text-success"
                      : "bg-brand-gold/25 text-light-on-surface"
                  }`}
                >
                  {order.payment_status === "paid" ? "Lunas" : "Belum bayar"}
                </span>
              </div>

              {order.payment_status !== "paid" ? (
                <button
                  type="button"
                  disabled={confirmingPayment || submitting}
                  onClick={handleConfirmPayment}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-ink text-on-ink py-2.5 font-label text-label-md cursor-pointer disabled:opacity-60"
                >
                  {confirmingPayment ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-brand-gold" />
                  )}
                  {confirmingPayment
                    ? "Mengonfirmasi..."
                    : "Konfirmasi Pembayaran Diterima"}
                </button>
              ) : null}
            </section>

            {/* Action Button */}
            {order.status !== "delivering" ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleStartDelivery}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg cursor-pointer active:scale-95 transition-transform disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-5 h-5" />
                )}
                Pesanan Diambil &amp; Mulai Antar
              </button>
            ) : (
              <div className="flex flex-col gap-gutter-sm">
                {maxCompleteRadiusM > 0 ? (
                  <div
                    className={`rounded-xl px-gutter-md py-2.5 text-body-sm flex items-center justify-between gap-2 border ${
                      distanceToDropoffM === null
                        ? "bg-light-surface-container-low border-light-outline-variant text-light-on-surface-variant"
                        : isWithinCompleteRadius
                        ? "bg-success/10 border-success/30 text-success"
                        : "bg-brand-gold/15 border-brand-gold/40 text-light-on-surface"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 shrink-0" />
                      {distanceToDropoffM === null
                        ? "Mendeteksi jarak GPS ke pembeli..."
                        : isWithinCompleteRadius
                        ? `Sudah di lokasi pembeli (${distanceToDropoffM} m)`
                        : `Jarak ke pembeli ${distanceToDropoffM} m · Dekati ≤ ${maxCompleteRadiusM} m`}
                    </span>
                    <span className="font-mono text-[11px] shrink-0">
                      Max {maxCompleteRadiusM}m
                    </span>
                  </div>
                ) : null}

                <button
                  type="button"
                  disabled={
                    submitting ||
                    order.payment_status !== "paid" ||
                    (maxCompleteRadiusM > 0 &&
                      distanceToDropoffM !== null &&
                      !isWithinCompleteRadius)
                  }
                  onClick={handleCompleteDelivery}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-success text-on-success py-gutter-md font-label text-label-lg cursor-pointer active:scale-95 transition-transform disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5" />
                  )}
                  {order.payment_status !== "paid"
                    ? "Konfirmasi pembayaran dulu"
                    : maxCompleteRadiusM > 0 &&
                      distanceToDropoffM !== null &&
                      !isWithinCompleteRadius
                    ? `Dekati pembeli (≤ ${maxCompleteRadiusM} m)`
                    : "Selesaikan Pengantaran"}
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <BottomNav role="driver" />
    </MobileShell>
  );
}
