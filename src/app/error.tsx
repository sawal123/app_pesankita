"use client";

import React, { useEffect } from "react";
import { RefreshCw, Home, AlertTriangle } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("AppError boundary caught:", error);

    // Jika error karena chunk/module gagal dimuat saat pindah halaman, otomatis reload sekali
    const msg = error?.message || "";
    const isChunkError =
      msg.includes("ChunkLoadError") ||
      msg.includes("Loading chunk") ||
      msg.includes("Failed to fetch dynamically imported module") ||
      msg.includes("Importing a module script failed");

    if (isChunkError && typeof window !== "undefined") {
      try {
        const lastReload = Number(
          window.sessionStorage.getItem("kp_last_chunk_reload") || "0"
        );
        if (Date.now() - lastReload > 10000) {
          window.sessionStorage.setItem(
            "kp_last_chunk_reload",
            String(Date.now())
          );
          window.location.reload();
        }
      } catch {
        // ignore storage error
      }
    }
  }, [error]);

  return (
    <div className="min-h-dvh bg-light-surface flex items-center justify-center px-6">
      <div className="w-full max-w-sm rounded-2xl bg-light-surface-container-low border border-light-outline-variant p-6 flex flex-col items-center text-center gap-4">
        <span className="w-12 h-12 rounded-full bg-brand-gold/20 text-ink flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </span>
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-title-md text-light-on-surface">
            Halaman Gagal Dimuat
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Terjadi gangguan sementara saat berpindah halaman. Ketuk tombol di
            bawah untuk memuat ulang.
          </p>
        </div>

        <div className="flex flex-col gap-2 w-full">
          <button
            type="button"
            onClick={() => {
              reset();
              if (typeof window !== "undefined") {
                window.location.reload();
              }
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-brand-gold text-on-brand-gold py-2.5 font-label text-label-md cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Muat Ulang Halaman</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.location.href = "/food/";
              }
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface py-2.5 font-label text-label-md cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Kembali ke Beranda</span>
          </button>
        </div>
      </div>
    </div>
  );
}
