"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Clock,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { DriverStateGate } from "@/components/driver/DriverStateGate";
import { useDriverContext } from "@/lib/store/use-driver-context";

export default function DriverStatusPage() {
  const { user, driver, loading, error, reloadDriver } = useDriverContext();

  if (loading || error || !user || !driver) {
    return (
      <DriverStateGate
        loading={loading}
        isAuthenticated={Boolean(user)}
        driver={driver}
        requireActive={false}
        error={error}
        onRetry={reloadDriver}
        showNav={false}
      />
    );
  }

  return (
    <MobileShell className="pb-12" onRefresh={() => reloadDriver(true)}>
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center justify-between bg-light-surface sticky top-0 z-10">
        <div className="flex items-center gap-gutter-md">
          <Link
            href="/driver"
            aria-label="Kembali"
            className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            Status Pendaftaran Driver
          </h1>
        </div>
        <button
          type="button"
          onClick={() => reloadDriver()}
          aria-label="Perbarui status"
          className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </header>

      <main className="px-page-margin py-gutter-xl flex flex-col gap-gutter-xl">
        {driver.status === "pending" ? (
          <section className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center text-center gap-gutter-md">
            <span className="w-16 h-16 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center">
              <Clock className="w-8 h-8" />
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Dokumen Sedang Diverifikasi
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Tim Admin sedang memeriksa KTP, SIM C, STNK, dan foto selfie Anda
              ({driver.vehicle_brand} • {driver.plate_number}). Estimasi
              verifikasi maksimal 1×24 jam.
            </p>
          </section>
        ) : driver.status === "rejected" || driver.status === "suspended" ? (
          <section className="rounded-xl bg-light-error-container/50 border border-light-error/30 p-gutter-xl flex flex-col items-center text-center gap-gutter-md">
            <span className="w-16 h-16 rounded-full bg-light-error text-light-on-error flex items-center justify-center">
              <AlertTriangle className="w-8 h-8" />
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface">
              {driver.status === "suspended"
                ? "Akun Driver Ditangguhkan"
                : "Pendaftaran Perlu Perbaikan"}
            </h2>
            <p className="font-body text-body-md text-light-on-error-container">
              Alasan:{" "}
              {driver.rejection_reason ||
                "Silakan periksa kembali kelengkapan dokumen Anda."}
            </p>
            {driver.status === "rejected" ? <Link
              href="/driver/register"
              className="inline-flex items-center gap-2 rounded-full bg-ink text-on-ink px-gutter-xl py-gutter-md font-label text-label-md"
            >
              <RefreshCw className="w-4 h-4" />
              Perbaiki &amp; Unggah Ulang
            </Link> : <p className="font-body text-body-sm text-light-on-error-container">Hubungi admin untuk meninjau status penangguhan akun Anda.</p>}
          </section>
        ) : (
          <section className="rounded-xl bg-success/10 border border-success/30 p-gutter-xl flex flex-col items-center text-center gap-gutter-md">
            <span className="w-16 h-16 rounded-full bg-success text-on-success flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Akun Driver Aktif!
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Selamat bergabung menjadi mitra Kita Pesan. Anda sudah bisa
              menerima orderan sekarang.
            </p>
            <Link
              href="/driver"
              className="inline-flex items-center justify-center rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-gutter-md font-label text-label-lg"
            >
              Mulai Terima Order
            </Link>
          </section>
        )}
      </main>
    </MobileShell>
  );
}
