import Link from "next/link";
import {
  Store,
  Download,
  Utensils,
  Bike,
  Search,
  QrCode,
  Smartphone,
} from "lucide-react";
import { MENUS } from "@/lib/mock-data";
import { formatIDR } from "@/lib/utils/format";

export default function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      {/* Top Site Navigation */}
      <header className="border-b border-light-outline-variant bg-light-surface sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-gutter-xl py-gutter-lg flex items-center justify-between gap-gutter-lg">
          <Link href="/landing" className="flex items-center gap-gutter-sm">
            <img
              src="/brand/kita-pesan-mark.svg"
              alt=""
              className="w-10 h-10 rounded-full"
            />
            <span className="font-headline text-headline-md text-light-on-surface">
              Kita Pesan
            </span>
          </Link>

          <nav
            aria-label="Navigasi situs"
            className="hidden md:flex items-center gap-gutter-xl"
          >
            <a
              href="#ekosistem"
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface"
            >
              Ekosistem
            </a>
            <a
              href="#menu-populer"
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface"
            >
              Menu Populer
            </a>
            <a
              href="#cara-kerja"
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface"
            >
              Cara Kerja
            </a>
            <Link
              href="/driver/register"
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface"
            >
              Gabung Mitra
            </Link>
          </nav>

          <div className="flex items-center gap-gutter-md">
            <Link
              href="/login"
              className="hidden sm:inline-flex font-label text-label-md text-light-on-surface hover:underline"
            >
              Masuk
            </Link>
            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-full bg-brand-gold text-on-brand-gold px-gutter-lg py-gutter-sm font-label text-label-md"
            >
              Buka Aplikasi
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="max-w-6xl mx-auto px-gutter-xl py-section">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-center">
            <div className="lg:col-span-6 flex flex-col gap-gutter-lg items-start">
              <span className="inline-flex items-center gap-gutter-xs rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-xs font-label text-label-md text-light-on-surface">
                <Store className="w-4 h-4 text-light-primary" />
                120+ Warung &amp; Cabang Terdekat
              </span>

              <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-light-on-surface text-balance">
                Pesan Makanan Hangat dari Cabang Terdekat Anda
              </h1>

              <p className="font-body text-body-lg text-light-on-surface-variant max-w-prose text-pretty">
                Kita Pesan menghubungkan pembeli dengan ratusan warung dan restoran
                multi-cabang. Pilih cabang terdekat, pantau kurir langsung, dan
                nikmati promo harian tanpa ribet.
              </p>

              <div className="flex flex-wrap items-center gap-gutter-md pt-gutter-xs">
                <Link
                  href="/"
                  className="inline-flex items-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-gutter-md font-label text-label-lg"
                >
                  <Download className="w-4 h-4" />
                  <span>Pesan Sekarang</span>
                </Link>
                <Link
                  href="/driver/register"
                  className="inline-flex items-center gap-gutter-sm rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface px-gutter-xl py-gutter-md font-label text-label-lg"
                >
                  <span>Daftar Jadi Mitra</span>
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-gutter-lg pt-gutter-md border-t border-light-outline-variant w-full">
                <div className="flex flex-col">
                  <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                    120+
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Cabang Aktif
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                    15 mnt
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Rata-rata Tiba
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                    4.9
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Rating Pengguna
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative rounded-xl overflow-hidden bg-ink">
                <img
                  src="https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=1000&q=80"
                  alt="Hidangan hangat khas warung dan restoran Kita Pesan"
                  className="w-full h-96 object-cover opacity-90"
                />
                <div className="absolute bottom-gutter-lg left-gutter-lg right-gutter-lg rounded-xl bg-light-surface-container-lowest p-gutter-lg flex items-center justify-between gap-gutter-md">
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <img
                      src="https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=300&q=80"
                      alt="Ayam Bakar Madu"
                      className="w-14 h-14 rounded-md object-cover shrink-0"
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="font-headline text-title-md text-light-on-surface truncate">
                        Warung Nusantara • Kemang
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                        1,2 km • Estimasi 15 mnt
                      </span>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-gutter-xs font-label text-label-sm">
                    Diskon 30%
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Ecosystem Roles */}
        <section id="ekosistem" className="bg-light-surface-container-low py-section">
          <div className="max-w-6xl mx-auto px-gutter-xl flex flex-col gap-gutter-xl">
            <div className="flex flex-col gap-gutter-xs max-w-2xl">
              <h2 className="font-headline text-headline-lg text-light-on-surface">
                Satu Platform untuk Pembeli, Driver, dan Warung
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Dirancang agar setiap pesanan dari warung sampai ke tangan
                pembeli dengan cepat dan transparan.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg items-stretch">
              <Link
                href="/"
                className="rounded-xl bg-light-surface-container-lowest p-gutter-xl flex flex-col gap-gutter-md h-full border border-light-outline-variant hover:border-ink transition-colors"
              >
                <span className="w-12 h-12 rounded-full bg-brand-gold text-on-brand-gold inline-flex items-center justify-center">
                  <Utensils className="w-5 h-5" />
                </span>
                <h3 className="font-headline text-headline-md text-light-on-surface">
                  Untuk Pembeli
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  Lihat semua warung beserta cabangnya, temukan menu acak
                  harian, pakai voucher hemat, dan lacak kurir secara langsung.
                </p>
              </Link>

              <Link
                href="/driver"
                className="rounded-xl bg-light-surface-container-lowest p-gutter-xl flex flex-col gap-gutter-md h-full border border-light-outline-variant hover:border-ink transition-colors"
              >
                <span className="w-12 h-12 rounded-full bg-ink text-on-ink inline-flex items-center justify-center">
                  <Bike className="w-5 h-5" />
                </span>
                <h3 className="font-headline text-headline-md text-light-on-surface">
                  Untuk Driver
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  Terima orderan dari cabang terdekat, ikuti rute pengantaran
                  yang jelas, dan tarik pendapatan harian langsung ke dompet.
                </p>
              </Link>

              <Link
                href="/merchant"
                className="rounded-xl bg-light-surface-container-lowest p-gutter-xl flex flex-col gap-gutter-md h-full border border-light-outline-variant hover:border-ink transition-colors"
              >
                <span className="w-12 h-12 rounded-full bg-brand-gold text-on-brand-gold inline-flex items-center justify-center">
                  <Store className="w-5 h-5" />
                </span>
                <h3 className="font-headline text-headline-md text-light-on-surface">
                  Untuk Pemilik Warung
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  Kelola menu dan stok dengan mudah, buat promo menarik, proses
                  orderan masuk, dan pantau laporan penjualan per tanggal.
                </p>
              </Link>
            </div>
          </div>
        </section>

        {/* Popular Menu Showcase */}
        <section
          id="menu-populer"
          className="max-w-6xl mx-auto px-gutter-xl py-section flex flex-col gap-gutter-xl"
        >
          <div className="flex flex-wrap items-end justify-between gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-lg text-light-on-surface">
                Menu Favorit Pilihan Pelanggan
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Disiapkan hangat oleh mitra warung dan restoran terverifikasi.
              </p>
            </div>
            <Link
              href="/"
              className="font-label text-label-lg text-light-primary hover:underline"
            >
              Jelajahi di Aplikasi
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-lg">
            {MENUS.map((item) => (
              <Link
                key={item.id}
                href={`/menu?id=${item.id}`}
                className="rounded-xl bg-light-surface-container-low p-gutter-md flex flex-col gap-gutter-md hover:bg-light-surface-container transition-colors"
              >
                <img
                  src={item.image}
                  alt={item.name}
                  className="w-full h-44 rounded-md object-cover"
                />
                <div className="flex flex-col gap-gutter-xs">
                  <h3 className="font-headline text-title-md text-light-on-surface">
                    {item.name}
                  </h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    {item.warungName} • {item.branchName}
                  </p>
                  <span className="font-label text-label-lg text-light-on-surface tabular-nums pt-gutter-xs">
                    {formatIDR(item.price)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* How It Works */}
        <section
          id="cara-kerja"
          className="max-w-6xl mx-auto px-gutter-xl pb-section flex flex-col gap-gutter-xl"
        >
          <h2 className="font-headline text-headline-lg text-light-on-surface">
            Semudah Tiga Langkah
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
            <div className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-sm">
              <Search className="w-6 h-6 text-light-primary" />
              <h3 className="font-headline text-title-md text-light-on-surface">
                Pilih Warung &amp; Cabang
              </h3>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Temukan hidangan favorit dan pilih cabang terdekat untuk ongkir
                paling hemat.
              </p>
            </div>
            <div className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-sm">
              <QrCode className="w-6 h-6 text-light-primary" />
              <h3 className="font-headline text-title-md text-light-on-surface">
                Bayar &amp; Pakai Promo
              </h3>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Gunakan voucher cabang dan bayar instan lewat QRIS atau Tunai COD.
              </p>
            </div>
            <div className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-sm">
              <Bike className="w-6 h-6 text-light-primary" />
              <h3 className="font-headline text-title-md text-light-on-surface">
                Lacak Kurir Langsung
              </h3>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Pantau posisi driver dari dapur warung hingga tiba di depan
                pintu rumah Anda.
              </p>
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="max-w-6xl mx-auto px-gutter-xl pb-section">
          <div className="rounded-xl bg-ink text-on-ink p-gutter-xl md:p-section flex flex-col md:flex-row items-start md:items-center justify-between gap-gutter-xl">
            <div className="flex flex-col gap-gutter-sm max-w-xl">
              <h2 className="font-headline text-headline-lg text-on-ink">
                Siap Memesan atau Bergabung Bersama Kita Pesan?
              </h2>
              <p className="font-body text-body-md text-on-ink/80">
                Akses aplikasi web PWA atau masuk ke panel admin &amp; mitra.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-gutter-md shrink-0">
              <Link
                href="/"
                className="inline-flex items-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-gutter-md font-label text-label-lg"
              >
                <Smartphone className="w-4 h-4" />
                <span>Aplikasi Pelanggan</span>
              </Link>
              <Link
                href="/admin"
                className="inline-flex items-center gap-gutter-sm rounded-full bg-dark-surface-container-high text-on-ink px-gutter-xl py-gutter-md font-label text-label-lg"
              >
                <span>Panel Admin</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-light-outline-variant bg-light-surface-container-low">
        <div className="max-w-6xl mx-auto px-gutter-xl py-gutter-xl flex flex-col sm:flex-row items-center justify-between gap-gutter-md">
          <span className="font-body text-body-sm text-light-on-surface-variant">
            © 2026 Kita Pesan Indonesia. Semua hak dilindungi.
          </span>
          <div className="flex items-center gap-gutter-lg">
            <Link
              href="/profile/help"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-on-surface"
            >
              Pusat Bantuan
            </Link>
            <Link
              href="/login"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-on-surface"
            >
              Masuk Akun
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
