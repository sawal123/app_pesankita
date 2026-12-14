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
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { useAuth } from "@/lib/store/auth-context";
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
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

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
    setSaveMsg(null);
    try {
      await updateCustomerProfile(user.id, { full_name: fullName, phone });
      await refreshProfile();
      setEditing(false);
      setSaveMsg("Profil berhasil diperbarui.");
    } catch (err) {
      setSaveMsg(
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

        {saveMsg ? (
          <p className="font-body text-body-sm text-success mt-2">{saveMsg}</p>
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

      <BottomNav role="customer" />
    </MobileShell>
  );
}
