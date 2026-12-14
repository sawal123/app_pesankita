"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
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
  const params = useParams<{ id: string }>();
  const [order, setOrder] = useState<CustomerOrderRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);

  const loadOrder = useCallback(async () => {
    if (!params?.id) return;
    try {
      const data = await getCustomerOrderById(params.id);
      setOrder(data);
    } catch (err) {
      console.error("Gagal memuat detail pesanan:", err);
    } finally {
      setLoading(false);
    }
  }, [params?.id]);

  useEffect(() => {
    if (!params?.id) return;
    loadOrder();

    const channel = supabase
      .channel(`track-order-${params.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "orders",
          filter: `id=eq.${params.id}`,
        },
        () => {
          loadOrder();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [params?.id, loadOrder]);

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
    try {
      await cancelCustomerOrder(order.id);
      await loadOrder();
    } catch (err) {
      console.error("Gagal membatalkan pesanan:", err);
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

  return (
    <MobileShell className="pb-12">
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

        {/* Driver Card */}
        {order.driver && driverName ? (
          <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-md min-w-0">
              <div className="w-12 h-12 rounded-full bg-ink text-on-ink flex items-center justify-center font-headline text-title-md shrink-0">
                {getInitials(driverName)}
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

        {order.payment_method === "qris" && order.payment_status !== "paid" ? (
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
            onClick={handleCancel}
            className="w-full rounded-full bg-light-error-container text-light-on-error-container py-gutter-md font-label text-label-md cursor-pointer disabled:opacity-50"
          >
            {cancelling ? "Membatalkan..." : "Batalkan Pesanan"}
          </button>
        ) : null}
      </main>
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
