"use client";

import { useSearchParams } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

export function DeletionStatus() {
  const params = useSearchParams();
  if (params.get("status") !== "berhasil") return null;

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
