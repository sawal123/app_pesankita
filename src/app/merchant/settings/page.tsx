"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Save,
  Store,
  Image as ImageIcon,
  LogOut,
  ShoppingBag,
  Bike,
  Shield,
  ChevronRight,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { MerchantStateGate } from "@/components/merchant/MerchantStateGate";
import { useAuth } from "@/lib/store/auth-context";
import { useMerchantContext } from "@/lib/store/use-merchant-context";
import {
  updateMyBranchProfile,
  updateMyMerchantProfile,
  uploadMerchantAsset,
} from "@/lib/supabase/queries/merchant";

export default function MerchantSettingsPage() {
  const { profile, signOut } = useAuth();
  const {
    user,
    loading: ctxLoading,
    error: ctxError,
    allBranches,
    activeMerchant,
    activeBranch,
    selectBranch,
    reloadMerchants,
  } = useMerchantContext();

  const [saving, setSaving] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Merchant profile fields
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");

  // Active branch fields
  const [branchName, setBranchName] = useState("");
  const [phoneWa, setPhoneWa] = useState("");
  const [addressText, setAddressText] = useState("");
  const [district, setDistrict] = useState("");
  const [openTime, setOpenTime] = useState("08:00");
  const [closeTime, setCloseTime] = useState("22:00");
  const [isOpen, setIsOpen] = useState(true);

  useEffect(() => {
    if (activeMerchant) {
      setName(activeMerchant.name);
      setDescription(activeMerchant.description ?? "");
      setLogoUrl(activeMerchant.logo_url ?? "");
      setBannerUrl(activeMerchant.banner_url ?? "");
    }
  }, [activeMerchant]);

  useEffect(() => {
    if (activeBranch) {
      setBranchName(activeBranch.branch_name);
      setPhoneWa(activeBranch.phone_wa);
      setAddressText(activeBranch.address_text);
      setDistrict(activeBranch.district ?? "");
      setOpenTime(activeBranch.open_time);
      setCloseTime(activeBranch.close_time);
      setIsOpen(activeBranch.is_open);
    }
  }, [activeBranch]);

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

  const handleUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: "banner" | "logo"
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFeedback(null);
    if (kind === "banner") setUploadingBanner(true);
    else setUploadingLogo(true);

    try {
      const publicUrl = await uploadMerchantAsset(file, activeMerchant.id, kind);
      if (kind === "banner") {
        setBannerUrl(publicUrl);
        await updateMyMerchantProfile(activeMerchant.id, {
          banner_url: publicUrl,
        });
      } else {
        setLogoUrl(publicUrl);
        await updateMyMerchantProfile(activeMerchant.id, {
          logo_url: publicUrl,
        });
      }
      await reloadMerchants();
      setFeedback({
        type: "success",
        text: `${
          kind === "banner" ? "Banner warung" : "Logo warung"
        } berhasil dikompres & diperbarui.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal mengunggah gambar.",
      });
    } finally {
      if (kind === "banner") setUploadingBanner(false);
      else setUploadingLogo(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      await updateMyMerchantProfile(activeMerchant.id, {
        name: name.trim(),
        description: description.trim() || null,
      });

      await updateMyBranchProfile(activeBranch.id, {
        branch_name: branchName.trim(),
        phone_wa: phoneWa.trim(),
        address_text: addressText.trim(),
        district: district.trim() || null,
        open_time: openTime,
        close_time: closeTime,
        is_open: isOpen,
      });

      await reloadMerchants();
      setFeedback({
        type: "success",
        text: "Profil, banner & pengaturan cabang warung berhasil disimpan.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan pengaturan warung.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileShell className="pb-24">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center justify-between bg-light-surface sticky top-0 z-10">
        <div className="flex items-center gap-gutter-md">
          <Link
            href="/merchant"
            aria-label="Kembali"
            className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Pengaturan Warung
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Profil, banner, jam buka &amp; cabang
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => signOut()}
          aria-label="Keluar"
          className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-error cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        {feedback ? (
          <div
            className={`rounded-xl p-gutter-md flex items-start gap-gutter-sm text-body-sm ${
              feedback.type === "success"
                ? "bg-success/10 text-success"
                : "bg-light-error-container text-light-on-error-container"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        ) : null}

        <form onSubmit={handleSave} className="flex flex-col gap-gutter-xl">
          {/* Banner & Logo Upload */}
          <section className="flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-light-on-surface">
              Banner &amp; Logo Warung
            </h2>

            <div className="relative rounded-xl overflow-hidden bg-light-surface-container border border-light-outline-variant h-40">
              {bannerUrl ? (
                <img
                  src={bannerUrl}
                  alt="Banner warung"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-light-on-surface-variant">
                  <ImageIcon className="w-7 h-7" />
                  <span className="font-body text-body-sm">
                    Belum ada banner warung
                  </span>
                </div>
              )}

              <label className="absolute bottom-gutter-sm right-gutter-sm inline-flex items-center gap-1.5 rounded-full bg-ink text-on-ink px-gutter-md py-1.5 font-label text-label-sm cursor-pointer shadow-sm">
                {uploadingBanner ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5 text-brand-gold" />
                )}
                <span>{uploadingBanner ? "Mengompres..." : "Ubah Banner"}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingBanner}
                  onChange={(e) => handleUpload(e, "banner")}
                />
              </label>
            </div>

            <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-md">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt="Logo warung"
                    className="w-14 h-14 rounded-full object-cover border border-light-outline-variant"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center">
                    <Store className="w-6 h-6" />
                  </div>
                )}
                <div>
                  <p className="font-label text-label-md text-light-on-surface">
                    Logo Warung
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Otomatis dikompres maks. 500 KB
                  </p>
                </div>
              </div>
              <label className="inline-flex items-center gap-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-1.5 font-label text-label-sm cursor-pointer">
                {uploadingLogo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
                <span>{uploadingLogo ? "Upload..." : "Pilih Logo"}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingLogo}
                  onChange={(e) => handleUpload(e, "logo")}
                />
              </label>
            </div>
          </section>

          {/* Profil Warung */}
          <section className="flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-light-on-surface">
              Profil Warung
            </h2>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                Nama Warung
              </span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                Deskripsi / Tagline Warung
              </span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Masakan rumahan hangat setiap hari..."
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>
          </section>

          {/* Pengaturan Cabang */}
          <section className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-title-md text-light-on-surface">
                Pengaturan Cabang
              </h2>
              <button
                type="button"
                onClick={() => setIsOpen((v) => !v)}
                className={`rounded-full px-gutter-md py-1 font-label text-label-sm cursor-pointer ${
                  isOpen
                    ? "bg-success text-on-success"
                    : "bg-light-surface-container text-light-on-surface-variant"
                }`}
              >
                {isOpen ? "Status: Buka" : "Status: Tutup"}
              </button>
            </div>

            {allBranches.length > 1 ? (
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Pilih Cabang</span>
                <select
                  value={activeBranch.id}
                  onChange={(e) => selectBranch(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                >
                  {allBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branch_name} — {b.address_text}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Nama Cabang</span>
                <input
                  type="text"
                  required
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">No. WhatsApp</span>
                <input
                  type="tel"
                  required
                  value={phoneWa}
                  onChange={(e) => setPhoneWa(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Alamat Cabang</span>
              <input
                type="text"
                required
                value={addressText}
                onChange={(e) => setAddressText(e.target.value)}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
              />
            </label>

            <div className="grid grid-cols-3 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Area</span>
                <input
                  type="text"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Jam Buka</span>
                <input
                  type="text"
                  value={openTime}
                  onChange={(e) => setOpenTime(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Jam Tutup</span>
                <input
                  type="text"
                  value={closeTime}
                  onChange={(e) => setCloseTime(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
            </div>
          </section>

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg disabled:opacity-60 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{saving ? "Menyimpan..." : "Simpan Pengaturan Warung"}</span>
          </button>
        </form>

        {/* Pindah Mode Aplikasi */}
        <section className="flex flex-col gap-gutter-sm pt-gutter-md border-t border-light-outline-variant">
          <h2 className="font-headline text-title-md text-light-on-surface">
            Pindah Mode Aplikasi
          </h2>
          <Link
            href="/"
            className="rounded-xl bg-ink text-on-ink p-gutter-md flex items-center justify-between gap-gutter-md"
          >
            <div className="flex items-center gap-gutter-md">
              <span className="w-10 h-10 rounded-full bg-brand-gold/20 text-brand-gold flex items-center justify-center shrink-0">
                <ShoppingBag className="w-5 h-5" />
              </span>
              <div>
                <p className="font-label text-label-lg">Mode Pembeli</p>
                <p className="font-body text-body-sm text-on-ink/80">
                  Pesan makanan &amp; lihat pesanan pribadi
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-brand-gold shrink-0" />
          </Link>

          {profile?.is_driver ? (
            <Link
              href="/driver"
              className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md"
            >
              <div className="flex items-center gap-gutter-md">
                <span className="w-10 h-10 rounded-full bg-light-surface border border-light-outline-variant flex items-center justify-center shrink-0">
                  <Bike className="w-5 h-5 text-light-primary" />
                </span>
                <div>
                  <p className="font-label text-label-md text-light-on-surface">
                    Mode Mitra Driver
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Ambil &amp; antar pesanan pelanggan
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-light-on-surface-variant shrink-0" />
            </Link>
          ) : null}

          {profile?.is_admin ? (
            <Link
              href="/admin"
              className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between"
            >
              <span className="inline-flex items-center gap-gutter-sm font-label text-label-md text-light-on-surface">
                <Shield className="w-4 h-4 text-light-primary" />
                Buka Admin Panel Pusat
              </span>
              <ChevronRight className="w-4 h-4 text-light-on-surface-variant" />
            </Link>
          ) : null}
        </section>
      </main>

      <BottomNav role="merchant" />
    </MobileShell>
  );
}
