"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bike,
  Check,
  ChevronRight,
  HelpCircle,
  Loader2,
  LogOut,
  Pencil,
  Shield,
  ShoppingBag,
  Store,
  Wallet,
  X,
  FileCheck2,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { DriverStateGate } from "@/components/driver/DriverStateGate";
import { useAuth } from "@/lib/store/auth-context";
import { useDriverContext } from "@/lib/store/use-driver-context";
import { updateCustomerProfile } from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function DriverProfilePage() {
  const router = useRouter();
  const { refreshProfile, signOut } = useAuth();
  const {
    user,
    profile,
    driver,
    loading: ctxLoading,
    error: ctxError,
    reloadDriver,
  } = useDriverContext();

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || "");
      setPhone(profile.phone || "");
    }
  }, [profile]);

  if (ctxLoading || ctxError || !user || !driver) {
    return (
      <DriverStateGate
        loading={ctxLoading}
        isAuthenticated={Boolean(user)}
        driver={driver}
        requireActive={false}
        error={ctxError}
        onRetry={() => reloadDriver()}
      />
    );
  }

  const displayName =
    profile?.full_name ||
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "Mitra Driver";

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setSaveError("Nama lengkap tidak boleh kosong.");
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      await updateCustomerProfile(user.id, {
        full_name: fullName.trim(),
        phone: phone.trim(),
      });
      await refreshProfile();
      setEditing(false);
      setSaveSuccess("Profil driver berhasil diperbarui.");
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Gagal memperbarui profil."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.push("/login");
  };

  const statusMeta =
    driver.status === "active"
      ? { label: "Driver Aktif", cls: "bg-success/15 text-success" }
      : driver.status === "pending"
        ? {
            label: "Menunggu Verifikasi",
            cls: "bg-brand-gold text-on-brand-gold",
          }
        : {
            label:
              driver.status === "suspended" ? "Ditangguhkan" : "Perlu Perbaikan",
            cls: "bg-light-error-container text-light-on-error-container",
          };

  return (
    <MobileShell
      className="pb-24"
      onRefresh={async () => {
        await Promise.all([reloadDriver(true), refreshProfile()]);
      }}
    >
      <header className="px-page-margin pt-gutter-xl pb-gutter-md border-b border-light-outline-variant bg-light-surface sticky top-0 z-10 flex items-center justify-between">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface">
            Profil Driver
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Mode Mitra Driver
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 font-label text-label-sm ${statusMeta.cls}`}
        >
          {statusMeta.label}
        </span>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        {saveSuccess ? (
          <div className="rounded-xl bg-success/10 border border-success/30 text-success px-gutter-md py-gutter-sm font-body text-body-sm">
            {saveSuccess}
          </div>
        ) : null}

        {saveError ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {saveError}
          </div>
        ) : null}

        {/* Identitas Driver */}
        <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-md min-w-0">
              <div className="w-14 h-14 rounded-full bg-ink text-brand-gold flex items-center justify-center font-headline text-headline-md shrink-0">
                {getInitials(displayName)}
              </div>
              <div className="min-w-0">
                <p className="font-headline text-title-md text-light-on-surface truncate">
                  {displayName}
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                  {user.email}
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {profile?.phone || "No. HP belum diisi"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditing((v) => !v);
                setSaveError(null);
              }}
              aria-label={editing ? "Batal edit" : "Edit profil"}
              className="w-9 h-9 rounded-full bg-light-surface border border-light-outline-variant flex items-center justify-center text-light-on-surface shrink-0 cursor-pointer"
            >
              {editing ? (
                <X className="w-4 h-4" />
              ) : (
                <Pencil className="w-4 h-4" />
              )}
            </button>
          </div>

          {editing ? (
            <form
              onSubmit={handleSaveProfile}
              className="flex flex-col gap-gutter-sm pt-2 border-t border-light-outline-variant"
            >
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Nama Lengkap
                </span>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2 font-body text-body-md focus:border-ink focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  No. WhatsApp / HP
                </span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2 font-body text-body-md focus:border-ink focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold py-2.5 font-label text-label-md cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>{saving ? "Menyimpan..." : "Simpan Profil"}</span>
              </button>
            </form>
          ) : null}
        </section>

        {/* Info Kendaraan & Saldo */}
        <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-sm">
          <div className="flex items-center gap-2 font-headline text-title-md text-light-on-surface">
            <Bike className="w-4 h-4 text-light-primary" />
            <span>Data Kendaraan &amp; Dompet</span>
          </div>
          <div className="grid grid-cols-2 gap-gutter-sm text-body-sm pt-1">
            <div>
              <span className="text-light-on-surface-variant block">
                Kendaraan
              </span>
              <span className="font-label text-light-on-surface capitalize">
                {driver.vehicle_type} • {driver.vehicle_brand}
                {driver.vehicle_year ? ` (${driver.vehicle_year})` : ""}
              </span>
            </div>
            <div>
              <span className="text-light-on-surface-variant block">
                Nomor Polisi
              </span>
              <span className="font-mono font-semibold text-light-on-surface">
                {driver.plate_number}
              </span>
            </div>
            {driver.address_domicile ? (
              <div className="col-span-2">
                <span className="text-light-on-surface-variant block">
                  Domisili
                </span>
                <span className="font-body text-light-on-surface">
                  {driver.address_domicile}
                </span>
              </div>
            ) : null}
          </div>
          <div className="h-px bg-light-outline-variant my-1" />
          <Link
            href="/driver/wallet"
            className="flex items-center justify-between py-1"
          >
            <span className="inline-flex items-center gap-2 font-label text-label-md text-light-on-surface">
              <Wallet className="w-4 h-4 text-light-primary" />
              Saldo Deposit: {formatIDR(Number(driver.wallet_balance ?? 0))}
            </span>
            <ChevronRight className="w-4 h-4 text-light-on-surface-variant" />
          </Link>
          <Link
            href="/driver/status"
            className="flex items-center justify-between py-1"
          >
            <span className="inline-flex items-center gap-2 font-label text-label-md text-light-on-surface">
              <FileCheck2 className="w-4 h-4 text-light-primary" />
              Status Verifikasi Dokumen
            </span>
            <ChevronRight className="w-4 h-4 text-light-on-surface-variant" />
          </Link>
        </section>

        {/* Pindah Mode Aplikasi */}
        <section className="flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-light-on-surface">
            Pindah Mode Aplikasi
          </h2>
          <div className="grid grid-cols-1 gap-gutter-sm">
            <Link
              href="/food"
              className="rounded-xl bg-brand-gold text-on-brand-gold p-gutter-md flex items-center justify-between gap-gutter-md"
            >
              <div className="flex items-center gap-gutter-md">
                <span className="w-10 h-10 rounded-full bg-on-brand-gold/10 flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-5 h-5" />
                </span>
                <div>
                  <p className="font-label text-label-lg">Mode Pembeli</p>
                  <p className="font-body text-body-sm opacity-85">
                    Pesan makanan &amp; pantau pesanan pribadi
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 shrink-0" />
            </Link>

            {profile?.is_merchant ? (
              <Link
                href="/merchant"
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md"
              >
                <div className="flex items-center gap-gutter-md">
                  <span className="w-10 h-10 rounded-full bg-light-surface border border-light-outline-variant flex items-center justify-center shrink-0">
                    <Store className="w-5 h-5 text-light-primary" />
                  </span>
                  <div>
                    <p className="font-label text-label-md text-light-on-surface">
                      Mode Mitra Warung
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Kelola pesanan masuk &amp; menu warung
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
          </div>
        </section>

        {/* Bantuan & Keluar */}
        <section className="flex flex-col gap-gutter-sm">
          <Link
            href="/profile/help"
            className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between"
          >
            <span className="inline-flex items-center gap-gutter-sm font-label text-label-md text-light-on-surface">
              <HelpCircle className="w-4 h-4 text-light-on-surface-variant" />
              Pusat Bantuan
            </span>
            <ChevronRight className="w-4 h-4 text-light-on-surface-variant" />
          </Link>

          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-light-error/40 bg-light-error-container/40 text-light-on-error-container py-gutter-md font-label text-label-md cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar dari Akun</span>
          </button>
        </section>
      </main>

      <BottomNav role="driver" />
    </MobileShell>
  );
}
