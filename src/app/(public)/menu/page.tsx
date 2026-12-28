"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Minus,
  Plus,
  ShoppingBag,
  Loader2,
  UtensilsCrossed,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { useCart } from "@/lib/store/cart-context";
import {
  getPublicMenuById,
  type PublicMenuWithBranch,
} from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";

function MenuDetailContent() {
  const searchParams = useSearchParams();
  const menuId = searchParams.get("id") ?? "";
  const router = useRouter();
  const { addItem, branch: cartBranch } = useCart();

  const [menu, setMenu] = useState<PublicMenuWithBranch | null>(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(1);
  const [selectedSpice, setSelectedSpice] = useState("Sedang");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!menuId) {
      setLoading(false);
      return;
    }
    let active = true;
    async function load() {
      try {
        const data = await getPublicMenuById(menuId);
        if (active) setMenu(data);
      } catch (err) {
        console.error("Gagal memuat detail menu:", err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [menuId]);

  if (loading) {
    return (
      <MobileShell className="items-center justify-center px-page-margin">
        <Loader2 className="w-8 h-8 animate-spin text-brand-gold" />
      </MobileShell>
    );
  }

  if (!menu || !menu.branch || !menu.branch.merchants) {
    return (
      <MobileShell className="items-center justify-center px-page-margin gap-gutter-md text-center">
        <p className="font-headline text-headline-md text-light-on-surface">
          Menu Tidak Ditemukan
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

  const branch = menu.branch;
  const merchant = menu.branch.merchants;
  const spiceExtra = selectedSpice === "Pedas Nampol" ? 2000 : 0;
  const unitPrice = Number(menu.price) + spiceExtra;
  const total = unitPrice * qty;

  const handleAddToCart = () => {
    if (cartBranch && cartBranch.branchId !== branch.id) {
      const ok = window.confirm(
        `Keranjang saat ini berisi pesanan dari ${cartBranch.merchantName}. Ganti ke ${merchant.name}? Item lama akan dihapus.`
      );
      if (!ok) return;
    }
    addItem(
      {
        branchId: branch.id,
        branchName: branch.branch_name,
        merchantName: merchant.name,
        merchantSlug: merchant.slug,
        addressText: branch.address_text,
        lat: branch.lat,
        lng: branch.lng,
      },
      {
        menuId: menu.id,
        name: menu.name,
        price: unitPrice,
        imageUrl: menu.image_url,
        quantity: qty,
        spiceLevel: selectedSpice,
        extraPrice: spiceExtra,
        note: note.trim() || undefined,
      }
    );
    router.push("/checkout");
  };

  return (
    <MobileShell className="pb-28">
      <div className="relative bg-light-surface-container">
        {menu.image_url ? (
          <img
            src={menu.image_url}
            alt={menu.name}
            className="w-full h-64 object-cover"
          />
        ) : (
          <div className="w-full h-64 flex items-center justify-center text-light-on-surface-variant">
            <UtensilsCrossed className="w-10 h-10" />
          </div>
        )}
        <Link
          href={`/warung?slug=${merchant.slug}`}
          aria-label="Kembali"
          className="absolute top-gutter-lg left-page-margin w-10 h-10 rounded-full bg-light-surface-container-lowest/95 text-light-on-surface flex items-center justify-center shadow-sm"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
      </div>

      <main className="px-page-margin py-gutter-xl flex flex-col gap-gutter-xl">
        <section className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-1 font-label text-label-sm text-light-on-surface-variant">
              {merchant.name} • {branch.branch_name}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-label text-label-sm ${
                menu.is_available && branch.is_open
                  ? "bg-success/15 text-success"
                  : "bg-light-error-container text-light-on-error-container"
              }`}
            >
              {!branch.is_open
                ? "Warung Tutup"
                : menu.is_available
                ? "Tersedia"
                : "Habis"}
            </span>
          </div>

          <h1 className="font-headline text-headline-lg text-light-on-surface">
            {menu.name}
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant">
            {menu.description || menu.category}
          </p>
          <div className="flex items-baseline gap-gutter-sm pt-1">
            <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
              {formatIDR(Number(menu.price))}
            </span>
          </div>
        </section>

        {/* Spice Level */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-light-on-surface">
              Pilih Level Pedas
            </h2>
            <span className="font-label text-label-sm text-light-primary">
              Wajib pilih 1
            </span>
          </div>
          <div className="flex flex-col gap-gutter-sm">
            {[
              { label: "Tidak Pedas", extra: 0 },
              { label: "Sedang", extra: 0 },
              { label: "Pedas Nampol", extra: 2000 },
            ].map((opt) => {
              const checked = selectedSpice === opt.label;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setSelectedSpice(opt.label)}
                  className={`rounded-xl p-gutter-md border flex items-center justify-between cursor-pointer ${
                    checked
                      ? "bg-light-secondary-container/40 border-ink"
                      : "bg-light-surface-container-low border-light-outline-variant"
                  }`}
                >
                  <span className="font-label text-label-md text-light-on-surface">
                    {opt.label}
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                    {opt.extra > 0 ? `+${formatIDR(opt.extra)}` : "Gratis"}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Notes */}
        <section className="flex flex-col gap-gutter-sm">
          <label
            htmlFor="menu-note"
            className="font-headline text-title-md text-light-on-surface"
          >
            Catatan Khusus (Opsional)
          </label>
          <textarea
            id="menu-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Contoh: sambal dipisah, tanpa daun bawang..."
            className="w-full rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:border-ink focus:outline-none"
          />
        </section>
      </main>

      {/* Bottom Action Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-20 max-w-md mx-auto bg-light-surface-container-lowest border-t border-light-outline-variant px-page-margin py-gutter-md flex items-center justify-between gap-gutter-md">
        <div className="inline-flex items-center gap-gutter-sm rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-sm py-1">
          <button
            type="button"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            aria-label="Kurangi jumlah"
            className="w-8 h-8 rounded-full bg-light-surface-container-lowest flex items-center justify-center cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="font-label text-label-lg w-6 text-center tabular-nums">
            {qty}
          </span>
          <button
            type="button"
            onClick={() => setQty((q) => q + 1)}
            aria-label="Tambah jumlah"
            className="w-8 h-8 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          disabled={!menu.is_available || !branch.is_open}
          onClick={handleAddToCart}
          className="flex-1 inline-flex items-center justify-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold px-gutter-lg py-gutter-md font-label text-label-lg cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
        >
          <ShoppingBag className="w-4 h-4" />
          <span className="tabular-nums">Tambah • {formatIDR(total)}</span>
        </button>
      </div>
    </MobileShell>
  );
}

export default function MenuDetailPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-center text-sm">Memuat menu...</div>}
    >
      <MenuDetailContent />
    </Suspense>
  );
}
