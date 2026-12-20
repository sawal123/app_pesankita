"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Bike,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  Phone,
  Store,
  Loader2,
  XCircle,
  QrCode,
  AlertTriangle,
  X,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { supabase } from "@/lib/supabase/client";
import {
  cancelCustomerOrder,
  getCustomerOrderById,
  getPublicPlatformSettings,
  type CustomerOrderRow,
} from "@/lib/supabase/queries/customer";
import { createWhatsAppLink, formatIDR } from "@/lib/utils/format";
import type { PlatformSettings } from "@/types/database";

const OrderTracker = dynamic(
  () => import("@/components/maps/OrderTracker").then((m) => m.OrderTracker),
  {
    ssr: false,
    loading: () => (
      <div className="h-56 rounded-xl bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-xs text-light-on-surface-variant">
        Memuat peta pelacakan...
      </div>
    ),
  }
);

function getStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Menunggu Warung";
    case "cooking":
      return "Sedang Dimasak";
    case "ready":
      return "Siap Diambil";
    case "delivering":
      return "Sedang Diantar";
    case "completed":
      return "Selesai";
    case "cancelled":
      return "Dibatalkan";
    default:
      return status;
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function TrackOrderContent() {
  const searchParams = useSearchParams();
  const orderId = searchParams.get("id") ?? "";
  const [order, setOrder] = useState<CustomerOrderRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);

  const loadOrder = useCallback(async () => {
    if (!orderId) {
      setLoading(false);
      return;
    }
    try {
      const data = await getCustomerOrderById(orderId);
      setOrder(data);
    } catch (err) {
      console.error("Gagal memuat detail pesanan:", err);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (!orderId) {
      setLoading(false);
      return;
    }
    loadOrder();

    const channel = supabase
      .channel(`track-order-${orderId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "orders",
          filter: `id=eq.${orderId}`,
        },
        () => {
          loadOrder();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [orderId, loadOrder]);

  useEffect(() => {
    getPublicPlatformSettings()
      .then(setSettings)
      .catch(() => {
        // Gambar QRIS opsional; alur pembayaran tetap berjalan tanpa itu.
      });
  }, []);

  const handleCancel = async () => {
    if (!order || cancelling) return;
    setCancelling(true);
    setActionError(null);
    setActionMsg(null);
    try {
      await cancelCustomerOrder(order.id);
      setConfirmCancel(false);
      setActionMsg("Pesanan berhasil dibatalkan.");
      await loadOrder();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Gagal membatalkan pesanan."
      );
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <MobileShell className="items-center justify-center px-page-margin">
        <Loader2 className="w-8 h-8 animate-spin text-brand-gold" />
      </MobileShell>
    );
  }

  if (!order) {
    return (
      <MobileShell className="items-center justify-center px-page-margin gap-gutter-md text-center">
        <p className="font-headline text-headline-md text-light-on-surface">
          Pesanan Tidak Ditemukan
        </p>
        <Link
          href="/orders"
          className="rounded-full bg-ink text-on-ink px-gutter-lg py-2 font-label text-label-md"
        >
          Kembali ke Daftar Pesanan
        </Link>
      </MobileShell>
    );
  }

  const timeline = [
    {
      label: "Pesanan Dikirim ke Warung",
      done: true,
      current: order.status === "pending",
    },
    {
      label: "Sedang Dimasak Warung",
      done: ["cooking", "ready", "delivering", "completed"].includes(
        order.status
      ),
      current: order.status === "cooking" || order.status === "ready",
    },
    {
      label: "Driver Mengantar ke Lokasi Anda",
      done: ["delivering", "completed"].includes(order.status),
      current: order.status === "delivering",
    },
    {
      label: "Pesanan Tiba & Selesai",
      done: order.status === "completed",
      current: false,
    },
  ];

  const driverName = order.driver?.profiles?.full_name;
  const driverPhone = order.driver?.profiles?.phone;
  const driverDeleted =
    !driverName ||
    driverName === "Akun Dihapus" ||
    (order.driver?.plate_number ?? "").startsWith("DIHAPUS");

  return (
    <MobileShell
      className="pb-12"
      onRefresh={loadOrder}
      refreshDisabled={confirmCancel}
    >
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center justify-between bg-light-surface sticky top-0 z-10">
        <div className="flex items-center gap-gutter-md">
          <Link
            href="/orders"
            aria-label="Kembali"
            className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Lacak Pesanan
            </h1>
            <p className="font-mono text-mono-sm text-light-on-surface-variant">
              {order.order_code}
            </p>
          </div>
        </div>
        <span
          className={`rounded-full px-gutter-md py-1 font-label text-label-sm ${
            order.status === "cancelled"
              ? "bg-light-error-container text-light-on-error-container"
              : order.status === "completed"
              ? "bg-success text-on-success"
              : "bg-brand-gold text-on-brand-gold"
          }`}
        >
          {getStatusLabel(order.status)}
        </span>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        {searchParams.get("baru") === "1" ? (
          <div className="rounded-xl bg-success/10 border border-success/30 text-success px-gutter-md py-gutter-sm font-body text-body-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Pesanan berhasil dibuat! Pantau statusnya di halaman ini.</span>
          </div>
        ) : null}

        {actionMsg ? (
          <div className="rounded-xl bg-success/10 border border-success/30 text-success px-gutter-md py-gutter-sm font-body text-body-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionMsg}</span>
          </div>
        ) : null}

        {actionError ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {actionError}
          </div>
        ) : null}

        {/* Status Banner */}
        <div className="rounded-xl bg-light-surface-container border border-light-outline-variant p-gutter-lg flex flex-col items-center justify-center gap-2 text-center">
          <div className="w-12 h-12 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center shadow-sm">
            {order.status === "cancelled" ? (
              <XCircle className="w-6 h-6" />
            ) : order.status === "completed" ? (
              <CheckCircle2 className="w-6 h-6" />
            ) : (
              <Bike className="w-6 h-6" />
            )}
          </div>
          <p className="font-label text-label-lg text-light-on-surface">
            {getStatusLabel(order.status)}
          </p>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            {order.status === "cancelled"
              ? order.cancel_reason || "Pesanan dibatalkan"
              : `Jarak pengantaran ±${Number(order.distance_km).toFixed(1)} km`}
          </p>
        </div>

        {/* Live Map Tracker */}
        {order.status !== "cancelled" &&
        order.status !== "completed" &&
        order.pickup_lat &&
        order.pickup_lng &&
        order.dropoff_lat &&
        order.dropoff_lng ? (
          <OrderTracker
            orderId={order.id}
            status={order.status}
            hasDriver={Boolean(order.driver_id)}
            pickupLat={Number(order.pickup_lat)}
            pickupLng={Number(order.pickup_lng)}
            pickupLabel={order.branch?.merchants?.name || "Warung"}
            dropoffLat={Number(order.dropoff_lat)}
            dropoffLng={Number(order.dropoff_lng)}
            dropoffLabel="Alamat Pengantaran"
          />
        ) : null}

        {/* Driver Card */}
        {order.driver ? (
          driverDeleted ? (
            <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center gap-gutter-sm">
              <Bike className="w-5 h-5 text-light-on-surface-variant shrink-0" />
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Data driver tidak lagi tersedia.
              </p>
            </section>
          ) : (
            <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-md min-w-0">
                <div className="w-12 h-12 rounded-full bg-ink text-on-ink flex items-center justify-center font-headline text-title-md shrink-0">
                  {getInitials(driverName!)}
                </div>
                <div className="min-w-0">
                  <p className="font-label text-label-lg text-light-on-surface truncate">
                    {driverName}
                  </p>
                  <p className="font-mono text-mono-sm text-light-on-surface-variant">
                    {order.driver.vehicle_brand} • {order.driver.plate_number}
                  </p>
                </div>
              </div>
              {driverPhone ? (
                <div className="flex items-center gap-gutter-sm shrink-0">
                  <a
                    href={createWhatsAppLink(
                      driverPhone,
                      `Halo Kak ${driverName}, saya pemesan order ${order.order_code}`
                    )}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Chat WhatsApp Driver"
                    className="w-10 h-10 rounded-full bg-success text-on-success flex items-center justify-center"
                  >
                    <MessageCircle className="w-4 h-4" />
                  </a>
                  <a
                    href={`tel:${driverPhone}`}
                    aria-label="Telepon Driver"
                    className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface flex items-center justify-center"
                  >
                    <Phone className="w-4 h-4" />
                  </a>
                </div>
              ) : null}
            </section>
          )
        ) : null}

        {/* Status Timeline */}
        {order.status !== "cancelled" ? (
          <section className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-light-on-surface">
              Status Pengantaran
            </h2>
            <div className="flex flex-col gap-gutter-md">
              {timeline.map((step, idx) => (
                <div key={step.label} className="flex items-start gap-gutter-md">
                  <div className="flex flex-col items-center">
                    {step.done ? (
                      <CheckCircle2
                        className={`w-5 h-5 ${
                          step.current ? "text-brand-gold" : "text-success"
                        }`}
                      />
                    ) : (
                      <Clock className="w-5 h-5 text-light-on-surface-variant" />
                    )}
                    {idx < timeline.length - 1 ? (
                      <div className="w-0.5 h-6 bg-light-outline-variant my-1" />
                    ) : null}
                  </div>
                  <div className="flex-1 flex items-center justify-between gap-2">
                    <span
                      className={`font-label text-label-md ${
                        step.done
                          ? "text-light-on-surface"
                          : "text-light-on-surface-variant"
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Route Summary */}
        <section className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-start justify-between gap-gutter-sm">
            <div className="flex items-start gap-gutter-sm">
              <Store className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
              <div>
                <p className="font-label text-label-md text-light-on-surface">
                  {order.branch?.merchants?.name || "Warung"} •{" "}
                  {order.branch?.branch_name}
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {order.pickup_address}
                </p>
              </div>
            </div>
            {order.branch?.phone_wa ? (
              <a
                href={createWhatsAppLink(
                  order.branch.phone_wa,
                  `Halo, saya ingin menanyakan pesanan ${order.order_code}.`
                )}
                target="_blank"
                rel="noreferrer"
                className="rounded-full bg-success/15 text-success px-3 py-1 font-label text-label-sm shrink-0"
              >
                Chat Warung
              </a>
            ) : null}
          </div>
          <div className="h-px bg-light-outline-variant" />
          <div className="flex items-start gap-gutter-sm">
            <MapPin className="w-5 h-5 text-success shrink-0 mt-0.5" />
            <div>
              <p className="font-label text-label-md text-light-on-surface">
                Alamat Pengantaran
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {order.dropoff_address}
              </p>
              {order.customer_note ? (
                <p className="font-body text-body-sm text-light-primary mt-0.5">
                  Catatan: {order.customer_note}
                </p>
              ) : null}
            </div>
          </div>
        </section>

        {/* Order Items & Total */}
        <section className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-light-on-surface">
            Rincian Pesanan
          </h2>
          {order.order_items.map((item) => (
            <div
              key={item.id}
              className="flex justify-between font-body text-body-sm text-light-on-surface"
            >
              <span>
                {item.quantity}× {item.menu_name_snapshot}
              </span>
              <span className="tabular-nums">
                {formatIDR(Number(item.unit_price_snapshot) * item.quantity)}
              </span>
            </div>
          ))}
          <div className="h-px bg-light-outline-variant my-1" />
          <div className="flex justify-between font-body text-body-sm text-light-on-surface-variant">
            <span>Ongkos Kirim</span>
            <span className="tabular-nums">
              {formatIDR(Number(order.delivery_fee))}
            </span>
          </div>
          <div className="flex justify-between font-body text-body-sm text-light-on-surface-variant">
            <span>Biaya Layanan</span>
            <span className="tabular-nums">
              {formatIDR(Number(order.app_fee))}
            </span>
          </div>
          {Number(order.discount_amount) > 0 ? (
            <div className="flex justify-between font-body text-body-sm text-success">
              <span>Diskon</span>
              <span className="tabular-nums">
                -{formatIDR(Number(order.discount_amount))}
              </span>
            </div>
          ) : null}
          <div className="flex justify-between font-headline text-title-md text-light-on-surface pt-1">
            <span>Total ({order.payment_method.toUpperCase()})</span>
            <span className="tabular-nums">
              {formatIDR(Number(order.total_amount))}
            </span>
          </div>
          <div className="flex justify-between font-body text-body-sm text-light-on-surface-variant">
            <span>Status Pembayaran</span>
            <span
              className={
                order.payment_status === "paid"
                  ? "text-success font-label"
                  : "text-light-primary font-label"
              }
            >
              {order.payment_status === "paid" ? "Lunas" : "Belum dibayar"}
            </span>
          </div>
        </section>

        {order.payment_method === "qris" &&
        order.payment_status !== "paid" &&
        order.status !== "cancelled" ? (
          <section className="rounded-xl border border-light-outline-variant bg-light-surface-container-low p-gutter-lg flex flex-col items-center gap-gutter-sm text-center">
            <h2 className="font-headline text-title-md text-light-on-surface">
              Bayar dengan QRIS
            </h2>
            {settings?.qris_image_url ? (
              <img
                src={settings.qris_image_url}
                alt="QRIS"
                className="w-48 h-48 object-contain rounded-lg bg-white border border-light-outline-variant"
              />
            ) : (
              <div className="w-48 h-48 rounded-lg border border-dashed border-light-outline-variant flex items-center justify-center">
                <QrCode className="w-10 h-10 text-light-on-surface-variant" />
              </div>
            )}
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Scan QR, lalu driver akan mengonfirmasi pembayaran diterima.
            </p>
            {settings?.qris_owner_name ? (
              <p className="font-mono text-mono-sm text-light-on-surface-variant">
                a.n. {settings.qris_owner_name}
              </p>
            ) : null}
          </section>
        ) : null}

        {order.status === "pending" ? (
          <button
            type="button"
            disabled={cancelling}
            onClick={() => {
              setConfirmCancel(true);
              setActionError(null);
            }}
            className="w-full rounded-full bg-light-error-container text-light-on-error-container py-gutter-md font-label text-label-md cursor-pointer disabled:opacity-50"
          >
            {cancelling ? "Membatalkan..." : "Batalkan Pesanan"}
          </button>
        ) : null}
      </main>

      {confirmCancel ? (
        <div className="fixed inset-0 z-50 bg-ink/50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-light-surface p-gutter-lg flex flex-col gap-gutter-md shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                Batalkan Pesanan?
              </h2>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setConfirmCancel(false)}
                aria-label="Tutup"
                className="w-8 h-8 rounded-full bg-light-surface-container-low flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-start gap-gutter-sm">
              <AlertTriangle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Pesanan akan dibatalkan dan tidak dapat diurungkan. Pastikan
                Anda belum membayar pesanan ini.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-gutter-sm">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setConfirmCancel(false)}
                className="rounded-full border border-light-outline-variant py-2.5 font-label text-label-md text-light-on-surface cursor-pointer disabled:opacity-60"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancel}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-error text-on-error py-2.5 font-label text-label-md cursor-pointer disabled:opacity-60"
              >
                {cancelling ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : null}
                {cancelling ? "Membatalkan..." : "Ya, Batalkan"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </MobileShell>
  );
}

export default function TrackOrderPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-center text-sm">Memuat pesanan...</div>}
    >
      <TrackOrderContent />
    </Suspense>
  );
}
