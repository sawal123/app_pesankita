"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  MapPin,
  ChevronDown,
  ShoppingCart,
  Bell,
  Search,
  SlidersHorizontal,
  Shuffle,
  Plus,
  Clock,
  Heart,
  ShoppingBag,
  ChevronRight,
  Store,
  UtensilsCrossed,
  Loader2,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { HeroSlider } from "@/components/customer/HeroSlider";
import { useLiveRefresh } from "@/lib/store/use-live-refresh";
import { useAuth } from "@/lib/store/auth-context";
import { useCart } from "@/lib/store/cart-context";
import {
  getActiveHeroSlides,
  getPublicMerchants,
  getSavedAddresses,
  type PublicMerchant,
} from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";
import { validCoordinates } from "@/lib/utils/location";
import { haversineKm } from "@/lib/utils/distance";
import type {
  HeroSlide,
  Menu,
  MerchantBranch,
  SavedAddress,
} from "@/types/database";

const FALLBACK_BANNER =
  "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=80";

interface FlatMenuItem {
  menu: Menu;
  branch: MerchantBranch;
  merchant: PublicMerchant;
}

export default function FoodPage() {
  const {user}=useAuth();
  return <HomePage key={user?.id??"guest"}/>;
}
function HomePage() {
  const { user } = useAuth();
  const { totalCount, subtotal, branch: cartBranch, addItem } = useCart();

  const [merchants, setMerchants] = useState<PublicMerchant[]>([]);
  const [heroSlides, setHeroSlides] = useState<HeroSlide[]>([]);
  const [defaultAddress, setDefaultAddress] = useState<SavedAddress | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState("Semua");
  const [searchQuery, setSearchQuery] = useState("");
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  const [shuffleOffset, setShuffleOffset] = useState(0);

  const loadVersion=useRef(0);
  const loadCatalog = useCallback(async () => {
    const version=++loadVersion.current;
    try {
      const [mData, addrData, heroData] = await Promise.all([
        getPublicMerchants(),
        user ? getSavedAddresses(user.id) : Promise.resolve([]),
        getActiveHeroSlides().catch(() => [] as HeroSlide[]),
      ]);
      if(version!==loadVersion.current)return;
      setMerchants(mData);
      setHeroSlides(heroData);
      setDefaultAddress(
        addrData.filter(address=>validCoordinates(address.lat,address.lng)).find((a) => a.is_default) ?? addrData.find(address=>validCoordinates(address.lat,address.lng)) ?? null
      );
    } catch (err) {
      console.error("Gagal memuat katalog beranda:", err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useLiveRefresh(()=>loadCatalog(),{key:`catalog-${user?.id??"guest"}`,intervalMs:30000});

  const flatMenus = useMemo<FlatMenuItem[]>(() => {
    const list: FlatMenuItem[] = [];
    for (const merchant of merchants) {
      for (const br of merchant.merchant_branches ?? []) {
        if (!br.is_active) continue;
        for (const menu of br.menus ?? []) {
          if (menu.is_available) {
            list.push({ menu, branch: br, merchant });
          }
        }
      }
    }
    return list;
  }, [merchants]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(flatMenus.map((i) => i.menu.category)));
    return ["Semua", ...unique];
  }, [flatMenus]);

  const orderedMenus = useMemo(() => {
    const filtered = flatMenus.filter((item) => {
      const matchCat =
        selectedCategory === "Semua" || item.menu.category === selectedCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchQuery =
        !q ||
        item.menu.name.toLowerCase().includes(q) ||
        item.merchant.name.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
    if (shuffleOffset === 0 || filtered.length === 0) return filtered;
    const shift = shuffleOffset % filtered.length;
    return [...filtered.slice(shift), ...filtered.slice(0, shift)];
  }, [flatMenus, selectedCategory, searchQuery, shuffleOffset]);

  const filteredMerchants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return merchants.filter((w) => {
      const activeBranches = (w.merchant_branches ?? []).filter(
        (b) => b.is_active
      );
      if (activeBranches.length === 0) return false;

      const matchesCat =
        selectedCategory === "Semua" ||
        activeBranches.some((b) =>
          (b.menus ?? []).some(
            (m) => m.is_available && m.category === selectedCategory
          )
        );
      const matchesQuery =
        !q ||
        w.name.toLowerCase().includes(q) ||
        activeBranches.some(
          (b) =>
            b.branch_name.toLowerCase().includes(q) ||
            (b.menus ?? []).some((m) => m.name.toLowerCase().includes(q))
        );
      return matchesCat && matchesQuery;
    });
  }, [merchants, selectedCategory, searchQuery]);

  const handleQuickAdd = (item: FlatMenuItem) => {
    if (cartBranch && cartBranch.branchId !== item.branch.id) {
      const ok = window.confirm(
        `Keranjang saat ini berisi pesanan dari ${cartBranch.merchantName}. Ganti ke ${item.merchant.name}? Item lama akan dihapus.`
      );
      if (!ok) return;
    }
    addItem(
      {
        branchId: item.branch.id,
        branchName: item.branch.branch_name,
        merchantName: item.merchant.name,
        merchantSlug: item.merchant.slug,
        addressText: item.branch.address_text,
        lat: item.branch.lat,
        lng: item.branch.lng,
      },
      {
        menuId: item.menu.id,
        name: item.menu.name,
        price: Number(item.menu.price),
        imageUrl: item.menu.image_url,
        quantity: 1,
      }
    );
  };

  return (
    <MobileShell className="pb-section" onRefresh={loadCatalog}>
      {/* Top App Header */}
      <header className="px-page-margin pt-gutter-lg pb-gutter-md flex items-center justify-between gap-gutter-md">
        <Link
          href="/profile/addresses"
          className="flex items-center gap-gutter-sm text-left min-w-0"
        >
          <span className="w-10 h-10 shrink-0 rounded-full bg-light-surface-container-low border border-light-outline-variant inline-flex items-center justify-center">
            <MapPin className="w-4 h-4 text-light-on-surface" />
          </span>
          <span className="flex flex-col min-w-0">
            <span className="font-label text-label-sm text-light-on-surface-variant">
              Lokasi Pengantaran
            </span>
            <span className="flex items-center gap-gutter-xs">
              <span className="font-label text-label-lg text-light-on-surface truncate">
                {defaultAddress
                  ? `${defaultAddress.label} • ${defaultAddress.address_text}`
                  : "Pilih Alamat Pengantaran"}
              </span>
              <ChevronDown className="w-4 h-4 text-light-on-surface-variant shrink-0" />
            </span>
          </span>
        </Link>

        <div className="flex items-center gap-gutter-sm shrink-0">
          <Link
            href="/checkout"
            aria-label="Keranjang belanja"
            className="relative inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface"
          >
            <ShoppingCart className="w-4 h-4" />
            {totalCount > 0 ? (
              <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-brand-gold text-on-brand-gold font-label text-label-sm flex items-center justify-center tabular-nums">
                {totalCount}
              </span>
            ) : null}
          </Link>
          <Link
            href="/orders"
            aria-label="Pesanan saya"
            className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface"
          >
            <Bell className="w-4 h-4" />
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="px-page-margin flex flex-col gap-gutter-xl pb-40">
        {/* Search Bar + Filter */}
        <div className="flex items-center gap-gutter-sm">
          <label className="flex-1 flex items-center gap-gutter-sm rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-lg py-gutter-sm focus-within:border-ink">
            <Search className="w-4 h-4 text-light-on-surface-variant shrink-0" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari makanan, warung, atau cabang..."
              className="w-full bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory("Semua");
              setSearchQuery("");
            }}
            className="inline-flex items-center gap-gutter-xs rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-gutter-sm font-label text-label-md shrink-0 cursor-pointer"
          >
            <span>Reset</span>
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Hero Slider (dikelola admin) */}
        <HeroSlider slides={heroSlides} />

        {/* Categories */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Kategori
            </h2>
            <button
              type="button"
              onClick={() => setSelectedCategory("Semua")}
              className="font-label text-label-md text-light-on-surface-variant cursor-pointer"
            >
              Lihat Semua
            </button>
          </div>
          <div className="flex items-center gap-gutter-sm overflow-x-auto pb-gutter-xs no-scrollbar">
            {categories.map((category) => {
              const active = selectedCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedCategory(category)}
                  className={`shrink-0 inline-flex items-center justify-center rounded-full px-gutter-lg py-gutter-sm font-label text-label-md transition-colors cursor-pointer ${
                    active
                      ? "bg-ink text-on-ink"
                      : "bg-light-surface-container-low text-light-on-surface border border-light-outline-variant"
                  }`}
                >
                  {category}
                </button>
              );
            })}
          </div>
        </section>

        {loading ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
            <Loader2 className="w-5 h-5 animate-spin text-brand-gold" />
            <span>Memuat warung &amp; menu...</span>
          </div>
        ) : (
          <>
            {/* Random Menu Slider */}
            <section className="flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-headline-md text-light-on-surface">
                  Menu Hari Ini
                </h2>
                <button
                  type="button"
                  onClick={() => setShuffleOffset((s) => s + 1)}
                  className="inline-flex items-center gap-gutter-xs font-label text-label-md text-light-primary cursor-pointer"
                >
                  <Shuffle className="w-4 h-4" />
                  Acak Lagi
                </button>
              </div>

              {orderedMenus.length === 0 ? (
                <div className="rounded-xl bg-light-surface-container-low p-gutter-lg text-center font-body text-body-sm text-light-on-surface-variant">
                  Belum ada menu yang sesuai filter.
                </div>
              ) : (
                <div className="flex items-stretch gap-gutter-md overflow-x-auto pb-gutter-xs snap-x snap-mandatory no-scrollbar">
                  {orderedMenus.map((item) => (
                    <article
                      key={item.menu.id}
                      className="shrink-0 w-44 snap-start rounded-xl bg-light-surface-container-low p-gutter-sm flex flex-col justify-between gap-gutter-sm"
                    >
                      <Link
                        href={`/menu?id=${item.menu.id}`}
                        className="flex flex-col gap-gutter-sm"
                      >
                        <div className="relative rounded-md overflow-hidden bg-light-surface-container">
                          {item.menu.image_url ? (
                            <img
                              src={item.menu.image_url}
                              alt={item.menu.name}
                              className="w-full h-28 object-cover"
                            />
                          ) : (
                            <div className="w-full h-28 flex items-center justify-center text-light-on-surface-variant">
                              <UtensilsCrossed className="w-6 h-6" />
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col gap-gutter-xs">
                          <h3 className="font-label text-label-lg text-light-on-surface truncate">
                            {item.menu.name}
                          </h3>
                          <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                            {item.merchant.name} • {item.branch.branch_name}
                          </p>
                        </div>
                      </Link>
                      <div className="flex items-center justify-between pt-gutter-xs">
                        <span className="font-label text-label-md text-light-on-surface tabular-nums">
                          {formatIDR(Number(item.menu.price))}
                        </span>
                        <button
                          type="button"
                          disabled={!item.branch.is_open}
                          onClick={() => handleQuickAdd(item)}
                          aria-label={`Tambah ${item.menu.name}`}
                          className="w-8 h-8 rounded-full bg-brand-gold text-on-brand-gold inline-flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-transform disabled:opacity-40"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* All Warungs & Multi-Branch Restaurants */}
            <section className="flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-headline-md text-light-on-surface">
                  Warung &amp; Restoran
                </h2>
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  {filteredMerchants.length} Mitra Aktif
                </span>
              </div>

              {filteredMerchants.length === 0 ? (
                <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center flex flex-col items-center gap-2">
                  <Store className="w-8 h-8 text-light-on-surface-variant/60" />
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Belum ada warung yang sesuai pencarian Anda.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-gutter-lg">
                  {filteredMerchants.map((warung) => {
                    const activeBranches = (
                      warung.merchant_branches ?? []
                    ).filter((b) => b.is_active);
                    const nearest =
                      activeBranches.find((b) => b.is_open) ??
                      activeBranches[0];
                    const allMenus = activeBranches.flatMap(
                      (b) => b.menus ?? []
                    );
                    const coverImage =
                      warung.logo_url ||
                      allMenus.find((m) => m.image_url)?.image_url ||
                      FALLBACK_BANNER;
                    const prices = allMenus
                      .filter((m) => m.is_available)
                      .map((m) => Number(m.price));
                    const minPrice =
                      prices.length > 0 ? Math.min(...prices) : 0;
                    const distKm =
                      defaultAddress && nearest
                        ? haversineKm(
                            defaultAddress.lat,
                            defaultAddress.lng,
                            nearest.lat,
                            nearest.lng
                          )
                        : null;
                    const isFav = !!favorites[warung.id];

                    return (
                      <article
                        key={warung.id}
                        className="rounded-xl bg-light-surface-container-low p-gutter-md flex flex-col gap-gutter-md"
                      >
                        <div className="relative rounded-md overflow-hidden">
                          <Link href={`/warung?slug=${warung.slug}`}>
                            <img
                              src={coverImage}
                              alt={warung.name}
                              className="w-full h-44 object-cover"
                            />
                          </Link>
                          <span className="absolute top-gutter-sm left-gutter-sm inline-flex items-center gap-gutter-xs rounded-full bg-light-surface-container-lowest text-light-on-surface px-gutter-md py-gutter-xs font-label text-label-sm tabular-nums">
                            <Clock className="w-3.5 h-3.5" />
                            {nearest?.is_open
                              ? `${nearest.open_time} - ${nearest.close_time}`
                              : "Tutup"}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setFavorites((prev) => ({
                                ...prev,
                                [warung.id]: !prev[warung.id],
                              }))
                            }
                            aria-label="Simpan ke favorit"
                            className="absolute top-gutter-sm right-gutter-sm w-9 h-9 rounded-full bg-light-surface-container-lowest text-light-on-surface inline-flex items-center justify-center cursor-pointer"
                          >
                            <Heart
                              className={`w-4 h-4 ${
                                isFav ? "fill-discount text-discount" : ""
                              }`}
                            />
                          </button>
                        </div>
                        <Link
                          href={`/warung?slug=${warung.slug}`}
                          className="flex flex-col gap-gutter-xs"
                        >
                          <div className="flex items-center justify-between gap-gutter-sm">
                            <h3 className="font-headline text-title-md text-light-on-surface">
                              {warung.name}
                            </h3>
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-label text-label-sm ${
                                nearest?.is_open
                                  ? "bg-success/15 text-success"
                                  : "bg-light-error-container text-light-on-error-container"
                              }`}
                            >
                              {nearest?.is_open ? "Buka" : "Tutup"}
                            </span>
                          </div>
                          <p className="font-body text-body-sm text-light-on-surface-variant">
                            {activeBranches.length} Cabang •{" "}
                            {nearest?.branch_name}
                            {distKm !== null ? ` (${distKm} km)` : ""}
                          </p>
                          <div className="flex items-center justify-between pt-gutter-xs">
                            <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                              {warung.description || "Kuliner lokal terpercaya"}
                            </span>
                            {minPrice > 0 ? (
                              <span className="font-label text-label-lg text-light-on-surface tabular-nums shrink-0">
                                Mulai {formatIDR(minPrice)}
                              </span>
                            ) : null}
                          </div>
                        </Link>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Floating Cart Summary Badge */}
      {totalCount > 0 ? (
        <div className="fixed bottom-20 left-0 right-0 z-20 max-w-md mx-auto px-page-margin pointer-events-none">
          <Link
            href="/checkout"
            aria-label={`Lihat keranjang berisi ${totalCount} pesanan`}
            className="pointer-events-auto flex items-center justify-between gap-gutter-md rounded-full bg-ink text-on-ink px-gutter-md py-gutter-sm shadow-lg border border-light-outline-variant/20"
          >
            <div className="flex items-center gap-gutter-sm min-w-0">
              <span className="relative inline-flex items-center justify-center w-10 h-10 rounded-full bg-brand-gold text-on-brand-gold shrink-0">
                <ShoppingBag className="w-4 h-4" />
                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-light-surface-container-lowest text-light-on-surface border border-ink font-label text-label-sm flex items-center justify-center tabular-nums">
                  {totalCount}
                </span>
              </span>
              <div className="flex flex-col min-w-0">
                <span className="font-label text-label-md text-on-ink truncate">
                  {totalCount} Item di Keranjang
                </span>
                <span className="font-body text-body-sm text-on-ink/80 truncate">
                  {cartBranch?.merchantName} • {cartBranch?.branchName}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-gutter-xs shrink-0">
              <span className="font-label text-label-lg text-brand-gold tabular-nums">
                {formatIDR(subtotal)}
              </span>
              <ChevronRight className="w-4 h-4 text-brand-gold" />
            </div>
          </Link>
        </div>
      ) : null}

      <BottomNav role="customer" />
    </MobileShell>
  );
}
