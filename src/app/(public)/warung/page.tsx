"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  MapPin,
  Clock,
  Plus,
  ShoppingBag,
  ChevronRight,
  CheckCircle2,
  Loader2,
  UtensilsCrossed,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { useCart } from "@/lib/store/cart-context";
import {
  getPublicMerchantBySlug,
  getPublicPlatformSettings,
  type PublicMerchant,
} from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";
import type { Menu } from "@/types/database";

const FALLBACK_BANNER =
  "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=80";

function WarungDetailContent() {
  const searchParams = useSearchParams();
  const slug = searchParams.get("slug") ?? "";
  const { totalCount, subtotal, branch: cartBranch, addItem } = useCart();

  const [warung, setWarung] = useState<PublicMerchant | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [baseDeliveryFee, setBaseDeliveryFee] = useState(5000);
  const [loading, setLoading] = useState(true);

  const loadWarung = useCallback(async () => {
    if (!slug) {
      setLoading(false);
      return;
    }
    try {
      const [m, settings] = await Promise.all([
        getPublicMerchantBySlug(slug),
        getPublicPlatformSettings(),
      ]);
      setWarung(m);
      setBaseDeliveryFee(Number(settings.base_delivery_fee ?? 5000));
      const activeBranches = (m?.merchant_branches ?? []).filter(
        (b) => b.is_active
      );
      if (activeBranches.length > 0) {
        setSelectedBranchId((prev) =>
          prev && activeBranches.some((b) => b.id === prev)
            ? prev
            : activeBranches.find((b) => b.is_open)?.id ?? activeBranches[0].id
        );
      }
    } catch (err) {
      console.error("Gagal memuat detail warung:", err);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadWarung();
  }, [loadWarung]);

  if (loading) {
    return (
      <MobileShell className="items-center justify-center px-page-margin">
        <Loader2 className="w-8 h-8 animate-spin text-brand-gold" />
      </MobileShell>
    );
  }

  if (!warung) {
    return (
      <MobileShell className="items-center justify-center px-page-margin gap-gutter-md text-center">
        <p className="font-headline text-headline-md text-light-on-surface">
          Warung Tidak Ditemukan
        </p>
        <Link
          href="/food"
          className="rounded-full bg-ink text-on-ink px-gutter-lg py-2 font-label text-label-md"
        >
          Kembali ke Beranda
        </Link>
      </MobileShell>
    );
  }

  const activeBranches = (warung.merchant_branches ?? []).filter(
    (b) => b.is_active
  );
  const selectedBranch =
    activeBranches.find((b) => b.id === selectedBranchId) ?? activeBranches[0];
  const displayMenus = (selectedBranch?.menus ?? []).filter(
    (m) => m.is_available
  );
  const coverImage =
    warung.logo_url ||
    displayMenus.find((m) => m.image_url)?.image_url ||
    FALLBACK_BANNER;

  const handleAdd = (menu: Menu) => {
    if (!selectedBranch) return;
    if (cartBranch && cartBranch.branchId !== selectedBranch.id) {
      const ok = window.confirm(
        `Keranjang saat ini berisi pesanan dari ${cartBranch.merchantName}. Ganti ke ${warung.name}? Item lama akan dihapus.`
      );
      if (!ok) return;
    }
    addItem(
      {
        branchId: selectedBranch.id,
        branchName: selectedBranch.branch_name,
        merchantName: warung.name,
        merchantSlug: warung.slug,
        addressText: selectedBranch.address_text,
        lat: selectedBranch.lat,
        lng: selectedBranch.lng,
      },
      {
        menuId: menu.id,
        name: menu.name,
        price: Number(menu.price),
        imageUrl: menu.image_url,
        quantity: 1,
      }
    );
  };

  return (
    <MobileShell className="pb-28" onRefresh={loadWarung}>
      {/* Hero Banner */}
      <div className="relative">
        <img
          src={coverImage}
          alt={warung.name}
          className="w-full h-52 object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/70 via-transparent to-ink/30" />
        <Link
          href="/food"
          aria-label="Kembali"
          className="absolute top-gutter-lg left-page-margin w-10 h-10 rounded-full bg-light-surface-container-lowest/95 text-light-on-surface flex items-center justify-center shadow-sm"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
      </div>

      <main className="px-page-margin -mt-6 relative z-10 flex flex-col gap-gutter-xl">
        {/* Warung Summary Card */}
        <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-sm shadow-xs">
          <div className="flex items-start justify-between gap-gutter-sm">
            <div>
              <h1 className="font-headline text-headline-lg text-light-on-surface">
                {warung.name}
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {warung.description || `${activeBranches.length} Cabang Aktif`}
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 font-label text-label-sm shrink-0 ${
                selectedBranch?.is_open
                  ? "bg-success/15 text-success"
                  : "bg-light-error-container text-light-on-error-container"
              }`}
            >
              {selectedBranch?.is_open ? "Buka" : "Tutup"}
            </span>
          </div>

          {selectedBranch ? (
            <div className="flex flex-wrap items-center gap-gutter-md pt-gutter-xs border-t border-light-outline-variant text-body-sm text-light-on-surface-variant">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-4 h-4 text-light-primary" />
                {selectedBranch.open_time} - {selectedBranch.close_time}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-4 h-4 text-light-primary" />
                {selectedBranch.address_text}
              </span>
            </div>
          ) : null}
        </section>

        {/* Branch Selector */}
        {activeBranches.length > 0 ? (
          <section className="flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Pilih Cabang
            </h2>
            <div className="flex flex-col gap-gutter-sm">
              {activeBranches.map((branch) => {
                const active = branch.id === selectedBranch?.id;
                return (
                  <button
                    key={branch.id}
                    type="button"
                    onClick={() => setSelectedBranchId(branch.id)}
                    className={`rounded-xl p-gutter-md border text-left flex items-center justify-between gap-gutter-md transition-colors cursor-pointer ${
                      active
                        ? "bg-light-secondary-container/40 border-ink"
                        : "bg-light-surface-container-low border-light-outline-variant"
                    }`}
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="flex items-center gap-gutter-sm">
                        <span className="font-label text-label-lg text-light-on-surface">
                          Cabang {branch.branch_name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-label text-label-sm ${
                            branch.is_open
                              ? "bg-success/10 text-success"
                              : "bg-light-error-container text-light-on-error-container"
                          }`}
                        >
                          {branch.is_open ? "Buka" : "Tutup"}
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                        {branch.address_text}
                      </p>
                      <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                        Ongkir mulai {formatIDR(baseDeliveryFee)}
                      </span>
                    </div>
                    {active ? (
                      <CheckCircle2 className="w-5 h-5 text-ink shrink-0" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Menu List */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Daftar Menu
            </h2>
            <span className="font-label text-label-sm text-light-on-surface-variant">
              {displayMenus.length} Menu Tersedia
            </span>
          </div>

          {displayMenus.length === 0 ? (
            <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center font-body text-body-sm text-light-on-surface-variant">
              Belum ada menu tersedia di cabang ini.
            </div>
          ) : (
            <div className="flex flex-col gap-gutter-md">
              {displayMenus.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl bg-light-surface-container-low p-gutter-md flex items-center gap-gutter-md"
                >
                  <Link href={`/menu?id=${item.id}`} className="shrink-0">
                    {item.image_url ? (
                      <img
                        src={item.image_url}
                        alt={item.name}
                        className="w-20 h-20 rounded-md object-cover"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-md bg-light-surface-container flex items-center justify-center text-light-on-surface-variant">
                        <UtensilsCrossed className="w-6 h-6" />
                      </div>
                    )}
                  </Link>
                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <Link href={`/menu?id=${item.id}`}>
                      <h3 className="font-label text-label-lg text-light-on-surface truncate">
                        {item.name}
                      </h3>
                      <p className="font-body text-body-sm text-light-on-surface-variant line-clamp-2">
                        {item.description || item.category}
                      </p>
                    </Link>
                    <div className="flex items-center justify-between pt-1">
                      <span className="font-label text-label-md text-light-on-surface tabular-nums">
                        {formatIDR(Number(item.price))}
                      </span>
                      <button
                        type="button"
                        disabled={!selectedBranch?.is_open}
                        onClick={() => handleAdd(item)}
                        className="inline-flex items-center gap-1 rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-1.5 font-label text-label-sm cursor-pointer active:scale-95 transition-transform disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tambah
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Floating Cart Bar */}
      {totalCount > 0 ? (
        <div className="fixed bottom-4 left-0 right-0 z-20 max-w-md mx-auto px-page-margin">
          <Link
            href="/checkout"
            className="flex items-center justify-between gap-gutter-md rounded-full bg-ink text-on-ink px-gutter-md py-gutter-sm shadow-lg"
          >
            <div className="flex items-center gap-gutter-sm min-w-0">
              <span className="w-10 h-10 rounded-full bg-brand-gold text-on-brand-gold inline-flex items-center justify-center shrink-0">
                <ShoppingBag className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="font-label text-label-md text-on-ink">
                  {totalCount} Item • Lanjut Checkout
                </p>
                <p className="font-body text-body-sm text-on-ink/80 truncate">
                  {cartBranch?.merchantName} • {cartBranch?.branchName}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 font-label text-label-lg text-brand-gold tabular-nums shrink-0">
              {formatIDR(subtotal)}
              <ChevronRight className="w-4 h-4" />
            </span>
          </Link>
        </div>
      ) : null}
    </MobileShell>
  );
}

export default function WarungDetailPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-center text-sm">Memuat warung...</div>}
    >
      <WarungDetailContent />
    </Suspense>
  );
}
