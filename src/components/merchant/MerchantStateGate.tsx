"use client";

import React from "react";
import Link from "next/link";
import { Loader2, Store, LogIn, AlertCircle } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";

interface MerchantStateGateProps {
  loading: boolean;
  isAuthenticated: boolean;
  hasBranch: boolean;
  error?: string | null;
  onRetry?: () => void;
  showNav?: boolean;
}

export function MerchantStateGate({
  loading,
  isAuthenticated,
  hasBranch,
  error,
  onRetry,
  showNav = true,
}: MerchantStateGateProps) {
  if (loading) {
    return (
      <MobileShell className="pb-24 items-center justify-center px-page-margin">
        <div className="flex flex-col items-center gap-gutter-md text-center">
          <Loader2 className="w-8 h-8 animate-spin text-brand-gold" />
          <p className="font-body text-body-md text-light-on-surface-variant">
            Memuat data warung...
          </p>
        </div>
        {showNav ? <BottomNav role="merchant" /> : null}
      </MobileShell>
    );
  }

  if (error) {
    return (
      <MobileShell className="pb-24 items-center justify-center px-page-margin">
        <div className="rounded-xl bg-light-error-container text-light-on-error-container p-gutter-lg flex flex-col items-center gap-gutter-md text-center w-full">
          <AlertCircle className="w-8 h-8" />
          <p className="font-label text-label-lg">Gagal Memuat Data</p>
          <p className="font-body text-body-sm">{error}</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-full bg-ink text-on-ink px-gutter-lg py-2 font-label text-label-md cursor-pointer"
            >
              Coba Lagi
            </button>
          ) : null}
        </div>
        {showNav ? <BottomNav role="merchant" /> : null}
      </MobileShell>
    );
  }

  if (!isAuthenticated) {
    return (
      <MobileShell className="pb-24 items-center justify-center px-page-margin">
        <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center gap-gutter-md text-center w-full">
          <span className="w-12 h-12 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center">
            <LogIn className="w-6 h-6" />
          </span>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            Masuk sebagai Mitra Warung
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Silakan masuk terlebih dahulu untuk mengelola pesanan, menu, dan
            laporan warung Anda.
          </p>
          <Link
            href="/login"
            className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-2.5 font-label text-label-md"
          >
            Masuk Sekarang
          </Link>
        </div>
        {showNav ? <BottomNav role="merchant" /> : null}
      </MobileShell>
    );
  }

  if (!hasBranch) {
    return (
      <MobileShell className="pb-24 items-center justify-center px-page-margin">
        <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center gap-gutter-md text-center w-full">
          <span className="w-12 h-12 rounded-full bg-light-surface-container text-light-on-surface-variant flex items-center justify-center">
            <Store className="w-6 h-6" />
          </span>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            Belum Ada Warung Terdaftar
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Akun Anda belum terhubung ke cabang warung mana pun. Hubungi Admin
            untuk mendaftarkan warung Anda.
          </p>
          <Link
            href="/profile"
            className="rounded-full bg-ink text-on-ink px-gutter-xl py-2.5 font-label text-label-md"
          >
            Kembali ke Profil
          </Link>
        </div>
        {showNav ? <BottomNav role="merchant" /> : null}
      </MobileShell>
    );
  }

  return null;
}
