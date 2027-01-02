"use client";

import Image from "next/image";
import React, { useCallback, useRef, useMemo, useState } from "react";
import Link from "next/link";
import {
  Plus,
  Pencil,
  Search,
  Loader2,
  UtensilsCrossed,
  FolderKanban,
  Trash2,
  Check,
  X,
  ShoppingBag,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { MerchantStateGate } from "@/components/merchant/MerchantStateGate";
import { merchantError } from "@/lib/utils/merchant";
import { useLiveRefresh } from "@/lib/store/use-live-refresh";
import { useMerchantContext } from "@/lib/store/use-merchant-context";
import {
  createMerchantCategory,
  deleteMerchantCategory,
  getBranchMenuSoldCounts,
  getBranchMenus,
  getMerchantCategories,
  updateMenu,
  updateMerchantCategory,
} from "@/lib/supabase/queries/merchant";
import { formatIDR } from "@/lib/utils/format";
import type { Menu, MerchantCategory } from "@/types/database";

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
  const [soldCounts, setSoldCounts] = useState<Record<string, number>>({});
  const [masterCategories, setMasterCategories] = useState<MerchantCategory[]>(
    []
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Semua");

  // Master Kategori Modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState("");
  const [catBusy, setCatBusy] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);

  const loadVersion = useRef(0);
  const loadMenus = useCallback(
    async (silent = false, signal?: AbortSignal) => {
      if (!activeBranch || !activeMerchant) return;
      const version = ++loadVersion.current;
      if (!silent) setLoading(true);
      try {
        const [menuData, catData, soldData] = await Promise.all([
          getBranchMenus(activeBranch.id),
          getMerchantCategories(activeMerchant.id),
          getBranchMenuSoldCounts(activeBranch.id),
        ]);
        if (signal?.aborted || version !== loadVersion.current) return;
        setLoadError(null);
        setMenus(menuData);
        setMasterCategories(catData);
        setSoldCounts(soldData);
      } catch (err) {
        if (signal?.aborted || version !== loadVersion.current) return;
        setLoadError(
          merchantError(err, "Gagal memuat daftar menu.")
        );
      } finally {
        if (!signal?.aborted && version === loadVersion.current) setLoading(false);
      }
    },
    [activeBranch, activeMerchant]
  );

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMerchant || !newCatName.trim()) return;
    setCatBusy(true);
    setCatError(null);
    try {
      const created = await createMerchantCategory(
        activeMerchant.id,
        newCatName.trim(),
        masterCategories.length
      );
      setMasterCategories((prev) => [...prev, created]);
      setNewCatName("");
      await loadMenus(true);
    } catch (err) {
      setCatError(
        merchantError(err, "Gagal menambah kategori.")
      );
    } finally {
      setCatBusy(false);
    }
  };

  const handleSaveEditCategory = async (cat: MerchantCategory) => {
    if (!activeMerchant || !editingCatName.trim()) return;
    setCatBusy(true);
    setCatError(null);
    try {
      const updated = await updateMerchantCategory(cat.id, editingCatName);
      setMasterCategories((prev) =>
        prev.map((c) => (c.id === cat.id ? updated : c))
      );
      setMenus((prev) =>
        prev.map((m) =>
          m.category === cat.name ? { ...m, category: updated.name } : m
        )
      );
      if (categoryFilter === cat.name) setCategoryFilter(updated.name);
      setEditingCatId(null);
      setEditingCatName("");
      await loadMenus(true);
    } catch (err) {
      setCatError(
        merchantError(err, "Gagal mengubah nama kategori.")
      );
    } finally {
      setCatBusy(false);
    }
  };

  const handleDeleteCategory = async (cat: MerchantCategory) => {
    if (
      !window.confirm(
        `Hapus kategori "${cat.name}" dari master kategori? Menu yang sudah ada tetap aman.`
      )
    ) {
      return;
    }
    setCatBusy(true);
    setCatError(null);
    try {
      await deleteMerchantCategory(cat.id);
      setMasterCategories((prev) => prev.filter((c) => c.id !== cat.id));
      await loadMenus(true);
    } catch (err) {
      setCatError(
        merchantError(err, "Gagal menghapus kategori.")
      );
    } finally {
      setCatBusy(false);
    }
  };

  useLiveRefresh((signal) => loadMenus(true, signal), {
    key: activeBranch ? activeBranch.id : null,
    privateTopic: activeBranch ? `merchant-branch-${activeBranch.id}` : undefined,
    table: "orders", filter: `branch_id=eq.${activeBranch?.id}`, intervalMs: 15000,
  });

  const handleToggleAvailability = async (item: Menu) => {
    if (!activeBranch || togglingId) return;
    setTogglingId(item.id);
    setErrorMsg(null);
    try {
      const updated = await updateMenu(item.id, activeBranch.id, {
        is_available: !item.is_available,
      });
      setMenus((prev) =>
        prev.map((m) => (m.id === item.id ? updated : m))
      );
      await loadMenus(true);
    } catch (err) {
      setErrorMsg(
        merchantError(err, "Gagal mengubah ketersediaan menu.")
      );
    } finally {
      setTogglingId(null);
    }
  };

  const categories = useMemo(() => {
    const combined = [
      ...masterCategories.map((c) => c.name),
      ...menus.map((m) => m.category),
    ].filter(Boolean);
    const unique = Array.from(new Set(combined));
    return ["Semua", ...unique];
  }, [masterCategories, menus]);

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
    <MobileShell
      className="pb-24"
      onRefresh={() => loadMenus(true)}
      refreshDisabled={catModalOpen}
    >
      <header className="px-page-margin pt-gutter-xl pb-gutter-md border-b border-light-outline-variant bg-light-surface sticky top-0 z-10 flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-headline text-headline-lg text-light-on-surface">
              Kelola Menu &amp; Stok
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant truncate">
              {activeMerchant.name} • {activeBranch.branch_name}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCatError(null);
                setEditingCatId(null);
                setCatModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface px-3 py-2 font-label text-label-sm cursor-pointer"
            >
              <FolderKanban className="w-4 h-4" />
              Kategori
            </button>
            <Link
              href="/merchant/menus/new"
              className="inline-flex items-center gap-1 rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-2 font-label text-label-sm shrink-0"
            >
              <Plus className="w-4 h-4" />
              Tambah
            </Link>
          </div>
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
        {(errorMsg || loadError) ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg || loadError}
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
                  <Image width={80} height={80}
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
                  <div className="flex items-center gap-2 font-body text-body-sm text-light-on-surface-variant">
                    <span className="truncate">{item.category}</span>
                    <span aria-hidden="true">•</span>
                    <span className="inline-flex items-center gap-1 shrink-0 tabular-nums font-medium text-light-on-surface">
                      <ShoppingBag className="w-3.5 h-3.5 text-brand-gold" />
                      Terjual {soldCounts[item.id] ?? 0}
                    </span>
                  </div>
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

      {catModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-ink/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-md bg-light-surface rounded-t-2xl sm:rounded-2xl p-page-margin flex flex-col gap-gutter-md max-h-[85dvh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-headline-md text-light-on-surface">
                  Master Kategori Menu
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Atur kategori yang tampil saat tambah atau edit menu.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                aria-label="Tutup"
                className="w-9 h-9 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {catError ? (
              <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
                {catError}
              </div>
            ) : null}

            <form
              onSubmit={handleAddCategory}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Nama kategori baru (mis. Kopi Susu)"
                className="flex-1 min-w-0 rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 font-body text-body-sm focus:border-ink focus:outline-none"
              />
              <button
                type="submit"
                disabled={catBusy || !newCatName.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-brand-gold text-on-brand-gold px-3.5 py-2.5 font-label text-label-sm cursor-pointer disabled:opacity-50 shrink-0"
              >
                {catBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                Tambah
              </button>
            </form>

            <div className="flex flex-col gap-2">
              {masterCategories.length === 0 ? (
                <div className="rounded-xl bg-light-surface-container-low border border-dashed border-light-outline-variant p-gutter-lg text-center font-body text-body-sm text-light-on-surface-variant">
                  Belum ada master kategori khusus. Tambahkan kategori pertama
                  warung Anda di atas.
                </div>
              ) : (
                masterCategories.map((cat) => {
                  const isEditing = editingCatId === cat.id;
                  const count = menus.filter(
                    (m) => m.category === cat.name
                  ).length;

                  return (
                    <div
                      key={cat.id}
                      className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      {isEditing ? (
                        <div className="flex-1 flex items-center gap-2">
                          <input
                            type="text"
                            value={editingCatName}
                            onChange={(e) => setEditingCatName(e.target.value)}
                            autoFocus
                            className="flex-1 min-w-0 rounded-lg bg-light-surface border border-ink px-2.5 py-1.5 font-body text-body-sm focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={catBusy || !editingCatName.trim()}
                            onClick={() => handleSaveEditCategory(cat)}
                            aria-label="Simpan kategori"
                            className="w-8 h-8 rounded-lg bg-ink text-on-ink flex items-center justify-center cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCatId(null);
                              setEditingCatName("");
                            }}
                            aria-label="Batal edit"
                            className="w-8 h-8 rounded-lg bg-light-surface border border-light-outline-variant flex items-center justify-center text-light-on-surface cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0">
                            <p className="font-label text-label-md text-light-on-surface truncate">
                              {cat.name}
                            </p>
                            <p className="font-body text-[11px] text-light-on-surface-variant">
                              {count} menu di cabang ini
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={catBusy}
                              onClick={() => {
                                setEditingCatId(cat.id);
                                setEditingCatName(cat.name);
                              }}
                              aria-label={`Ubah ${cat.name}`}
                              className="w-8 h-8 rounded-lg bg-light-surface border border-light-outline-variant flex items-center justify-center text-light-on-surface cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={catBusy}
                              onClick={() => handleDeleteCategory(cat)}
                              aria-label={`Hapus ${cat.name}`}
                              className="w-8 h-8 rounded-lg bg-light-error-container/70 text-light-on-error-container flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : null}

      <BottomNav role="merchant" />
    </MobileShell>
  );
}
