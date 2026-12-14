"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Loader2,
  ReceiptText,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { useAuth } from "@/lib/store/auth-context";
import {
  getCustomerOrders,
  type CustomerOrderRow,
} from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";

export default function OrderHistoryPage() {
  const { user, loading: authLoading } = useAuth();
  const [orders, setOrders] = useState<CustomerOrderRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    let active = true;
    async function load() {
      try {
        const data = await getCustomerOrders(user!.id);
        if (active) {
          setOrders(
            data.filter((o) =>
              ["completed", "cancelled"].includes(o.status)
            )
          );
        }
      } catch (err) {
        console.error("Gagal memuat riwayat pesanan:", err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  return (
    <MobileShell className="pb-12">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center gap-gutter-md bg-light-surface sticky top-0 z-10">
        <Link
          href="/profile"
          aria-label="Kembali"
          className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <h1 className="font-headline text-headline-md text-light-on-surface">
          Riwayat Pesanan
        </h1>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-md">
        {authLoading || loading ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl flex items-center justify-center gap-2 text-body-sm text-light-on-surface-variant">
            <Loader2 className="w-5 h-5 animate-spin text-brand-gold" />
            <span>Memuat riwayat...</span>
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center flex flex-col items-center gap-2">
            <ReceiptText className="w-8 h-8 text-light-on-surface-variant/60" />
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Belum ada riwayat pesanan selesai atau dibatalkan.
            </p>
          </div>
        ) : (
          orders.map((order) => {
            const itemsSummary = (order.order_items ?? [])
              .map((i) => `${i.quantity}× ${i.menu_name_snapshot}`)
              .join(", ");
            const warungSlug = order.branch?.merchants?.slug;

            return (
              <article
                key={order.id}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant">
                    {order.order_code} •{" "}
                    {new Date(order.created_at).toLocaleDateString("id-ID", {
                      day: "numeric",
                      month: "short",
                    })}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 font-label text-label-sm ${
                      order.status === "cancelled"
                        ? "text-light-error"
                        : "text-success"
                    }`}
                  >
                    {order.status === "cancelled" ? (
                      <XCircle className="w-3.5 h-3.5" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {order.status === "cancelled" ? "Dibatalkan" : "Selesai"}
                  </span>
                </div>
                <h2 className="font-headline text-title-md text-light-on-surface">
                  {order.branch?.merchants?.name || "Warung"} •{" "}
                  {order.branch?.branch_name}
                </h2>
                {itemsSummary ? (
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    {itemsSummary}
                  </p>
                ) : null}
                <div className="flex items-center justify-between pt-gutter-sm border-t border-light-outline-variant">
                  <span className="font-label text-label-lg text-light-on-surface tabular-nums">
                    {formatIDR(Number(order.total_amount))}
                  </span>
                  <Link
                    href={warungSlug ? `/warung/${warungSlug}` : `/orders/${order.id}`}
                    className="inline-flex items-center gap-1 rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-1.5 font-label text-label-sm"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Pesan Lagi
                  </Link>
                </div>
              </article>
            );
          })
        )}
      </main>
    </MobileShell>
  );
}
