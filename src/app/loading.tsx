import { Loader2 } from "lucide-react";

export default function GlobalLoading() {
  return (
    <div className="min-h-dvh bg-light-surface flex flex-col items-center justify-center gap-3 px-6 text-center">
      <img
        src="/brand/kita-pesan-mark.svg"
        alt="Kita Pesan"
        className="w-12 h-12 rounded-full"
      />
      <div className="inline-flex items-center gap-2 text-sm text-light-on-surface-variant">
        <Loader2 className="w-4 h-4 animate-spin text-brand-gold" />
        <span>Memuat halaman...</span>
      </div>
    </div>
  );
}
