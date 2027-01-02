"use client";

import React, { useCallback, useRef, useState } from "react";
import { Tag, Plus, Pencil, Trash2, Loader2, X, Save } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { MerchantStateGate } from "@/components/merchant/MerchantStateGate";
import { merchantError } from "@/lib/utils/merchant";
import { useLiveRefresh } from "@/lib/store/use-live-refresh";
import { useMerchantContext } from "@/lib/store/use-merchant-context";
import {
  createMerchantPromo,
  deleteMerchantPromo,
  getBranchPromos,
  updateMerchantPromo,
} from "@/lib/supabase/queries/merchant";
import { formatIDR } from "@/lib/utils/format";
import type { MerchantPromo, PromoDiscountType } from "@/types/database";

export default function MerchantPromosPage() {
  const {
    user,
    loading: ctxLoading,
    error: ctxError,
    activeMerchant,
    activeBranch,
    reloadMerchants,
  } = useMerchantContext();

  const [promos, setPromos] = useState<MerchantPromo[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Modal state for Create / Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<MerchantPromo | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [discountType, setDiscountType] =
    useState<PromoDiscountType>("percent");
  const [discountValue, setDiscountValue] = useState("10");
  const [minOrderAmount, setMinOrderAmount] = useState("0");
  const [isActive, setIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadVersion = useRef(0);
  const loadPromos = useCallback(
    async (silent = false, signal?: AbortSignal) => {
      if (!activeBranch) return;
      const version = ++loadVersion.current;
      if (!silent) setLoading(true);
      try {
        const data = await getBranchPromos(activeBranch.id);
        if (signal?.aborted || version !== loadVersion.current) return;
        setLoadError(null);
        setPromos(data);
      } catch (err) {
        if (signal?.aborted || version !== loadVersion.current) return;
        setLoadError(
          merchantError(err, "Gagal memuat daftar promo.")
        );
      } finally {
        if (!signal?.aborted && version === loadVersion.current) setLoading(false);
      }
    },
    [activeBranch]
  );

  useLiveRefresh((signal) => loadPromos(true, signal), {
    key: activeBranch ? activeBranch.id : null,
    privateTopic: activeBranch ? `merchant-branch-${activeBranch.id}` : undefined,
    table: "orders", filter: `branch_id=eq.${activeBranch?.id}`, intervalMs: 15000,
  });

  const openCreateModal = () => {
    setErrorMsg(null);
    setEditingPromo(null);
    setTitle("");
    setDescription("");
    setDiscountType("percent");
    setDiscountValue("10");
    setMinOrderAmount("0");
    setIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (promo: MerchantPromo) => {
    setErrorMsg(null);
    setEditingPromo(promo);
    setTitle(promo.title);
    setDescription(promo.description ?? "");
    setDiscountType(promo.discount_type);
    setDiscountValue(String(promo.discount_value));
    setMinOrderAmount(String(promo.min_order_amount));
    setIsActive(promo.is_active);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranch) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (!discountValue.trim() || !minOrderAmount.trim()) throw new Error("Isi nilai diskon dan minimum belanja.");
      const val = Number(discountValue);
      const minOrd = Number(minOrderAmount);

      if (editingPromo) {
        const updated = await updateMerchantPromo(editingPromo.id, {
          title: title.trim(),
          description: description.trim() || null,
          discount_type: discountType,
          discount_value: val,
          min_order_amount: minOrd,
          is_active: isActive,
        });
        setPromos((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p))
        );
      } else {
        const created = await createMerchantPromo({
          branch_id: activeBranch.id,
          title,
          description,
          discount_type: discountType,
          discount_value: val,
          min_order_amount: minOrd,
          is_active: isActive,
        });
        setPromos((prev) => [created, ...prev]);
      }

      setModalOpen(false);
      await loadPromos(true);
    } catch (err) {
      setErrorMsg(
        merchantError(err, "Gagal menyimpan promo.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePromo = async (promo: MerchantPromo) => {
    setTogglingId(promo.id);
    setErrorMsg(null);
    try {
      const updated = await updateMerchantPromo(promo.id, {
        is_active: !promo.is_active,
      });
      setPromos((prev) =>
        prev.map((p) => (p.id === promo.id ? updated : p))
      );
      await loadPromos(true);
    } catch (err) {
      setErrorMsg(
        merchantError(err, "Gagal mengubah status promo.")
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeletePromo = async (promoId: string) => {
    setErrorMsg(null);
    try {
      await deleteMerchantPromo(promoId);
      setPromos((prev) => prev.filter((p) => p.id !== promoId));
      await loadPromos(true);
    } catch (err) {
      setErrorMsg(
        merchantError(err, "Gagal menghapus promo.")
      );
    }
  };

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
      onRefresh={() => loadPromos(true)}
      refreshDisabled={modalOpen}
    >
      <header className="px-page-margin pt-gutter-xl pb-gutter-md border-b border-light-outline-variant bg-light-surface sticky top-0 z-10 flex items-center justify-between">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface">
            Kelola Promo
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            {activeMerchant.name} • {activeBranch.branch_name}
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1 rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-2 font-label text-label-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Buat Promo
        </button>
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
            <span>Memuat promo...</span>
          </div>
        ) : promos.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center justify-center gap-gutter-sm text-center">
            <Tag className="w-8 h-8 text-light-on-surface-variant/60" />
            <p className="font-label text-label-md text-light-on-surface">
              Belum ada promo aktif
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Buat promo diskon untuk menarik lebih banyak pembeli sekitar.
            </p>
          </div>
        ) : (
          promos.map((promo) => {
            const isToggling = togglingId === promo.id;
            const discountLabel =
              promo.discount_type === "percent"
                ? `Diskon ${promo.discount_value}%`
                : `Potongan ${formatIDR(Number(promo.discount_value))}`;
            return (
              <article
                key={promo.id}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-sm"
              >
                <div className="flex items-start justify-between gap-gutter-md">
                  <div className="flex items-start gap-gutter-sm min-w-0">
                    <span className="w-9 h-9 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center shrink-0">
                      <Tag className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="font-label text-label-lg text-light-on-surface">
                        {promo.title}
                      </h2>
                      <p className="font-label text-label-sm text-light-primary mt-0.5">
                        {discountLabel}
                        {Number(promo.min_order_amount) > 0
                          ? ` • Min. belanja ${formatIDR(Number(promo.min_order_amount))}`
                          : ""}
                      </p>
                      {promo.description ? (
                        <p className="font-body text-body-sm text-light-on-surface-variant mt-0.5">
                          {promo.description}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isToggling}
                    onClick={() => handleTogglePromo(promo)}
                    className={`rounded-full px-3 py-1 font-label text-label-sm shrink-0 cursor-pointer disabled:opacity-50 ${
                      promo.is_active
                        ? "bg-success/15 text-success"
                        : "bg-light-surface-container text-light-on-surface-variant"
                    }`}
                  >
                    {isToggling
                      ? "..."
                      : promo.is_active
                      ? "Aktif"
                      : "Nonaktif"}
                  </button>
                </div>

                <div className="flex items-center justify-end gap-gutter-sm pt-gutter-xs border-t border-light-outline-variant">
                  <button
                    type="button"
                    onClick={() => openEditModal(promo)}
                    className="inline-flex items-center gap-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant px-3 py-1 font-label text-label-sm text-light-on-surface cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePromo(promo.id)}
                    className="inline-flex items-center gap-1 rounded-full bg-light-error-container text-light-on-error-container px-3 py-1 font-label text-label-sm cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus
                  </button>
                </div>
              </article>
            );
          })
        )}
      </main>

      {/* Modal Create / Edit Promo */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 bg-ink/50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-light-surface p-gutter-lg flex flex-col gap-gutter-md shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                {editingPromo ? "Edit Promo" : "Buat Promo Baru"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup"
                className="w-8 h-8 rounded-full bg-light-surface-container-low flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-col gap-gutter-md">
              {errorMsg ? <p role="alert" className="text-sm text-light-error">{errorMsg}</p> : null}
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">
                  Judul Promo
                </span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Diskon 20% Makan Siang"
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 font-body text-body-md focus:border-ink focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-gutter-sm">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface">
                    Tipe Diskon
                  </span>
                  <select
                    value={discountType}
                    onChange={(e) =>
                      setDiscountType(e.target.value as PromoDiscountType)
                    }
                    className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 font-body text-body-md focus:border-ink focus:outline-none"
                  >
                    <option value="percent">Persen (%)</option>
                    <option value="fixed">Nominal (Rp)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface">
                    Nilai ({discountType === "percent" ? "%" : "Rp"})
                  </span>
                  <input
                    type="number"
                    required
                    min={0}
                    max={discountType === "percent" ? 100 : undefined}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 font-body text-body-md tabular-nums focus:border-ink focus:outline-none"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">
                  Minimal Belanja (Rp)
                </span>
                <input
                  type="number"
                  min={0}
                  value={minOrderAmount}
                  onChange={(e) => setMinOrderAmount(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 font-body text-body-md tabular-nums focus:border-ink focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">
                  Keterangan
                </span>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Syarat & ketentuan singkat..."
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 font-body text-body-md focus:border-ink focus:outline-none"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 cursor-pointer">
                <span className="font-label text-label-sm text-light-on-surface">
                  Aktifkan Promo
                </span>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 accent-ink"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold py-3 font-label text-label-md cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {submitting ? "Menyimpan..." : "Simpan Promo"}
              </button>
            </form>
          </div>
        </div>
      ) : null}

      <BottomNav role="merchant" />
    </MobileShell>
  );
}
