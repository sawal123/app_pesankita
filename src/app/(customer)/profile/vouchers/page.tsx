"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Tag, Loader2, ArrowRight, RefreshCw } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { useCart } from "@/lib/store/cart-context";
import {
  getActivePromos,
  type PublicPromoWithBranch,
} from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";

export default function VouchersPage() {
  const router = useRouter();
  const { branch, setSelectedPromoId } = useCart();
  const [promos, setPromos] = useState<PublicPromoWithBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPromos = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setErrorMsg(null);
    try {
      const data = await getActivePromos();
      // Promo dari cabang yang sudah nonaktif/terhapus disembunyikan.
      setPromos(data.filter((p) => p.branch != null));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memuat promo.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPromos();
  }, [loadPromos]);

  const handleUsePromo = (promo: PublicPromoWithBranch) => {
    if (!promo.branch) return;
    if (branch && branch.branchId === promo.branch_id) {
      setSelectedPromoId(promo.id);
      router.push("/checkout");
    } else if (promo.branch.merchants?.slug) {
      router.push(`/warung?slug=${promo.branch.merchants.slug}`);
    }
  };

  return (
    <MobileShell className="pb-12" onRefresh={() => loadPromos(true)}>
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center gap-gutter-md bg-light-surface sticky top-0 z-10">
        <Link
          href="/profile"
          aria-label="Kembali"
          className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <h1 className="font-headline text-headline-md text-light-on-surface">
          Voucher &amp; Promo Aktif
        </h1>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-md">
        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => loadPromos()}
              className="inline-flex items-center gap-1 rounded-full bg-light-error text-on-error px-3 py-1 font-label text-label-sm cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Coba Lagi
            </button>
          </div>
        ) : null}
        {loading ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl flex items-center justify-center gap-2 text-body-sm text-light-on-surface-variant">
            <Loader2 className="w-5 h-5 animate-spin text-brand-gold" />
            <span>Memuat promo warung...</span>
          </div>
        ) : promos.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center flex flex-col items-center gap-2">
            <Tag className="w-8 h-8 text-light-on-surface-variant/60" />
            <p className="font-label text-label-md text-light-on-surface">
              Belum ada promo aktif saat ini
            </p>
          </div>
        ) : (
          promos.map((promo) => {
            const discountLabel =
              promo.discount_type === "percent"
                ? `Diskon ${promo.discount_value}%`
                : `Potongan ${formatIDR(Number(promo.discount_value))}`;

            return (
              <article
                key={promo.id}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-sm"
              >
                <div className="flex items-start gap-gutter-sm">
                  <span className="w-9 h-9 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center shrink-0">
                    <Tag className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-headline text-title-md text-light-on-surface">
                      {promo.title}
                    </h2>
                    <p className="font-label text-label-sm text-light-primary">
                      {promo.branch?.merchants?.name || "Warung"} •{" "}
                      {promo.branch?.branch_name}
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      {discountLabel}
                      {Number(promo.min_order_amount) > 0
                        ? ` • Min. belanja ${formatIDR(Number(promo.min_order_amount))}`
                        : " • Tanpa minimal belanja"}
                    </p>
                  </div>
                </div>
                {promo.description ? (
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    {promo.description}
                  </p>
                ) : null}
                <div className="flex items-center justify-end pt-gutter-sm border-t border-light-outline-variant">
                  <button
                    type="button"
                    onClick={() => handleUsePromo(promo)}
                    className="inline-flex items-center gap-1 rounded-full bg-ink text-on-ink px-gutter-md py-1.5 font-label text-label-sm cursor-pointer"
                  >
                    {branch && branch.branchId === promo.branch_id
                      ? "Pakai di Checkout"
                      : "Kunjungi Warung"}
                    <ArrowRight className="w-3.5 h-3.5" />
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
