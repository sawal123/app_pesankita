"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MapPin,
  CreditCard,
  History,
  Tag,
  HelpCircle,
  ChevronRight,
  Store,
  Bike,
  Shield,
  LogOut,
  LogIn,
  Pencil,
  Check,
  Loader2,
  Trash2,
  X,
  AlertTriangle,
  Wallet,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { useAuth } from "@/lib/store/auth-context";
import { supabase } from "@/lib/supabase/client";
import { updateCustomerProfile } from "@/lib/supabase/queries/customer";

const PROFILE_LINKS = [
  {
    label: "Alamat Tersimpan",
    desc: "Rumah, Kantor & patokan lokasi",
    href: "/profile/addresses",
    icon: MapPin,
  },
  {
    label: "Metode Pembayaran",
    desc: "Tunai COD & QRIS Statis",
    href: "/profile/payment-methods",
    icon: CreditCard,
  },
  {
    label: "Riwayat Pesanan",
    desc: "Lihat transaksi selesai & dibatalkan",
    href: "/profile/history",
    icon: History,
  },
  {
    label: "Voucher & Promo",
    desc: "Lihat promo aktif dari mitra warung",
    href: "/profile/vouchers",
    icon: Tag,
  },
  {
    label: "Pusat Bantuan",
    desc: "FAQ & kirim tiket komplain",
    href: "/profile/help",
    icon: HelpCircle,
  },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "KP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function ProfilePage() {
  const router = useRouter();
  const { user, profile, loading, refreshProfile, signOut } = useAuth();

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || "");
      setPhone(profile.phone || "");
    }
  }, [profile]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setSaveSuccess(null);
    setSaveError(null);
    try {
      await updateCustomerProfile(user.id, { full_name: fullName, phone });
      await refreshProfile();
      setEditing(false);
      setSaveSuccess("Profil berhasil diperbarui.");
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Gagal menyimpan profil."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.push("/login");
  };

  const handleDeleteAccount = async () => {
    if (deletingAccount) return;
    setDeletingAccount(true);
    setDeleteError(null);
    try {
      const { data, error } = await supabase.functions.invoke("delete-account", {
        body: {},
      });

      if (error) {
        let message = "Gagal menghapus akun. Coba lagi.";
        try {
          const body = await error.context?.json?.();
          if (body?.message) message = body.message;
        } catch {
          // Respons bukan JSON: pakai pesan default.
        }
        throw new Error(message);
      }

      const result = data as {
        success?: boolean;
        login_disabled?: boolean;
        message?: string;
      } | null;
      if (!result?.success) {
        throw new Error(result?.message ?? "Gagal menghapus akun.");
      }

      // Data sudah terhapus; kegagalan signOut tidak membatalkan penghapusan.
      try {
        await signOut();
      } catch {
        // abaikan — sesi lokal akan dibersihkan oleh redirect
      }

      const status = result.login_disabled ? "berhasil" : "sebagian";
      router.replace(`/hapus-akun?status=${status}`);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Gagal menghapus akun."
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  const displayName =
    profile?.full_name || user?.email?.split("@")[0] || "Pengguna";

  return (
    <MobileShell className="pb-24">
      <header className="px-page-margin pt-gutter-xl pb-gutter-lg border-b border-light-outline-variant bg-light-surface">
        <h1 className="font-headline text-headline-lg text-light-on-surface mb-gutter-md">
          Profil Pengguna
        </h1>

        {loading ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-lg flex items-center gap-2 text-body-sm text-light-on-surface-variant">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Memuat profil...</span>
          </div>
        ) : !user ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-lg flex items-center justify-between gap-gutter-md border border-light-outline-variant">
            <div>
              <p className="font-headline text-title-md text-light-on-surface">
                Belum Masuk Akun
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Masuk untuk menyimpan alamat &amp; melacak pesanan
              </p>
            </div>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-2 font-label text-label-sm shrink-0"
            >
              <LogIn className="w-4 h-4" />
              Masuk
            </Link>
          </div>
        ) : editing ? (
          <form
            onSubmit={handleSaveProfile}
            className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-sm border border-light-outline-variant"
          >
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Nama Lengkap"
              className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant px-3 py-2 font-body text-body-md"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Nomor WhatsApp"
              className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant px-3 py-2 font-body text-body-md"
            />
            <div className="flex gap-2 justify-end pt-1">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-full bg-light-surface-container px-4 py-1.5 font-label text-label-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1 rounded-full bg-brand-gold text-on-brand-gold px-4 py-1.5 font-label text-label-sm cursor-pointer disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                {saving ? "Menyimpan..." : "Simpan"}
              </button>
            </div>
          </form>
        ) : (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-lg flex items-center gap-gutter-md border border-light-outline-variant">
            <div className="w-14 h-14 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center font-headline text-headline-md shrink-0">
              {getInitials(displayName)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-headline text-title-md text-light-on-surface truncate">
                {displayName}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                {profile?.phone || "Belum ada no. HP"} • {user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label="Edit profil"
              className="w-9 h-9 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-on-surface cursor-pointer shrink-0"
            >
              <Pencil className="w-4 h-4" />
            </button>
          </div>
        )}

        {saveError ? (
          <p className="font-body text-body-sm text-light-error mt-2">{saveError}</p>
        ) : null}

        {saveSuccess ? (
          <p className="font-body text-body-sm text-success mt-2">{saveSuccess}</p>
        ) : null}
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        {/* Role Switcher */}
        <section className="flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-light-on-surface">
            Pindah Mode Mitra
          </h2>
          <div className="grid grid-cols-2 gap-gutter-sm">
            <Link
              href="/merchant"
              className="rounded-xl bg-brand-gold text-on-brand-gold p-gutter-md flex flex-col gap-gutter-xs"
            >
              <Store className="w-5 h-5" />
              <span className="font-label text-label-md">Dashboard Warung</span>
              <span className="font-body text-body-sm opacity-80">
                Kelola order &amp; menu
              </span>
            </Link>
            <Link
              href="/driver"
              className="rounded-xl bg-ink text-on-ink p-gutter-md flex flex-col gap-gutter-xs"
            >
              <Bike className="w-5 h-5 text-brand-gold" />
              <span className="font-label text-label-md">Mode Driver</span>
              <span className="font-body text-body-sm text-on-ink/80">
                Ambil order antar
              </span>
            </Link>
          </div>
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

        {/* Menu Links */}
        <section className="flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-light-on-surface">
            Akun &amp; Pengaturan
          </h2>
          <div className="flex flex-col gap-gutter-sm">
            {PROFILE_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md hover:border-ink transition-colors"
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <span className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-light-on-surface" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-label text-label-lg text-light-on-surface">
                        {item.label}
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-light-on-surface-variant shrink-0" />
                </Link>
              );
            })}
          </div>
        </section>

        {user ? (
          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md text-light-on-surface">
              Hapus Akun
            </h2>
            <div className="rounded-xl border border-light-error/40 bg-light-error-container/30 p-gutter-md flex flex-col gap-gutter-sm">
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Data pribadi (alamat tersimpan, tiket bantuan, dan dokumen
                driver) akan dihapus. Riwayat pesanan tetap disimpan tanpa
                identitas Anda untuk keperluan pembukuan.
              </p>
              <button
                type="button"
                onClick={() => {
                  setDeleteOpen(true);
                  setDeleteConfirmed(false);
                  setDeleteError(null);
                }}
                className="self-start inline-flex items-center gap-2 rounded-full bg-light-error text-on-error px-gutter-md py-2 font-label text-label-sm cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Hapus Akun Saya
              </button>
            </div>
          </section>
        ) : null}

        {user ? (
          <button
            type="button"
            onClick={handleSignOut}
            className="rounded-full bg-light-error-container text-light-on-error-container py-gutter-md font-label text-label-md inline-flex items-center justify-center gap-gutter-sm cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Keluar Akun
          </button>
        ) : null}
      </main>

      {deleteOpen ? (
        <div className="fixed inset-0 z-50 bg-ink/50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-light-surface p-gutter-lg flex flex-col gap-gutter-md shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                Hapus Akun Permanen
              </h2>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setDeleteOpen(false)}
                aria-label="Tutup"
                className="w-8 h-8 rounded-full bg-light-surface-container-low flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-light-error-container/40 border border-light-error/30 p-gutter-md flex items-start gap-gutter-sm">
              <AlertTriangle className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
              <p className="font-body text-body-sm text-light-on-surface">
                Tindakan ini tidak dapat dibatalkan. Anda akan keluar dari akun
                dan tidak bisa masuk lagi dengan akun ini.
              </p>
            </div>

            <ul className="font-body text-body-sm text-light-on-surface-variant list-disc pl-5 flex flex-col gap-1">
              <li>Alamat tersimpan, patokan, dan tiket bantuan dihapus.</li>
              <li>Dokumen driver dihapus dari penyimpanan.</li>
              <li>Nama, nomor HP, dan email auth disamarkan.</li>
              <li>Riwayat pesanan tetap ada tanpa identitas pribadi.</li>
              {profile?.is_driver ? (
                <>
                  <li>
                    Saldo deposit harus sudah ditarik dan tidak ada pengajuan
                    top-up yang menunggu verifikasi.
                  </li>
                  <li className="list-none">
                    <Link
                      href="/driver/wallet"
                      onClick={() => setDeleteOpen(false)}
                      className="inline-flex items-center gap-1 text-light-primary font-label text-label-sm"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      Buka Dompet Driver
                    </Link>
                  </li>
                </>
              ) : null}
            </ul>

            {deleteError ? (
              <p className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
                {deleteError}
              </p>
            ) : null}

            <label className="flex items-start gap-gutter-sm rounded-xl bg-light-surface-container-low px-3 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteConfirmed}
                onChange={(e) => setDeleteConfirmed(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-ink"
              />
              <span className="font-body text-body-sm text-light-on-surface">
                Saya memahami akun dan data pribadi saya akan dihapus.
              </span>
            </label>

            <div className="grid grid-cols-2 gap-gutter-sm">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setDeleteOpen(false)}
                className="rounded-full border border-light-outline-variant py-2.5 font-label text-label-md text-light-on-surface cursor-pointer disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!deleteConfirmed || deletingAccount}
                onClick={handleDeleteAccount}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-error text-on-error py-2.5 font-label text-label-md cursor-pointer disabled:opacity-50"
              >
                {deletingAccount ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                {deletingAccount ? "Menghapus..." : "Hapus Akun"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <BottomNav role="customer" />
    </MobileShell>
  );
}
