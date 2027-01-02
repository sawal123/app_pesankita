"use client";

import React, { useCallback, useRef, useState } from "react";
import { TrendingUp, ShoppingBag, Store, Loader2, UtensilsCrossed } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { MerchantStateGate } from "@/components/merchant/MerchantStateGate";
import { merchantError } from "@/lib/utils/merchant";
import { useLiveRefresh } from "@/lib/store/use-live-refresh";
import { useMerchantContext } from "@/lib/store/use-merchant-context";
import {
  getMerchantReport,
  type MerchantReportData,
} from "@/lib/supabase/queries/merchant";
import { formatIDR, formatNumber } from "@/lib/utils/format";

export default function MerchantReportsPage() {
  const {
    user,
    loading: ctxLoading,
    error: ctxError,
    activeMerchant,
    activeBranch,
    reloadMerchants,
  } = useMerchantContext();

  const [period, setPeriod] = useState<"hari" | "minggu" | "bulan">("minggu");
  const [report, setReport] = useState<MerchantReportData>({
    totalRevenue: 0,
    prevRevenue: 0,
    growthPercent: null,
    completedCount: 0,
    topMenus: [],
  });
  const [reportPeriod, setReportPeriod] = useState(period);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadVersion = useRef(0);
  const loadReport = useCallback(
    async (silent = false, signal?: AbortSignal) => {
      if (!activeBranch) return;
      const version = ++loadVersion.current;
      if (!silent) setLoading(true);
      try {
        const data = await getMerchantReport(activeBranch.id, period);
        if (signal?.aborted || version !== loadVersion.current) return;
        setErrorMsg(null);
        setReport(data);
        setReportPeriod(period);
      } catch (err) {
        if (signal?.aborted || version !== loadVersion.current) return;
        setErrorMsg(
          merchantError(err, "Gagal memuat laporan penjualan.")
        );
      } finally {
        if (!signal?.aborted && version === loadVersion.current) setLoading(false);
      }
    },
    [activeBranch, period]
  );

  useLiveRefresh((signal) => loadReport(true, signal), {
    key: activeBranch ? `${activeBranch.id}:${period}` : null,
    privateTopic: activeBranch ? `merchant-branch-${activeBranch.id}` : undefined,
    table: "orders", filter: `branch_id=eq.${activeBranch?.id}`, intervalMs: 15000,
  });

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
    <MobileShell className="pb-24" onRefresh={() => loadReport(true)}>
      <header className="px-page-margin pt-gutter-xl pb-gutter-md border-b border-light-outline-variant bg-light-surface sticky top-0 z-10 flex flex-col gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface">
            Laporan Penjualan
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            {activeMerchant.name} • {activeBranch.branch_name}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-full bg-light-surface-container-low p-1">
          {(["hari", "minggu", "bulan"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`rounded-full py-1.5 font-label text-label-sm capitalize cursor-pointer ${
                period === p
                  ? "bg-ink text-on-ink"
                  : "text-light-on-surface-variant"
              }`}
            >
              {p === "hari" ? "Hari Ini" : p === "minggu" ? "7 Hari" : "30 Hari"}
            </button>
          ))}
        </div>
      </header>

      <p className="px-page-margin pt-3 text-xs text-light-on-surface-variant">Pesanan selesai dan lunas, berdasarkan waktu selesai (WIB). Tidak termasuk ongkir. Penjualan menu terlaris ditampilkan sebelum diskon.</p>
      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg}
          </div>
        ) : null}

        {loading || reportPeriod !== period ? (
          <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Menghitung laporan...</span>
          </div>
        ) : (
          <>
            <section className="rounded-xl bg-ink text-on-ink p-gutter-lg flex flex-col gap-gutter-sm">
              <span className="font-body text-body-sm text-on-ink/80">
                Penjualan setelah Diskon
              </span>
              <span className="font-headline text-display-lg-mobile text-on-ink tabular-nums">
                {formatIDR(report.totalRevenue)}
              </span>
              <span className="inline-flex items-center gap-1 font-label text-label-sm text-brand-gold">
                <TrendingUp className="w-4 h-4" />
                {report.growthPercent !== null
                  ? `${report.growthPercent >= 0 ? "+" : ""}${report.growthPercent}% dibanding periode sebelumnya`
                  : "Data periode berjalan"}
              </span>
            </section>

            <section className="grid grid-cols-2 gap-gutter-md">
              <div className="rounded-xl bg-light-surface-container-low p-gutter-md border border-light-outline-variant flex flex-col gap-1">
                <ShoppingBag className="w-5 h-5 text-light-primary" />
                <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                  {formatNumber(report.completedCount)}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Pesanan Selesai
                </span>
              </div>
              <div className="rounded-xl bg-light-surface-container-low p-gutter-md border border-light-outline-variant flex flex-col gap-1">
                <Store className="w-5 h-5 text-brand-gold" />
                <span className="font-headline text-headline-md text-light-on-surface truncate">
                  {activeBranch.is_open ? "Buka" : "Tutup"}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Status Cabang
                </span>
              </div>
            </section>

            <section className="flex flex-col gap-gutter-md">
              <h2 className="font-headline text-title-md text-light-on-surface">
                Menu Terlaris
              </h2>
              {report.topMenus.length === 0 ? (
                <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center justify-center gap-2 text-center">
                  <UtensilsCrossed className="w-8 h-8 text-light-on-surface-variant/60" />
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Belum ada transaksi menu pada periode ini.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-gutter-sm">
                  {report.topMenus.map((m, i) => (
                    <div
                      key={m.name}
                      className="rounded-xl bg-light-surface-container-low p-gutter-md flex items-center justify-between"
                    >
                      <div className="flex items-center gap-gutter-md min-w-0">
                        <span className="w-8 h-8 rounded-full bg-brand-gold text-on-brand-gold font-label text-label-md flex items-center justify-center tabular-nums shrink-0">
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-label text-label-lg text-light-on-surface truncate">
                            {m.name}
                          </p>
                          <p className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                            {formatNumber(m.sold)} porsi terjual
                          </p>
                        </div>
                      </div>
                      <span className="font-label text-label-md text-light-on-surface tabular-nums shrink-0">
                        {formatIDR(m.revenue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <BottomNav role="merchant" />
    </MobileShell>
  );
}
