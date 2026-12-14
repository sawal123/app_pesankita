"use client";

import React from "react";
import Link from "next/link";
import { Loader2, LogIn, Bike, AlertCircle } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import type { Driver } from "@/types/database";

interface DriverStateGateProps {
  loading: boolean;
  isAuthenticated: boolean;
  driver: Driver | null;
  requireActive?: boolean;
  error?: string | null;
  onRetry?: () => void;
  showNav?: boolean;
}

export function DriverStateGate({
  loading,
  isAuthenticated,
  driver,
  requireActive = true,
  error,
  onRetry,
  showNav = true,
}: DriverStateGateProps) {
  if (loading) {
    return (
      <MobileShell className="pb-24 items-center justify-center px-page-margin">
        <div className="flex flex-col items-center gap-gutter-md text-center">
          <Loader2 className="w-8 h-8 animate-spin text-brand-gold" />
          <p className="font-body text-body-md text-light-on-surface-variant">
            Memuat data driver...
          </p>
        </div>
        {showNav ? <BottomNav role="driver" /> : null}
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
        {showNav ? <BottomNav role="driver" /> : null}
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
            Masuk sebagai Mitra Driver
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Silakan masuk terlebih dahulu untuk mengakses aplikasi driver atau
            mendaftar sebagai mitra.
          </p>
          <Link
            href="/login"
            className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-2.5 font-label text-label-md"
          >
            Masuk Sekarang
          </Link>
        </div>
        {showNav ? <BottomNav role="driver" /> : null}
      </MobileShell>
    );
  }

  if (!driver) {
    return (
      <MobileShell className="pb-24 items-center justify-center px-page-margin">
        <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center gap-gutter-md text-center w-full">
          <span className="w-12 h-12 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center">
            <Bike className="w-6 h-6" />
          </span>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            Daftar Jadi Mitra Driver
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Akun Anda belum terdaftar sebagai driver. Lengkapi data diri,
            kendaraan, dan dokumen dalam 3 langkah mudah.
          </p>
          <Link
            href="/driver/register"
            className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-2.5 font-label text-label-md"
          >
            Daftar Sekarang
          </Link>
        </div>
        {showNav ? <BottomNav role="driver" /> : null}
      </MobileShell>
    );
  }

  if (requireActive && driver.status !== "active") {
    return (
      <MobileShell className="pb-24 items-center justify-center px-page-margin">
        <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center gap-gutter-md text-center w-full">
          <span className="w-12 h-12 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center">
            <Bike className="w-6 h-6" />
          </span>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            {driver.status === "pending"
              ? "Menunggu Verifikasi Admin"
              : driver.status === "rejected"
              ? "Pendaftaran Ditolak"
              : "Akun Driver Ditangguhkan"}
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            {driver.status === "pending"
              ? "Dokumen Anda sedang diperiksa oleh Admin."
              : driver.rejection_reason ||
                "Silakan periksa status pendaftaran Anda."}
          </p>
          <Link
            href="/driver/status"
            className="rounded-full bg-ink text-on-ink px-gutter-xl py-2.5 font-label text-label-md"
          >
            Lihat Status Pendaftaran
          </Link>
        </div>
        {showNav ? <BottomNav role="driver" /> : null}
      </MobileShell>
    );
  }

  return null;
}
