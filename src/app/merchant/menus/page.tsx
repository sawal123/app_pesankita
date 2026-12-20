"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Pencil, Search, Loader2, UtensilsCrossed } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { MerchantStateGate } from "@/components/merchant/MerchantStateGate";
import { useMerchantContext } from "@/lib/store/use-merchant-context";
import { getBranchMenus, updateMenu } from "@/lib/supabase/queries/merchant";
import { formatIDR } from "@/lib/utils/format";
import type { Menu } from "@/types/database";

export default function MerchantMenusPage() {
  const {
    user,
    loading: ctxLoading,
    error: ctxError,
    activeMerchant,
    activeBranch,
    reloadMerchants,
  } = useMerchantContext();

  const [menus, setMenus] = useState<Menu[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Semua");

  const loadMenus = useCallback(
    async (silent = false) => {
      if (!activeBranch) return;
      if (!silent) setLoading(true);
      setErrorMsg(null);
      try {
        const data = await getBranchMenus(activeBranch.id);
        setMenus(data);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal memuat daftar menu."
        );
      } finally {
        setLoading(false);
      }
    },
    [activeBranch]
  );

  useEffect(() => {
    if (activeBranch) {
      loadMenus();
    }
  }, [activeBranch, loadMenus]);

  const handleToggleAvailability = async (item: Menu) => {
    setTogglingId(item.id);
    setErrorMsg(null);
    try {
      const updated = await updateMenu(item.id, {
        is_available: !item.is_available,
      });
      setMenus((prev) =>
        prev.map((m) => (m.id === item.id ? updated : m))
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengubah ketersediaan menu."
      );
    } finally {
      setTogglingId(null);
    }
  };

  const categories = useMemo(() => {
    const unique = Array.from(new Set(menus.map((m) => m.category)));
    return ["Semua", ...unique];
  }, [menus]);

  const filtered = useMemo(() => {
    return menus.filter((m) => {
      const matchCat =
        categoryFilter === "Semua" || m.category === categoryFilter;
      const matchQuery =
        !query.trim() ||
        m.name.toLowerCase().includes(query.toLowerCase()) ||
        m.category.toLowerCase().includes(query.toLowerCase());
      return matchCat && matchQuery;
    });
  }, [menus, categoryFilter, query]);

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
    <MobileShell className="pb-24" onRefresh={() => loadMenus(true)}>
      <header className="px-page-margin pt-gutter-xl pb-gutter-md border-b border-light-outline-variant bg-light-surface sticky top-0 z-10 flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between">
          <div className="min-w-0">
            <h1 className="font-headline text-headline-lg text-light-on-surface">
              Kelola Menu &amp; Stok
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant truncate">
              {activeMerchant.name} • {activeBranch.branch_name}
            </p>
          </div>
          <Link
            href="/merchant/menus/new"
            className="inline-flex items-center gap-1 rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-2 font-label text-label-sm shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah
          </Link>
        </div>

        <label className="flex items-center gap-gutter-sm rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2">
          <Search className="w-4 h-4 text-light-on-surface-variant" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama menu..."
            className="w-full bg-transparent border-0 p-0 font-body text-body-sm focus:outline-none"
          />
        </label>

        {categories.length > 1 ? (
          <div className="flex items-center gap-gutter-xs overflow-x-auto pb-0.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-full px-3 py-1 font-label text-label-sm whitespace-nowrap cursor-pointer ${
                  categoryFilter === cat
                    ? "bg-ink text-on-ink"
                    : "bg-light-surface-container-low text-light-on-surface-variant"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        ) : null}
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-md">
        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg}
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Memuat daftar menu...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center justify-center gap-gutter-sm text-center">
            <UtensilsCrossed className="w-8 h-8 text-light-on-surface-variant/60" />
            <p className="font-label text-label-md text-light-on-surface">
              {menus.length === 0
                ? "Belum ada menu di cabang ini"
                : "Menu tidak ditemukan"}
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              {menus.length === 0
                ? "Tambahkan menu pertama warung Anda sekarang."
                : "Coba ubah kata kunci pencarian atau kategori."}
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const isAvail = item.is_available;
            const isToggling = togglingId === item.id;
            return (
              <article
                key={item.id}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center gap-gutter-md"
              >
                {item.image_url ? (
                  <img
                    src={item.image_url}
                    alt={item.name}
                    className={`w-20 h-20 rounded-md object-cover shrink-0 ${
                      !isAvail ? "opacity-50 grayscale" : ""
                    }`}
                  />
                ) : (
                  <div
                    className={`w-20 h-20 rounded-md bg-light-surface-container flex items-center justify-center text-light-on-surface-variant shrink-0 ${
                      !isAvail ? "opacity-50" : ""
                    }`}
                  >
                    <UtensilsCrossed className="w-6 h-6" />
                  </div>
                )}

                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-label text-label-lg text-light-on-surface truncate">
                      {item.name}
                    </h2>
                    <Link
                      href={`/merchant/menus/edit?id=${item.id}`}
                      aria-label={`Edit ${item.name}`}
                      className="p-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface shrink-0"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {item.category}
                  </span>
                  <div className="flex items-center justify-between pt-1">
                    <span className="font-label text-label-md text-light-on-surface tabular-nums">
                      {formatIDR(Number(item.price))}
                    </span>
                    <button
                      type="button"
                      disabled={isToggling}
                      onClick={() => handleToggleAvailability(item)}
                      className={`rounded-full px-3 py-1 font-label text-label-sm cursor-pointer transition-colors disabled:opacity-50 ${
                        isAvail
                          ? "bg-success/15 text-success"
                          : "bg-light-error-container text-light-on-error-container"
                      }`}
                    >
                      {isToggling
                        ? "Menyimpan..."
                        : isAvail
                        ? "Tersedia"
                        : "Habis"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </main>

      <BottomNav role="merchant" />
    </MobileShell>
  );
}
