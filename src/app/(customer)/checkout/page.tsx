"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  MapPin,
  Minus,
  Plus,
  Tag,
  Banknote,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Loader2,
  AlertTriangle,
  User,
  Phone,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { MapPicker } from "@/components/maps/MapPicker";
import { useAuth } from "@/lib/store/auth-context";
import { useCart } from "@/lib/store/cart-context";
import {
  createCustomerOrder,
  getActivePromos,
  getAvailableDriverCount,
  getPublicPlatformSettings,
  getSavedAddresses,
  type PublicPromoWithBranch,
} from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";
import { validCoordinates } from "@/lib/utils/location";
import { haversineKm } from "@/lib/utils/distance";
import type { PaymentMethod, PlatformSettings, SavedAddress } from "@/types/database";

function subscribePaymentPreference(listener:()=>void) {
  window.addEventListener("storage",listener);return()=>window.removeEventListener("storage",listener);
}
function paymentPreference():PaymentMethod {
  try {return window.localStorage.getItem("kitapesan_payment_method")==="qris"?"qris":"cod";}catch{return "cod";}
}

export default function CheckoutPage() {
  const router = useRouter();
  const { user, profile } = useAuth();
  const {
    branch,
    items,
    subtotal,
    selectedPromoId,
    setSelectedPromoId,
    updateQty,
    clearCart,
  } = useCart();

  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [addressEditVersion,setAddressEditVersion]=useState(0);
  const [manualAddress, setManualAddress] = useState("");
  const [pinTouched, setPinTouched] = useState(false);
  const [manualCoords, setManualCoords] = useState<{ lat: number; lng: number }>({
    lat: -6.2607,
    lng: 106.8131,
  });
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [promos, setPromos] = useState<PublicPromoWithBranch[]>([]);
  const [availableDrivers, setAvailableDrivers] = useState<number>(-1);
  const storedPayment=useSyncExternalStore(subscribePaymentPreference,paymentPreference,()=>"cod" as PaymentMethod);
  const [paymentOverride,setPaymentMethod]=useState<PaymentMethod|null>(null);
  const paymentMethod=paymentOverride??storedPayment;
  const [useAccountRecipient, setUseAccountRecipient] = useState(true);
  const [customRecipientName, setRecipientName] = useState("");
  const [customRecipientPhone, setRecipientPhone] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");

  const recipientName=useAccountRecipient?(profile?.full_name??""):customRecipientName;
  const recipientPhone=useAccountRecipient?(profile?.phone??""):customRecipientPhone;
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectPaymentMethod = (method: PaymentMethod) => {
    setPaymentMethod(method);
    try {
      window.localStorage.setItem("kitapesan_payment_method", method);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [sData, addrData, promoData, driverCount] = await Promise.all([
          getPublicPlatformSettings(),
          user ? getSavedAddresses(user.id) : Promise.resolve([]),
          branch ? getActivePromos(branch.branchId) : Promise.resolve([]),
          getAvailableDriverCount(),
        ]);
        if (!active) return;
        setSettings(sData);
        const validAddresses=addrData.filter(address=>validCoordinates(address.lat,address.lng));
        setAddresses(validAddresses);
        setPromos(promoData);
        setAvailableDrivers(driverCount);
        const def = validAddresses.find((a) => a.is_default) ?? validAddresses[0];
        if (def) setSelectedAddressId(def.id);
      } catch (err) {
        console.error("Gagal memuat data checkout:", err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user, branch]);

  const selectedAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) ?? null,
    [addresses, selectedAddressId]
  );

  const dropoffLat = selectedAddress?.lat ?? manualCoords.lat;
  const dropoffLng = selectedAddress?.lng ?? manualCoords.lng;

  const distanceKm = useMemo(() => {
    if (!branch) return 1;
    const d = haversineKm(branch.lat, branch.lng, dropoffLat, dropoffLng);
    const rounded=Math.round(d*10)/10;
    return rounded < 0.2 ? 0.5 : rounded;
  }, [branch, dropoffLat, dropoffLng]);

  const maxRadiusKm = Number(settings?.max_driver_radius_km ?? 0);
  const isOutOfRadius = maxRadiusKm > 0 && distanceKm > maxRadiusKm;
  const requireOnlineDriver = settings?.require_online_driver ?? true;
  const noDriverAvailable = !loading && availableDrivers === 0;
  const blockedByNoDriver = noDriverAvailable && requireOnlineDriver;

  const deliveryFee = useMemo(() => {
    const baseDist = Number(settings?.base_distance_km ?? 2);
    const baseFee = Number(settings?.base_delivery_fee ?? 5000);
    const perKm = Number(settings?.per_km_fee ?? 2500);
    const extraKm = Math.max(0, Math.ceil(distanceKm - baseDist));
    return baseFee + extraKm * perKm;
  }, [settings, distanceKm]);

  const appFeePercent = Number(settings?.app_fee_percent ?? 10);
  const serviceFee = Math.round((deliveryFee * appFeePercent) / 100);

  const activePromo = useMemo(
    () => promos.find((p) => p.id === selectedPromoId) ?? null,
    [promos, selectedPromoId]
  );

  // Promo terpilih tidak lagi memenuhi syarat (mis. qty berkurang) → reset.
  useEffect(() => {
    if (
      selectedPromoId &&
      activePromo &&
      subtotal < Number(activePromo.min_order_amount)
    ) {
      setSelectedPromoId(null);
    }
  }, [selectedPromoId, activePromo, subtotal, setSelectedPromoId]);

  const discount = useMemo(() => {
    if (!activePromo || subtotal < Number(activePromo.min_order_amount)) {
      return 0;
    }
    const raw =
      activePromo.discount_type === "percent"
        ? Math.round((subtotal * Number(activePromo.discount_value)) / 100)
        : Number(activePromo.discount_value);
    return Math.min(raw, subtotal);
  }, [activePromo, subtotal]);

  const grandTotal = Math.max(0, subtotal + deliveryFee + serviceFee - discount);

  const handleCheckout = async () => {
    if (submittingRef.current) return;
    if (!user) {
      router.push("/login?next=/checkout");
      return;
    }
    if (!branch || items.length === 0) return;

    const usingManualAddress = addresses.length === 0;
    const dropoffText = selectedAddress?.address_text || manualAddress.trim();

    if (!dropoffText) {
      setErrorMsg("Pilih atau masukkan alamat pengantaran terlebih dahulu.");
      return;
    }

    if (usingManualAddress && !pinTouched) {
      setErrorMsg(
        "Geser pin pada peta untuk memastikan titik lokasi pengantaran yang benar."
      );
      return;
    }

    if (blockedByNoDriver) {
      setErrorMsg(
        "Maaf, saat ini belum ada kurir yang aktif melayani pengantaran. Silakan coba beberapa saat lagi."
      );
      return;
    }

    if (isOutOfRadius) {
      setErrorMsg(
        `Jarak pengantaran (${distanceKm} km) melebihi batas area layanan maksimal (${maxRadiusKm} km). Pilih alamat yang lebih dekat atau hubungi admin.`
      );
      return;
    }

    const cleanRecipientName = recipientName.trim();
    const cleanRecipientPhone = recipientPhone.trim();
    if (!cleanRecipientName) {
      setErrorMsg("Nama penerima wajib diisi.");
      return;
    }
    if (cleanRecipientPhone.replace(/\D/g, "").length < 8) {
      setErrorMsg(
        "Nomor HP / WhatsApp penerima yang dapat dihubungi wajib diisi (minimal 8 digit)."
      );
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const order = await createCustomerOrder({
        branch_id: branch.branchId,
        dropoff_address: dropoffText,
        dropoff_lat: dropoffLat,
        dropoff_lng: dropoffLng,
        recipient_name: cleanRecipientName,
        recipient_phone: cleanRecipientPhone,
        customer_note: [selectedAddress?.landmark, deliveryNote.trim()]
          .filter(Boolean)
          .join(" • "),
        payment_method: paymentMethod,
        promo_id: discount > 0 ? activePromo?.id ?? null : null,
        items: items.map((i) => ({
          menu_id: i.menuId,
          quantity: i.quantity,
          item_note: i.note,
          selected_options: {
            spice_level: i.spiceLevel ?? null,
            extra_price: i.extraPrice ?? 0,
          },
        })),
      });

      clearCart();
      router.push(`/orders/detail?id=${order.id}&baru=1`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "object" &&
              err !== null &&
              "message" in err &&
              typeof (err as { message?: unknown }).message === "string"
            ? (err as { message: string }).message
            : "Gagal membuat pesanan.";
      setErrorMsg(msg);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (items.length === 0 || !branch) {
    return (
      <MobileShell className="items-center justify-center px-page-margin">
        <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center gap-gutter-md text-center w-full">
          <span className="w-12 h-12 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center">
            <ShoppingBag className="w-6 h-6" />
          </span>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            Keranjang Masih Kosong
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Yuk pilih makanan favorit Anda dari warung terdekat!
          </p>
          <Link
            href="/food"
            className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-2.5 font-label text-label-md"
          >
            Jelajahi Warung
          </Link>
        </div>
      </MobileShell>
    );
  }

  return (
    <MobileShell className="pb-28">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center gap-gutter-md bg-light-surface sticky top-0 z-10">
        <Link
          href={`/warung?slug=${branch.merchantSlug}`}
          aria-label="Kembali"
          className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            Keranjang &amp; Checkout
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            {branch.merchantName} • {branch.branchName}
          </p>
        </div>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        {blockedByNoDriver ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-md font-body text-body-sm flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Belum ada kurir aktif saat ini.</strong> Pemesanan
              ditutup sementara sampai ada kurir yang online. Silakan coba
              beberapa saat lagi.
            </span>
          </div>
        ) : noDriverAvailable ? (
          <div className="rounded-xl bg-brand-gold/20 border border-brand-gold/50 text-light-on-surface px-gutter-md py-gutter-sm font-body text-body-sm flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-light-primary" />
            <span>
              Saat ini belum ada kurir yang online. Pesanan tetap dapat dibuat,
              namun pengantaran mungkin membutuhkan waktu lebih lama.
            </span>
          </div>
        ) : null}

        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg}
          </div>
        ) : null}

        {/* Delivery Address */}
        <section className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-sm border border-light-outline-variant">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-label text-label-md text-light-on-surface">
              <MapPin className="w-4 h-4 text-light-primary" />
              Alamat Pengantaran
            </span>
            <Link
              href="/profile/addresses"
              className="font-label text-label-sm text-light-primary hover:underline"
            >
              Kelola Alamat
            </Link>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 text-body-sm text-light-on-surface-variant py-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Memuat alamat...</span>
            </div>
          ) : addresses.length > 0 ? (
            <div className="flex flex-col gap-2">
              <select
                value={selectedAddressId}
                onChange={(e) => setSelectedAddressId(e.target.value)}
                className="w-full rounded-lg bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-2 font-label text-label-md text-light-on-surface focus:border-ink focus:outline-none"
              >
                {addresses.map((addr) => (
                  <option key={addr.id} value={addr.id}>
                    {addr.label} — {addr.address_text}
                  </option>
                ))}
              </select>
              {selectedAddress ? (
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {profile?.full_name || "Penerima"} •{" "}
                  {selectedAddress.address_text} ({distanceKm} km)
                </p>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <MapPicker editVersion={addressEditVersion}
                lat={manualCoords.lat}
                lng={manualCoords.lng}
                address={manualAddress}
                heightClass="h-44"
                onChange={(loc) => {
                  setManualCoords({ lat: loc.lat, lng: loc.lng });
                  setManualAddress(loc.address);
                  setPinTouched(true);
                }}
              />
              <input
                type="text"
                value={manualAddress}
                onChange={(e) => {setManualAddress(e.target.value);setPinTouched(false);setAddressEditVersion(version=>version+1);}}
                placeholder="Alamat otomatis terisi dari peta..."
                className="w-full rounded-lg bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-2 font-body text-body-sm text-light-on-surface focus:border-ink focus:outline-none"
              />
            </div>
          )}

          <input
            type="text"
            value={deliveryNote}
            onChange={(e) => setDeliveryNote(e.target.value)}
            placeholder="Patokan atau catatan untuk driver..."
            className="w-full rounded-lg bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-2 font-body text-body-sm text-light-on-surface focus:border-ink focus:outline-none"
          />
        </section>

        {/* Data Penerima */}
        <section className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-sm border border-light-outline-variant">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-label text-label-md text-light-on-surface">
              <User className="w-4 h-4 text-light-primary" />
              Data Penerima
            </span>
          </div>

          <label className="flex items-center gap-2.5 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={useAccountRecipient}
              onChange={(e) => {
                const checked = e.target.checked;
                setUseAccountRecipient(checked);
                if (checked) {
                  setRecipientName(profile?.full_name || "");
                  setRecipientPhone(profile?.phone || "");
                } else {
                  setRecipientName("");
                  setRecipientPhone("");
                }
              }}
              className="w-4 h-4 accent-ink rounded cursor-pointer"
            />
            <span className="font-label text-label-sm text-light-on-surface">
              Gunakan nama akun sekarang
              {profile?.full_name ? ` (${profile.full_name})` : ""}
            </span>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface">
              Nama Penerima
            </span>
            <div className="relative">
              <User className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={recipientName}
                onChange={(e) => {
                  if (useAccountRecipient) setUseAccountRecipient(false);
                  setRecipientName(e.target.value);
                }}
                placeholder="Nama orang yang menerima pesanan"
                className="w-full rounded-lg bg-light-surface-container-lowest border border-light-outline-variant pl-9 pr-gutter-md py-2 font-body text-body-sm text-light-on-surface focus:border-ink focus:outline-none"
              />
            </div>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface">
              Nomor HP / WhatsApp yang Dapat Dihubungi
            </span>
            <div className="relative">
              <Phone className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                required
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder="Contoh: 081234567890"
                className="w-full rounded-lg bg-light-surface-container-lowest border border-light-outline-variant pl-9 pr-gutter-md py-2 font-body text-body-sm text-light-on-surface tabular-nums focus:border-ink focus:outline-none"
              />
            </div>
          </label>
        </section>

        {/* Order Items */}
        <section className="flex flex-col gap-gutter-md">
          <h2 className="font-headline text-title-md text-light-on-surface">
            Ringkasan Pesanan
          </h2>
          <div className="flex flex-col gap-gutter-sm">
            {items.map((item) => (
              <div
                key={item.key}
                className="rounded-xl bg-light-surface-container-low p-gutter-md flex items-center justify-between gap-gutter-md"
              >
                <div className="min-w-0">
                  <p className="font-label text-label-lg text-light-on-surface truncate">
                    {item.name}
                  </p>
                  {item.spiceLevel || item.note ? (
                    <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                      {[item.spiceLevel, item.note].filter(Boolean).join(" • ")}
                    </p>
                  ) : null}
                  <p className="font-label text-label-md text-light-on-surface tabular-nums mt-1">
                    {formatIDR(item.price * item.quantity)}
                  </p>
                </div>

                <div className="inline-flex items-center gap-2 rounded-full bg-light-surface-container-lowest border border-light-outline-variant px-2 py-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateQty(item.key, -1)}
                    aria-label="Kurangi"
                    className="w-7 h-7 rounded-full bg-light-surface-container-low flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-label text-label-md w-5 text-center tabular-nums">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateQty(item.key, 1)}
                    aria-label="Tambah"
                    className="w-7 h-7 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Promo Selector */}
        {promos.length > 0 ? (
          <section className="rounded-xl bg-light-secondary-container/40 border border-light-outline-variant p-gutter-md flex flex-col gap-2">
            <div className="flex items-center gap-gutter-sm">
              <Tag className="w-5 h-5 text-light-primary" />
              <span className="font-label text-label-md text-light-on-surface">
                Pilih Promo Warung
              </span>
            </div>
            <select
              value={selectedPromoId ?? ""}
              onChange={(e) => setSelectedPromoId(e.target.value || null)}
              className="w-full rounded-lg bg-light-surface-container-lowest border border-light-outline-variant px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-ink focus:outline-none"
            >
              <option value="">Tidak memakai promo</option>
              {promos.map((p) => {
                const eligible = subtotal >= Number(p.min_order_amount);
                return (
                  <option key={p.id} value={p.id} disabled={!eligible}>
                    {p.title}{" "}
                    {!eligible
                      ? `(Min. ${formatIDR(Number(p.min_order_amount))})`
                      : ""}
                  </option>
                );
              })}
            </select>
            {discount > 0 ? (
              <p className="font-body text-body-sm text-success">
                Hemat {formatIDR(discount)} dengan promo warung!
              </p>
            ) : null}
          </section>
        ) : null}

        {/* Payment Method */}
        <section className="flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-light-on-surface">
            Metode Pembayaran
          </h2>
          <div className="grid grid-cols-2 gap-gutter-sm">
            {settings?.enable_cod !== false ? (
              <button
                type="button"
                onClick={() => selectPaymentMethod("cod")}
                className={`rounded-xl p-gutter-md border flex items-center gap-gutter-sm cursor-pointer ${
                  paymentMethod === "cod"
                    ? "bg-light-secondary-container/40 border-ink"
                    : "bg-light-surface-container-low border-light-outline-variant"
                }`}
              >
                <Banknote className="w-5 h-5 text-light-primary shrink-0" />
                <div className="text-left">
                  <p className="font-label text-label-md text-light-on-surface">
                    Tunai (COD)
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Bayar ke driver
                  </p>
                </div>
              </button>
            ) : null}
            {settings?.enable_qris !== false ? (
              <button
                type="button"
                onClick={() => selectPaymentMethod("qris")}
                className={`rounded-xl p-gutter-md border flex items-center gap-gutter-sm cursor-pointer ${
                  paymentMethod === "qris"
                    ? "bg-light-secondary-container/40 border-ink"
                    : "bg-light-surface-container-low border-light-outline-variant"
                }`}
              >
                <QrCode className="w-5 h-5 text-light-primary shrink-0" />
                <div className="text-left">
                  <p className="font-label text-label-md text-light-on-surface">
                    QRIS Statis
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Scan saat tiba
                  </p>
                </div>
              </button>
            ) : null}
          </div>
        </section>

        {paymentMethod === "qris" ? (
          <section className="rounded-xl border border-light-outline-variant bg-light-surface-container-low p-gutter-md flex items-start gap-gutter-md">
            {settings?.qris_image_url ? (
              <img
                src={settings.qris_image_url}
                alt="QRIS"
                className="w-24 h-24 object-contain rounded-lg bg-white border border-light-outline-variant shrink-0"
              />
            ) : (
              <div className="w-24 h-24 rounded-lg border border-dashed border-light-outline-variant flex items-center justify-center shrink-0">
                <QrCode className="w-8 h-8 text-light-on-surface-variant" />
              </div>
            )}
            <div className="flex flex-col gap-1">
              <p className="font-label text-label-md text-light-on-surface">
                Scan QRIS saat pesanan tiba
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {settings?.qris_owner_name
                  ? `Pemilik QR: ${settings.qris_owner_name}. `
                  : ""}
                Driver akan mengonfirmasi setelah pembayaran diterima.
              </p>
            </div>
          </section>
        ) : null}

        {/* Price Breakdown */}
        <section className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex justify-between font-body text-body-md text-light-on-surface-variant">
            <span>Subtotal Makanan</span>
            <span className="tabular-nums">{formatIDR(subtotal)}</span>
          </div>
          <div className="flex justify-between font-body text-body-md text-light-on-surface-variant">
            <span>Ongkos Kirim ({distanceKm} km)</span>
            <span className="tabular-nums">{formatIDR(deliveryFee)}</span>
          </div>
          <div className="flex justify-between font-body text-body-md text-light-on-surface-variant">
            <span>Biaya Layanan ({appFeePercent}%)</span>
            <span className="tabular-nums">{formatIDR(serviceFee)}</span>
          </div>
          {discount > 0 ? (
            <div className="flex justify-between font-body text-body-md text-success">
              <span>Diskon Promo</span>
              <span className="tabular-nums">-{formatIDR(discount)}</span>
            </div>
          ) : null}
          <div className="h-px bg-light-outline-variant my-1" />
          <div className="flex justify-between font-headline text-title-md text-light-on-surface">
            <span>Total Pembayaran</span>
            <span className="tabular-nums">{formatIDR(grandTotal)}</span>
          </div>
        </section>
      </main>

      {/* Bottom Checkout CTA */}
      <div className="fixed bottom-0 left-0 right-0 z-20 max-w-md mx-auto bg-light-surface-container-lowest border-t border-light-outline-variant px-page-margin py-gutter-md flex items-center justify-between gap-gutter-md">
        <div>
          <span className="font-body text-body-sm text-light-on-surface-variant block">
            Total Bayar
          </span>
          <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
            {formatIDR(grandTotal)}
          </span>
        </div>
        <button
          type="button"
          disabled={submitting || blockedByNoDriver}
          onClick={handleCheckout}
          className="inline-flex items-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-gutter-md font-label text-label-lg cursor-pointer active:scale-95 transition-transform disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {submitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <ShieldCheck className="w-4 h-4" />
          )}
          <span>
            {submitting
              ? "Memproses..."
              : user
              ? "Pesan Sekarang"
              : "Masuk & Pesan"}
          </span>
        </button>
      </div>
    </MobileShell>
  );
}
