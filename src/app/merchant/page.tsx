"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { PushNotifications } from "@capacitor/push-notifications";
import {
  Store,
  CheckCircle2,
  Bell,
  PackageCheck,
  Power,
  Loader2,
  ClipboardList,
  RefreshCw,
  Settings,
  User,
  Bike,
  MapPin,
  MessageCircle,
  Printer,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { MerchantStateGate } from "@/components/merchant/MerchantStateGate";
import { useMerchantContext } from "@/lib/store/use-merchant-context";
import { supabase } from "@/lib/supabase/client";
import {
  getMerchantOrders,
  getMerchantTodayStats,
  toggleBranchOpen,
  updateMerchantOrderStatus,
  type MerchantOrderRow,
  type MerchantTodayStats,
} from "@/lib/supabase/queries/merchant";
import { createWhatsAppLink, formatIDR } from "@/lib/utils/format";
import { playOrderAlarm, stopOrderAlarm } from "@/lib/utils/order-sound";
import {
  loadMerchantPrinterSettings,
  printReceiptSmart,
} from "@/lib/utils/printer";

type OrderTab = "aktif" | "pending" | "cooking" | "ready" | "riwayat";

function formatTimeAgo(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins} mnt lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return new Date(isoDate).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
  });
}

export default function MerchantDashboardPage() {
  const {
    user,
    loading: ctxLoading,
    error: ctxError,
    allBranches,
    activeMerchant,
    activeBranch,
    selectBranch,
    reloadMerchants,
  } = useMerchantContext();

  const [isOpen, setIsOpen] = useState(true);
  const [togglingOpen, setTogglingOpen] = useState(false);
  const [orders, setOrders] = useState<MerchantOrderRow[]>([]);
  const [stats, setStats] = useState<MerchantTodayStats>({
    todaySales: 0,
    yesterdaySales: 0,
    growthPercent: null,
    todayOrderCount: 0,
    activeOrderCount: 0,
    completedTodayCount: 0,
  });
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [printingOrderId, setPrintingOrderId] = useState<string | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [tab, setTab] = useState<OrderTab>("aktif");
  const knownPendingIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (activeBranch) {
      setIsOpen(activeBranch.is_open);
    }
  }, [activeBranch]);

  const loadOrdersAndStats = useCallback(async () => {
    if (!activeBranch) return;
    setActionError(null);
    try {
      const [ordersData, statsData] = await Promise.all([
        getMerchantOrders(activeBranch.id),
        getMerchantTodayStats(activeBranch.id),
      ]);
      setOrders(ordersData);
      setStats(statsData);

      // Bunyikan alarm jika ada pesanan baru (pending) yang baru masuk
      const pendingIds = new Set(
        ordersData.filter((o) => o.status === "pending").map((o) => o.id)
      );
      if (knownPendingIdsRef.current !== null) {
        const hasNewPending = Array.from(pendingIds).some(
          (id) => !knownPendingIdsRef.current!.has(id)
        );
        if (hasNewPending) {
          playOrderAlarm();
        }
      }
      knownPendingIdsRef.current = pendingIds;
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Gagal memuat pesanan."
      );
    } finally {
      setLoadingOrders(false);
    }
  }, [activeBranch]);

  useEffect(() => {
    if (!activeBranch) return;
    knownPendingIdsRef.current = null;
    setLoadingOrders(true);
    loadOrdersAndStats();

    const channel = supabase
      .channel(`merchant-orders-${activeBranch.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders",
          filter: `branch_id=eq.${activeBranch.id}`,
        },
        () => {
          loadOrdersAndStats();
        }
      )
      .subscribe();

    // Auto-refresh saat tab/aplikasi kembali aktif dari background
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        loadOrdersAndStats();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);

    // Fallback polling ringan setiap 8 detik saat layar aktif (antisipasi WebSocket putus di jaringan seluler)
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadOrdersAndStats();
      }
    }, 8000);

    // Listener native APK: langsung refresh saat push notification masuk atau app resume
    let appStateHandle: { remove: () => Promise<void> } | null = null;
    let pushRecvHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener("appStateChange", ({ isActive }) => {
        if (isActive) {
          loadOrdersAndStats();
        }
      }).then((h) => {
        appStateHandle = h;
      });

      PushNotifications.addListener("pushNotificationReceived", () => {
        loadOrdersAndStats();
      }).then((h) => {
        pushRecvHandle = h;
      });
    }

    return () => {
      window.clearInterval(pollTimer);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      appStateHandle?.remove();
      pushRecvHandle?.remove();
      supabase.removeChannel(channel);
    };
  }, [activeBranch, loadOrdersAndStats]);

  const handleToggleOpen = async () => {
    if (!activeBranch || togglingOpen) return;
    const next = !isOpen;
    setTogglingOpen(true);
    setActionError(null);
    try {
      await toggleBranchOpen(activeBranch.id, next);
      setIsOpen(next);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Gagal mengubah status warung."
      );
    } finally {
      setTogglingOpen(false);
    }
  };

  const handlePrintOrder = useCallback(
    async (order: MerchantOrderRow) => {
      if (!activeBranch || !activeMerchant) return;
      setPrintingOrderId(order.id);
      setPrintNotice(null);
      try {
        const settings = loadMerchantPrinterSettings(activeBranch.id);
        const orderTotal =
          Number(order.subtotal_amount) > 0
            ? Number(order.subtotal_amount)
            : Number(order.total_amount ?? 0);
        const items =
          order.order_items && order.order_items.length > 0
            ? order.order_items.map((it) => ({
                name: it.menu_name_snapshot,
                qty: Number(it.quantity ?? 1),
                priceText: formatIDR(
                  Number(it.unit_price_snapshot ?? 0) * Number(it.quantity ?? 1)
                ),
              }))
            : [{ name: "Pesanan", qty: 1, priceText: formatIDR(orderTotal) }];

        const res = await printReceiptSmart({
          merchantName: activeMerchant.name,
          branchName: activeBranch.branch_name,
          address: activeBranch.address_text,
          orderCode: order.order_code,
          dateTime: new Date(order.created_at).toLocaleString("id-ID", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          }),
          customerName:
            order.recipient_name || order.customer?.full_name || "Pelanggan",
          paymentMethod: order.payment_method,
          items,
          totalText: formatIDR(orderTotal),
          settings,
        });

        setPrintNotice({
          type: res.ok ? "success" : "error",
          text: res.message,
        });
      } catch (err) {
        setPrintNotice({
          type: "error",
          text:
            err instanceof Error ? err.message : "Gagal mencetak struk pesanan.",
        });
      } finally {
        setPrintingOrderId(null);
      }
    },
    [activeBranch, activeMerchant]
  );

  const handleUpdateOrder = async (
    orderId: string,
    nextStatus: "cooking" | "ready" | "cancelled"
  ) => {
    stopOrderAlarm();
    setUpdatingOrderId(orderId);
    setActionError(null);
    try {
      await updateMerchantOrderStatus(orderId, nextStatus);
      if (nextStatus === "cooking" && activeBranch) {
        const settings = loadMerchantPrinterSettings(activeBranch.id);
        if (settings.autoPrint) {
          const target = orders.find((o) => o.id === orderId);
          if (target) {
            void handlePrintOrder(target);
          }
        }
      }
      await loadOrdersAndStats();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Gagal memperbarui status pesanan."
      );
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const pendingCount = useMemo(
    () => orders.filter((o) => o.status === "pending").length,
    [orders]
  );

  const activeQueueCount = useMemo(
    () =>
      orders.filter((o) =>
        ["pending", "cooking", "ready"].includes(o.status)
      ).length,
    [orders]
  );

  const completedTodayCount = stats.completedTodayCount;

  const filteredOrders = useMemo(() => {
    if (tab === "aktif") {
      return orders.filter((o) =>
        ["pending", "cooking", "ready"].includes(o.status)
      );
    }
    if (tab === "riwayat") {
      return orders.filter((o) =>
        ["delivering", "completed", "cancelled"].includes(o.status)
      );
    }
    return orders.filter((o) => o.status === tab);
  }, [orders, tab]);

  if (ctxLoading || ctxError || !user || !activeBranch || !activeMerchant) {
    return (
      <MerchantStateGate
        loading={ctxLoading}
        isAuthenticated={Boolean(user)}
        hasBranch={Boolean(activeBranch)}
        error={ctxError}
        onRetry={reloadMerchants}
      />
    );
  }

  return (
    <MobileShell className="pb-24" onRefresh={loadOrdersAndStats}>
      {/* Merchant Header */}
      <header className="px-page-margin pt-gutter-lg pb-gutter-md flex items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-sm min-w-0">
          {activeMerchant.logo_url ? (
            <img
              src={activeMerchant.logo_url}
              alt={activeMerchant.name}
              className="w-10 h-10 shrink-0 rounded-full object-cover border border-light-outline-variant"
            />
          ) : (
            <span className="w-10 h-10 shrink-0 rounded-full bg-brand-gold text-on-brand-gold inline-flex items-center justify-center">
              <Store className="w-5 h-5" />
            </span>
          )}
          <div className="flex flex-col min-w-0">
            <span className="font-label text-label-lg text-light-on-surface truncate">
              {activeMerchant.name}
            </span>
            {allBranches.length > 1 ? (
              <select
                value={activeBranch.id}
                onChange={(e) => selectBranch(e.target.value)}
                aria-label="Pilih cabang"
                className="font-body text-body-sm text-light-on-surface-variant bg-transparent border-0 p-0 focus:outline-none truncate cursor-pointer"
              >
                {allBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branch_name} — {b.address_text}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                {activeBranch.address_text}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-gutter-sm shrink-0">
          <Link
            href="/merchant/settings"
            aria-label="Pengaturan warung"
            className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface"
          >
            <Settings className="w-4 h-4" />
          </Link>
          <button
            type="button"
            onClick={() => {
              setTab("pending");
              loadOrdersAndStats();
            }}
            aria-label="Notifikasi pesanan"
            className="relative inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {pendingCount > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-brand-gold text-on-brand-gold font-label text-[10px] flex items-center justify-center tabular-nums">
                {pendingCount}
              </span>
            ) : null}
          </button>
        </div>
      </header>

      <main className="px-page-margin flex flex-col gap-gutter-xl">
        {/* Prominent Store Open / Close Switch */}
        <section>
          <button
            type="button"
            role="switch"
            aria-checked={isOpen}
            disabled={togglingOpen}
            onClick={handleToggleOpen}
            className={`w-full rounded-2xl p-4 flex items-center justify-between gap-gutter-md text-left shadow-sm transition-all active:scale-[0.98] cursor-pointer disabled:opacity-70 ${
              isOpen
                ? "bg-success text-on-success shadow-success/25"
                : "bg-light-surface-container-low border-2 border-light-error/40 text-light-on-surface"
            }`}
          >
            <div className="flex items-center gap-gutter-md min-w-0">
              <span
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  isOpen
                    ? "bg-white/20 text-on-success"
                    : "bg-light-error-container text-light-on-error-container"
                }`}
              >
                {togglingOpen ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : isOpen ? (
                  <CheckCircle2 className="w-6 h-6" />
                ) : (
                  <Power className="w-6 h-6" />
                )}
              </span>

              <div className="flex flex-col min-w-0">
                <span className="font-headline text-title-md leading-tight">
                  {togglingOpen
                    ? "Memperbarui Status..."
                    : isOpen
                    ? "Warung Sedang BUKA"
                    : "Warung Sedang TUTUP"}
                </span>
                <span
                  className={`font-body text-body-sm truncate mt-0.5 ${
                    isOpen
                      ? "text-on-success/85"
                      : "text-light-on-surface-variant"
                  }`}
                >
                  {isOpen
                    ? "Siap terima pesanan · Ketuk switch untuk tutup"
                    : "Pesanan dijeda · Ketuk switch untuk buka warung"}
                </span>
              </div>
            </div>

            {/* Sliding Switch */}
            <div className="flex flex-col items-center gap-1 shrink-0">
              <span
                className={`w-14 h-8 rounded-full p-1 flex items-center transition-colors ${
                  isOpen
                    ? "bg-white/30 justify-end"
                    : "bg-light-outline-variant/60 justify-start"
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full shadow-sm transition-transform flex items-center justify-center text-[9px] font-bold ${
                    isOpen
                      ? "bg-white text-success"
                      : "bg-light-error text-on-error"
                  }`}
                >
                  {isOpen ? "ON" : "OFF"}
                </span>
              </span>
            </div>
          </button>
        </section>
        {actionError ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {actionError}
          </div>
        ) : null}

        {printNotice ? (
          <div
            className={`rounded-xl px-gutter-md py-gutter-sm font-body text-body-sm flex items-center justify-between gap-2 ${
              printNotice.type === "success"
                ? "bg-success/15 text-success"
                : "bg-light-error-container text-light-on-error-container"
            }`}
          >
            <span>{printNotice.text}</span>
            <button
              type="button"
              onClick={() => setPrintNotice(null)}
              className="font-label text-label-sm underline shrink-0 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        ) : null}

        {/* Today's Sales Summary */}
        <section className="rounded-xl bg-ink text-on-ink p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-body text-body-sm text-on-ink/80 truncate">
              Penjualan Hari Ini ({activeBranch.branch_name})
            </span>
            <span className="rounded-full bg-dark-surface-container-high text-brand-gold px-gutter-md py-gutter-xs font-label text-label-sm tabular-nums shrink-0">
              {stats.growthPercent !== null
                ? `${stats.growthPercent >= 0 ? "+" : ""}${stats.growthPercent}% vs kemarin`
                : "Hari ini"}
            </span>
          </div>
          <span className="font-headline text-display-lg-mobile text-on-ink tabular-nums">
            {formatIDR(stats.todaySales)}
          </span>
          <div className="grid grid-cols-3 gap-gutter-sm pt-gutter-sm border-t border-dark-outline-variant">
            <div className="flex flex-col">
              <span className="font-body text-body-sm text-on-ink/80">
                Pesanan
              </span>
              <span className="font-headline text-title-md text-on-ink tabular-nums">
                {stats.todayOrderCount}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="font-body text-body-sm text-on-ink/80">
                Diproses
              </span>
              <span className="font-headline text-title-md text-brand-gold tabular-nums">
                {activeQueueCount}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="font-body text-body-sm text-on-ink/80">
                Selesai
              </span>
              <span className="font-headline text-title-md text-on-ink tabular-nums">
                {completedTodayCount}
              </span>
            </div>
          </div>
        </section>

        {/* Incoming & Active Orders Queue */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Pesanan Masuk
            </h1>
            <div className="flex items-center gap-gutter-sm">
              <span className="font-label text-label-md text-light-primary tabular-nums">
                {pendingCount} Perlu Aksi
              </span>
              <button
                type="button"
                onClick={loadOrdersAndStats}
                aria-label="Muat ulang pesanan"
                className="p-1.5 rounded-full bg-light-surface-container-low text-light-on-surface-variant cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingOrders ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="flex items-center gap-gutter-xs overflow-x-auto pb-1">
            {(
              [
                { id: "aktif", label: "Aktif" },
                { id: "pending", label: "Baru" },
                { id: "cooking", label: "Dimasak" },
                { id: "ready", label: "Siap Diambil" },
                { id: "riwayat", label: "Riwayat" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-full px-3.5 py-1.5 font-label text-label-sm whitespace-nowrap cursor-pointer transition-colors ${
                  tab === t.id
                    ? "bg-ink text-on-ink"
                    : "bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {loadingOrders ? (
            <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Memuat pesanan...</span>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center justify-center gap-2 text-center">
              <ClipboardList className="w-8 h-8 text-light-on-surface-variant/60" />
              <p className="font-label text-label-md text-light-on-surface">
                Belum ada pesanan di tab ini
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Pesanan baru dari pelanggan akan muncul otomatis di sini.
              </p>
            </div>
          ) : (
            filteredOrders.map((order) => {
              const orderTotal =
                Number(order.subtotal_amount) > 0
                  ? Number(order.subtotal_amount)
                  : Number(order.total_amount ?? 0);
              const isBusy = updatingOrderId === order.id;

              const badgeStyle =
                order.status === "pending"
                  ? "bg-brand-gold text-on-brand-gold"
                  : order.status === "cooking"
                  ? "bg-ink text-on-ink"
                  : order.status === "ready" || order.status === "completed"
                  ? "bg-success text-on-success"
                  : order.status === "cancelled"
                  ? "bg-light-error-container text-light-on-error-container"
                  : "bg-light-surface-container text-light-on-surface";

              const badgeLabel =
                order.status === "pending"
                  ? "Baru Masuk"
                  : order.status === "cooking"
                  ? "Dimasak"
                  : order.status === "ready"
                  ? "Siap Diambil"
                  : order.status === "delivering"
                  ? "Diantar Kurir"
                  : order.status === "completed"
                  ? "Selesai"
                  : "Dibatalkan";

              return (
                <article
                  key={order.id}
                  className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-md border border-light-outline-variant"
                >
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <div className="flex items-center gap-gutter-sm">
                      <span className="font-mono text-mono-sm text-light-on-surface tabular-nums">
                        {order.order_code}
                      </span>
                      <span
                        className={`rounded-full px-gutter-sm py-gutter-xs font-label text-label-sm ${badgeStyle}`}
                      >
                        {badgeLabel}
                      </span>
                    </div>
                    <span className="font-body text-body-sm text-light-on-surface-variant shrink-0">
                      {new Date(order.created_at).toLocaleString("id-ID", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>

                  {/* Detail Pembeli & Pengantar */}
                  <div className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/70 p-gutter-sm flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <User className="w-4 h-4 text-light-on-surface-variant shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="font-body text-[11px] text-light-on-surface-variant leading-none">
                            Penerima / Pembeli
                          </p>
                          <p className="font-label text-label-md text-light-on-surface truncate mt-0.5">
                            {order.recipient_name ||
                              order.customer?.full_name ||
                              "Pelanggan"}
                            {(order.recipient_phone || order.customer?.phone) ? (
                              <span className="font-normal text-light-on-surface-variant">
                                {" "}
                                ·{" "}
                                {order.recipient_phone || order.customer?.phone}
                              </span>
                            ) : null}
                          </p>
                          {order.dropoff_address ? (
                            <p className="font-body text-[11px] text-light-on-surface-variant flex items-center gap-1 truncate mt-0.5">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                {order.dropoff_address}
                              </span>
                            </p>
                          ) : null}
                        </div>
                      </div>
                      {(order.recipient_phone || order.customer?.phone) ? (
                        <a
                          href={createWhatsAppLink(
                            (order.recipient_phone || order.customer?.phone)!,
                            `Halo ${
                              order.recipient_name ||
                              order.customer?.full_name ||
                              "Pelanggan"
                            }, ini dari ${activeMerchant.name} terkait pesanan ${
                              order.order_code
                            }.`
                          )}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="WhatsApp Pembeli"
                          className="inline-flex items-center gap-1 rounded-full bg-success/15 text-success px-2 py-1 font-label text-[11px] shrink-0"
                        >
                          <MessageCircle className="w-3 h-3" />
                          WA
                        </a>
                      ) : null}
                    </div>

                    <div className="h-px bg-light-outline-variant/60" />

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <Bike className="w-4 h-4 text-brand-gold shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="font-body text-[11px] text-light-on-surface-variant leading-none">
                            Pengantar / Kurir
                          </p>
                          {order.driver ? (
                            <p className="font-label text-label-md text-light-on-surface truncate mt-0.5">
                              {order.driver.profiles?.full_name || "Mitra Driver"}
                              <span className="font-mono text-[11px] font-normal text-light-on-surface-variant">
                                {" "}
                                ·{" "}
                                {order.driver.vehicle_brand
                                  ? `${order.driver.vehicle_brand} (${order.driver.plate_number})`
                                  : order.driver.plate_number}
                              </span>
                            </p>
                          ) : (
                            <p className="font-body text-body-sm text-light-on-surface-variant mt-0.5">
                              {order.status === "cancelled"
                                ? "Tanpa pengantar (dibatalkan)"
                                : "Menunggu kurir mengambil order"}
                            </p>
                          )}
                        </div>
                      </div>
                      {order.driver?.profiles?.phone ? (
                        <a
                          href={createWhatsAppLink(
                            order.driver.profiles.phone,
                            `Halo ${order.driver.profiles.full_name}, ini dari ${activeMerchant.name} terkait pesanan ${order.order_code}.`
                          )}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="WhatsApp Pengantar"
                          className="inline-flex items-center gap-1 rounded-full bg-brand-gold/25 text-light-on-surface px-2 py-1 font-label text-[11px] shrink-0"
                        >
                          <MessageCircle className="w-3 h-3" />
                          WA
                        </a>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-col gap-gutter-xs">
                    {order.order_items && order.order_items.length > 0 ? (
                      order.order_items.map((item) => (
                        <div key={item.id} className="flex flex-col">
                          <span className="font-label text-label-lg text-light-on-surface">
                            {item.quantity}× {item.menu_name_snapshot}
                          </span>
                          {item.item_note ? (
                            <span className="font-body text-body-sm text-light-on-surface-variant">
                              Catatan item: {item.item_note}
                            </span>
                          ) : null}
                        </div>
                      ))
                    ) : null}
                    {order.customer_note ? (
                      <span className="font-body text-body-sm text-light-on-surface-variant">
                        Catatan: {order.customer_note}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between pt-gutter-xs border-t border-light-outline-variant">
                    <div className="flex items-center gap-2">
                      <span className="font-body text-body-sm text-light-on-surface-variant">
                        Total Pendapatan
                      </span>
                      <span className="rounded-full bg-light-surface-container px-2 py-0.5 font-mono text-[10px] uppercase text-light-on-surface-variant">
                        {order.payment_method}
                      </span>
                    </div>
                    <span className="font-headline text-title-md text-light-on-surface tabular-nums">
                      {formatIDR(orderTotal)}
                    </span>
                  </div>

                  {order.status === "pending" ? (
                    <div className="grid grid-cols-2 gap-gutter-md">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateOrder(order.id, "cancelled")}
                        className="inline-flex items-center justify-center rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface px-gutter-lg py-gutter-sm font-label text-label-md cursor-pointer disabled:opacity-50"
                      >
                        Tolak
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateOrder(order.id, "cooking")}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold px-gutter-lg py-gutter-sm font-label text-label-md cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : null}
                        Terima &amp; Masak
                      </button>
                    </div>
                  ) : order.status === "cooking" ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleUpdateOrder(order.id, "ready")}
                      className="w-full inline-flex items-center justify-center gap-gutter-sm rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface px-gutter-lg py-gutter-sm font-label text-label-md cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <PackageCheck className="w-4 h-4 text-success" />
                      )}
                      <span>Tandai Siap Diambil Kurir</span>
                    </button>
                  ) : order.status === "ready" ? (
                    <div className="rounded-full bg-success/10 text-success py-2 text-center font-label text-label-sm">
                      Menunggu Kurir Mengambil Pesanan
                    </div>
                  ) : null}

                  {order.status !== "cancelled" ? (
                    <button
                      type="button"
                      disabled={printingOrderId === order.id}
                      onClick={() => handlePrintOrder(order)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface px-gutter-md py-2 font-label text-label-sm hover:border-ink transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {printingOrderId === order.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Printer className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {printingOrderId === order.id
                          ? "Mencetak Struk..."
                          : "Cetak Struk"}
                      </span>
                    </button>
                  ) : null}
                </article>
              );
            })
          )}
        </section>
      </main>

      <BottomNav role="merchant" />
    </MobileShell>
  );
}
