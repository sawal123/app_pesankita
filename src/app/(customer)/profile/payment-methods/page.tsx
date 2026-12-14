"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Banknote, QrCode, CheckCircle2 } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";

const STORAGE_KEY = "kitapesan_payment_method";

export default function PaymentMethodsPage() {
  const [defaultMethod, setDefaultMethod] = useState("cod");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "cod" || saved === "qris") {
        setDefaultMethod(saved);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleSelect = (id: string) => {
    setDefaultMethod(id);
    try {
      window.localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // ignore
    }
  };

  const methods = [
    {
      id: "cod",
      title: "Tunai di Tempat (COD)",
      desc: "Bayar tunai langsung ke driver saat pesanan tiba di alamat Anda.",
      icon: Banknote,
    },
    {
      id: "qris",
      title: "QRIS Statis",
      desc: "Scan QRIS milik warung atau driver melalui aplikasi e-wallet/bank Anda.",
      icon: QrCode,
    },
  ];

  return (
    <MobileShell className="pb-12">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center gap-gutter-md bg-light-surface sticky top-0 z-10">
        <Link
          href="/profile"
          aria-label="Kembali"
          className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <h1 className="font-headline text-headline-md text-light-on-surface">
          Metode Pembayaran
        </h1>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-md">
        <p className="font-body text-body-md text-light-on-surface-variant">
          Pilih metode pembayaran utama untuk mempercepat proses checkout.
        </p>

        {methods.map((m) => {
          const Icon = m.icon;
          const active = defaultMethod === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => handleSelect(m.id)}
              className={`rounded-xl p-gutter-lg border text-left flex items-start justify-between gap-gutter-md cursor-pointer ${
                active
                  ? "bg-light-secondary-container/40 border-ink"
                  : "bg-light-surface-container-low border-light-outline-variant"
              }`}
            >
              <div className="flex items-start gap-gutter-md">
                <span className="w-10 h-10 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </span>
                <div>
                  <p className="font-label text-label-lg text-light-on-surface">
                    {m.title}
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
                    {m.desc}
                  </p>
                </div>
              </div>
              {active ? (
                <CheckCircle2 className="w-5 h-5 text-ink shrink-0" />
              ) : null}
            </button>
          );
        })}
      </main>
    </MobileShell>
  );
}
