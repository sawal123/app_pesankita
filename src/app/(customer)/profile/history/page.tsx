"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Loader2,
  ReceiptText,
  RefreshCw,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { useAuth } from "@/lib/store/auth-context";
import { useCart } from "@/lib/store/cart-context";
import {
  getCustomerOrders,
  type CustomerOrderRow,
} from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";

export default function OrderHistoryPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { branch: cartBranch, addItem } = useCart();
  const [orders, setOrders] = useState<CustomerOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadHistory = useCallback(
    async (silent = false) => {
      if (!user) return;
      if (!silent) setLoading(true);
      setErrorMsg(null);
      try {
        const data = await getCustomerOrders(user.id);
        setOrders(
          data.filter((o) => ["completed", "cancelled"].includes(o.status))
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal memuat riwayat pesanan."
        );
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    loadHistory();
  }, [authLoading, user, loadHistory]);

  const handleReorder = (order: CustomerOrderRow) => {
    const b = order.branch;
    if (!b || !b.merchants || !b.lat) {
      router.push(`/orders/detail?id=${order.id}`);
      return;
    }

    if (cartBranch && cartBranch.branchId !== b.id) {
      const ok = window.confirm(
        `Keranjang saat ini berisi pesanan dari ${cartBranch.merchantName}. Ganti ke ${b.merchants.name}? Item lama akan dihapus.`
      );
      if (!ok) return;
    }

    for (const item of order.order_items ?? []) {
      if (!item.menu_id) continue;
      const spiceLevel =
        typeof item.selected_options?.spice_level === "string"
          ? item.selected_options.spice_level
          : undefined;
      const extraPrice =
        typeof item.selected_options?.extra_price === "number"
          ? item.selected_options.extra_price
          : undefined;
      addItem(
        {
          branchId: b.id,
          branchName: b.branch_name,
          merchantName: b.merchants.name,
          merchantSlug: b.merchants.slug,
          addressText: b.address_text,
          lat: Number(b.lat),
          lng: Number(b.lng),
        },
        {
          menuId: item.menu_id,
          name: item.menu_name_snapshot,
          price: Number(item.unit_price_snapshot),
          imageUrl: null,
          quantity: item.quantity,
          spiceLevel,
          extraPrice,
          note: item.item_note ?? undefined,
        }
      );
    }
    router.push("/checkout");
  };

  return (
    <MobileShell
      className="pb-12"
      onRefresh={user ? () => loadHistory(true) : undefined}
    >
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
        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => loadHistory()}
              className="inline-flex items-center gap-1 rounded-full bg-light-error text-on-error px-3 py-1 font-label text-label-sm cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Coba Lagi
            </button>
          </div>
        ) : null}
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
                  <button
                    type="button"
                    onClick={() => handleReorder(order)}
                    className="inline-flex items-center gap-1 rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-1.5 font-label text-label-sm cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Pesan Lagi
                  </button>
                </div>
              </article>
            );
          })
        )}
      </main>
    </MobileShell>
  );
}
