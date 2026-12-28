import Link from "next/link";
import { MapPin } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";

export default function SplashPage() {
  return (
    <MobileShell className="px-page-margin py-gutter-xl justify-between items-center">
      {/* Top Pill Badge */}
      <header className="pt-gutter-md flex justify-center">
        <span className="inline-flex items-center gap-gutter-xs rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-xs font-label text-label-sm text-light-on-surface-variant">
          <MapPin className="w-3.5 h-3.5 text-light-primary" />
          Banyak Cabang • Pengantaran Cepat
        </span>
      </header>

      {/* Center Brand Mark & Tagline */}
      <main className="flex flex-col items-center text-center gap-gutter-xl my-auto">
        <div className="relative flex items-center justify-center">
          <div className="w-28 h-28 rounded-full bg-light-secondary-container/60 flex items-center justify-center">
            <img
              src="/brand/kita-pesan-mark.svg"
              alt="Kita Pesan"
              className="w-20 h-20 rounded-full"
            />
          </div>
        </div>

        <div className="flex flex-col items-center gap-gutter-sm">
          <h1 className="font-headline text-display-lg-mobile text-light-on-surface">
            Kita Pesan
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant max-w-xs text-pretty">
            Pesan hidangan hangat dari warung dan restoran favorit langsung ke
            pintu rumahmu.
          </p>
        </div>

        {/* Loading Indicator */}
        <div className="w-48 flex flex-col items-center gap-gutter-sm pt-gutter-sm">
          <div className="w-full h-1.5 rounded-full bg-light-surface-container overflow-hidden">
            <div className="w-2/3 h-full rounded-full bg-brand-gold" />
          </div>
          <span className="font-label text-label-sm text-light-on-surface-variant">
            Menyiapkan cabang terdekat...
          </span>
        </div>

        <Link
          href="/food"
          className="inline-flex items-center justify-center rounded-full bg-ink text-on-ink px-gutter-xl py-gutter-md font-label text-label-md"
        >
          Lanjut ke Beranda
        </Link>
      </main>

      {/* Bottom App Version */}
      <footer className="pb-gutter-sm flex flex-col items-center gap-gutter-xs text-center">
        <span className="font-label text-label-sm text-light-on-surface">
          Warung &amp; Restoran Terpercaya
        </span>
        <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
          v2.4.0
        </span>
      </footer>
    </MobileShell>
  );
}
