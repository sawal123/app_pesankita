"use client";

import { useSearchParams } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

export function DeletionStatus() {
  const params = useSearchParams();
  const status = params.get("status");

  if (status === "berhasil") {
    return (
      <div className="rounded-xl bg-success/10 border border-success/30 text-success px-gutter-md py-gutter-sm font-body text-body-sm flex items-start gap-2">
        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          Akun Anda sudah dihapus dan tidak bisa dipakai untuk masuk lagi.
          Terima kasih telah menggunakan Kita Pesan.
        </span>
      </div>
    );
  }

  if (status === "sebagian") {
    return (
      <div className="rounded-xl bg-brand-gold/15 border border-brand-gold/40 text-light-on-surface px-gutter-md py-gutter-sm font-body text-body-sm flex items-start gap-2">
        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          Data pribadi Anda sudah dihapus, tetapi penonaktifan login belum
          selesai. Jika akun masih bisa dipakai masuk, hubungi Pusat Bantuan.
        </span>
      </div>
    );
  }

  return null;
}
