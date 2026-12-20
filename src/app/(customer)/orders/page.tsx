"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ReceiptText,
  ChevronRight,
  Bike,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  LogIn,
  RefreshCw,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { useAuth } from "@/lib/store/auth-context";
import { supabase } from "@/lib/supabase/client";
import {
  getCustomerOrders,
  type CustomerOrderRow,
} from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";

function getStatusMeta(status: string) {
  switch (status) {
    case "pending":
      return { label: "Menunggu Warung", tone: "bg-brand-gold text-on-brand-gold" };
    case "cooking":
      return { label: "Sedang Dimasak", tone: "bg-ink text-on-ink" };
    case "ready":
      return { label: "Siap Diambil Kurir", tone: "bg-brand-gold text-on-brand-gold" };
    case "delivering":
      return { label: "Sedang Diantar", tone: "bg-brand-gold text-on-brand-gold" };
    case "completed":
      return { label: "Selesai", tone: "bg-success/10 text-success" };
    case "cancelled":
      return {
        label: "Dibatalkan",
        tone: "bg-light-error-container text-light-on-error-container",
      };
    default:
      return { label: status, tone: "bg-light-surface-container text-light-on-surface" };
  }
}

export default function OrdersPage() {
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<"active" | "history">("active");
  const [orders, setOrders] = useState<CustomerOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadOrders = useCallback(async () => {
    if (!user) return;
    try {
      const data = await getCustomerOrders(user.id);
      setOrders(data);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat pesanan."
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    loadOrders();

    const channel = supabase
      .channel(`customer-orders-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders",
          filter: `customer_id=eq.${user.id}`,
        },
        () => {
          if (reloadTimer.current) clearTimeout(reloadTimer.current);
          reloadTimer.current = setTimeout(() => {
            loadOrders();
          }, 500);
        }
      )
      .subscribe();

    return () => {
      if (reloadTimer.current) clearTimeout(reloadTimer.current);
      supabase.removeChannel(channel);
    };
  }, [authLoading, user, loadOrders]);

  const filtered = orders.filter((o) =>
    tab === "active"
      ? ["pending", "cooking", "ready", "delivering"].includes(o.status)
      : ["completed", "cancelled"].includes(o.status)
  );

  return (
    <MobileShell className="pb-24" onRefresh={user ? loadOrders : undefined}>
      <header className="px-page-margin pt-gutter-xl pb-gutter-md flex flex-col gap-gutter-md border-b border-light-outline-variant bg-light-surface sticky top-0 z-10">
        <h1 className="font-headline text-headline-lg text-light-on-surface">
          Pesanan Saya
        </h1>
        <div className="grid grid-cols-2 gap-gutter-sm rounded-full bg-light-surface-container-low p-1">
          <button
            type="button"
            onClick={() => setTab("active")}
            className={`rounded-full py-2 font-label text-label-md transition-colors cursor-pointer ${
              tab === "active"
                ? "bg-ink text-on-ink"
                : "text-light-on-surface-variant"
            }`}
          >
            Sedang Berjalan
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`rounded-full py-2 font-label text-label-md transition-colors cursor-pointer ${
              tab === "history"
                ? "bg-ink text-on-ink"
                : "text-light-on-surface-variant"
            }`}
          >
            Riwayat
          </button>
        </div>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-md">
        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={loadOrders}
              className="inline-flex items-center gap-1 rounded-full bg-light-error text-on-error px-3 py-1 font-label text-label-sm cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Coba Lagi
            </button>
          </div>
        ) : null}
        {authLoading || loading ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
            <Loader2 className="w-5 h-5 animate-spin text-brand-gold" />
            <span>Memuat pesanan...</span>
          </div>
        ) : !user ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center flex flex-col items-center gap-gutter-md">
            <LogIn className="w-8 h-8 text-brand-gold" />
            <p className="font-label text-label-lg text-light-on-surface">
              Masuk untuk melihat pesanan Anda
            </p>
            <Link
              href="/login"
              className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-2 font-label text-label-md"
            >
              Masuk Sekarang
            </Link>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
            <ReceiptText className="w-8 h-8 text-light-on-surface-variant" />
            <p className="font-label text-label-lg text-light-on-surface">
              Belum ada pesanan
            </p>
          </div>
        ) : (
          filtered.map((order) => {
            const meta = getStatusMeta(order.status);
            const itemsSummary = (order.order_items ?? [])
              .map((i) => `${i.quantity}× ${i.menu_name_snapshot}`)
              .join(", ");

            return (
              <Link
                key={order.id}
                href={`/orders/detail?id=${order.id}`}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md hover:border-ink transition-colors"
              >
                <div className="flex items-center justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <span className="w-9 h-9 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center shrink-0">
                      {order.status === "delivering" ? (
                        <Bike className="w-4 h-4" />
                      ) : order.status === "completed" ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : order.status === "cancelled" ? (
                        <XCircle className="w-4 h-4" />
                      ) : (
                        <Clock className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="font-label text-label-lg text-light-on-surface truncate">
                        {order.branch?.merchants?.name || "Warung"} •{" "}
                        {order.branch?.branch_name}
                      </p>
                      <p className="font-mono text-mono-sm text-light-on-surface-variant">
                        {order.order_code} •{" "}
                        {new Date(order.created_at).toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-gutter-md py-1 font-label text-label-sm shrink-0 ${meta.tone}`}
                  >
                    {meta.label}
                  </span>
                </div>

                {itemsSummary ? (
                  <p className="font-body text-body-md text-light-on-surface-variant line-clamp-2">
                    {itemsSummary}
                  </p>
                ) : null}

                <div className="flex items-center justify-between pt-gutter-sm border-t border-light-outline-variant">
                  <span className="font-label text-label-lg text-light-on-surface tabular-nums">
                    {formatIDR(Number(order.total_amount))}
                  </span>
                  <span className="inline-flex items-center gap-1 font-label text-label-md text-light-primary">
                    {["pending", "cooking", "ready", "delivering"].includes(
                      order.status
                    )
                      ? "Lacak Pesanan"
                      : "Lihat Detail"}
                    <ChevronRight className="w-4 h-4" />
                  </span>
                </div>
              </Link>
            );
          })
        )}
      </main>

      <BottomNav role="customer" />
    </MobileShell>
  );
}
