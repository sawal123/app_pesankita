"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Capacitor } from "@capacitor/core";
import {
  Store,
  Download,
  Utensils,
  Bike,
  Search,
  QrCode,
  Smartphone,
  ShieldCheck,
  Zap,
  MapPin,
  Clock,
  CheckCircle2,
  ArrowRight,
  Loader2,
} from "lucide-react";

export default function LandingPage() {
  const router = useRouter();
  const [isNativeApp, setIsNativeApp] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      setIsNativeApp(true);
      router.replace("/food");
    }
  }, [router]);

  // Saat dibuka dari APK Android (Capacitor), langsung arahkan ke beranda Food
  if (isNativeApp) {
    return (
      <div className="min-h-screen bg-light-surface flex flex-col items-center justify-center gap-4 px-6 text-center">
        <img
          src="/brand/kita-pesan-mark.svg"
          alt="Kita Pesan"
          className="w-16 h-16 rounded-full"
        />
        <div className="inline-flex items-center gap-2 text-sm text-light-on-surface-variant">
          <Loader2 className="w-4 h-4 animate-spin text-brand-gold" />
          <span>Membuka aplikasi Kita Pesan...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      {/* Top Navigation */}
      <header className="border-b border-light-outline-variant bg-light-surface/95 backdrop-blur-sm sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-4 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src="/brand/kita-pesan-mark.svg"
              alt="Kita Pesan"
              className="w-10 h-10 rounded-full"
            />
            <div className="flex flex-col">
              <span className="font-headline text-headline-md text-light-on-surface leading-tight">
                Kita Pesan
              </span>
              <span className="font-body text-[11px] text-light-on-surface-variant leading-tight">
                Pesan Antar Makanan Lokal
              </span>
            </div>
          </Link>

          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-7"
          >
            <a
              href="#keunggulan"
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface transition-colors"
            >
              Keunggulan
            </a>
            <a
              href="#ekosistem"
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface transition-colors"
            >
              Ekosistem
            </a>
            <a
              href="#cara-kerja"
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface transition-colors"
            >
              Cara Kerja
            </a>
            <Link
              href="/driver/register"
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface transition-colors"
            >
              Daftar Driver
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="hidden sm:inline-flex font-label text-label-md text-light-on-surface hover:underline px-2 py-1"
            >
              Masuk
            </Link>
            <a
              href="#unduh-apk"
              className="inline-flex items-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold px-4 sm:px-5 py-2.5 font-label text-label-md shadow-xs hover:opacity-95 transition-opacity"
            >
              <Download className="w-4 h-4" />
              <span>Unduh APK</span>
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="max-w-6xl mx-auto px-5 sm:px-8 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 flex flex-col gap-5 items-start">
              <span className="inline-flex items-center gap-2 rounded-full bg-brand-gold/20 border border-brand-gold/40 px-3.5 py-1.5 font-label text-label-sm text-light-on-surface">
                <Smartphone className="w-4 h-4 text-ink" />
                Tersedia di Aplikasi Android (APK)
              </span>

              <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-light-on-surface text-balance leading-tight">
                Pesan Makanan Hangat dari Warung Lokal Terdekat Anda
              </h1>

              <p className="font-body text-body-lg text-light-on-surface-variant max-w-prose text-pretty">
                Kita Pesan menghubungkan warga dengan warung kuliner favorit di
                sekitar Anda melalui aplikasi Android yang ringan, cepat, dan
                ongkir bersahabat. Satu aplikasi untuk Pembeli, Mitra Warung,
                dan Mitra Driver.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href="#unduh-apk"
                  className="inline-flex items-center gap-2 rounded-full bg-ink text-brand-gold px-6 py-3.5 font-label text-label-lg shadow-sm hover:opacity-95 transition-opacity"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh Aplikasi Android</span>
                </a>
                <Link
                  href="/driver/register"
                  className="inline-flex items-center gap-2 rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface px-6 py-3.5 font-label text-label-lg hover:border-ink transition-colors"
                >
                  <span>Gabung Mitra Driver</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-6 pt-5 border-t border-light-outline-variant w-full">
                <div className="flex flex-col">
                  <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                    COD &amp; QRIS
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Bayar fleksibel
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                    Real-Time
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Lacak kurir langsung
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                    Lokal
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Dukung UMKM sekitar
                  </span>
                </div>
              </div>
            </div>

            {/* Visual Showcase */}
            <div className="lg:col-span-6">
              <div className="relative rounded-2xl overflow-hidden bg-ink shadow-xl border border-light-outline-variant">
                <img
                  src="https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=1000&q=80"
                  alt="Hidangan hangat khas warung lokal Kita Pesan"
                  className="w-full h-[380px] sm:h-[420px] object-cover opacity-85"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-ink/90 via-ink/20 to-transparent" />

                {/* Floating Live Card */}
                <div className="absolute bottom-5 left-5 right-5 rounded-2xl bg-light-surface-container-lowest/95 backdrop-blur-sm p-4 flex items-center justify-between gap-4 shadow-lg">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-brand-gold text-on-brand-gold flex items-center justify-center shrink-0">
                      <Bike className="w-6 h-6" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-headline text-title-md text-light-on-surface truncate">
                        Pengantaran Cepat &amp; Terpantau
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                        Order diproses warung &amp; langsung diantar kurir lokal
                      </span>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-success/15 text-success px-3 py-1 font-label text-label-sm">
                    Aktif 24/7
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Keunggulan Utama */}
        <section
          id="keunggulan"
          className="border-y border-light-outline-variant bg-light-surface-container-low py-16"
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8 flex flex-col gap-10">
            <div className="flex flex-col gap-2 max-w-2xl">
              <span className="font-label text-label-sm uppercase tracking-wider text-light-primary">
                Kenapa Kita Pesan?
              </span>
              <h2 className="font-headline text-headline-lg text-light-on-surface">
                Dirancang Khusus untuk Kebutuhan Kuliner Lokal
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Bukan sekadar pesan antar — kami membangun ekosistem yang adil
                untuk pembeli, warung, dan mitra kurir di daerah Anda.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant p-6 flex flex-col gap-3">
                <span className="w-11 h-11 rounded-xl bg-brand-gold/20 text-ink inline-flex items-center justify-center">
                  <MapPin className="w-5 h-5" />
                </span>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  Ongkir Jelas &amp; Hemat
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Tarif dihitung otomatis berdasarkan jarak riil dari cabang
                  warung terdekat tanpa biaya tersembunyi.
                </p>
              </div>

              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant p-6 flex flex-col gap-3">
                <span className="w-11 h-11 rounded-xl bg-brand-gold/20 text-ink inline-flex items-center justify-center">
                  <Zap className="w-5 h-5" />
                </span>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  Notifikasi &amp; Alarm Instan
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Warung dan kurir langsung menerima notifikasi real-time di
                  aplikasi Android sehingga pesanan cepat diproses.
                </p>
              </div>

              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant p-6 flex flex-col gap-3">
                <span className="w-11 h-11 rounded-xl bg-brand-gold/20 text-ink inline-flex items-center justify-center">
                  <QrCode className="w-5 h-5" />
                </span>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  Bayar COD atau QRIS
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Bebas pilih bayar tunai saat makanan sampai (COD) atau scan
                  QRIS dengan cepat dan aman.
                </p>
              </div>

              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant p-6 flex flex-col gap-3">
                <span className="w-11 h-11 rounded-xl bg-brand-gold/20 text-ink inline-flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </span>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  Mitra Terverifikasi
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Setiap mitra warung dan driver melewati verifikasi admin agar
                  transaksi aman dan terpercaya.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Ekosistem 3 Peran dalam 1 APK */}
        <section id="ekosistem" className="max-w-6xl mx-auto px-5 sm:px-8 py-16">
          <div className="flex flex-col gap-10">
            <div className="flex flex-col gap-2 max-w-2xl">
              <span className="font-label text-label-sm uppercase tracking-wider text-light-primary">
                Ekosistem Kita Pesan
              </span>
              <h2 className="font-headline text-headline-lg text-light-on-surface">
                Satu Aplikasi Android untuk Semua Kebutuhan
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Seluruh pengalaman pemesanan makanan, kelola warung, hingga
                terima order kurir tersedia nyaman di dalam aplikasi Android
                Kita Pesan.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
              <div className="rounded-2xl bg-light-surface-container-low p-6 flex flex-col justify-between gap-5 border border-light-outline-variant">
                <div className="flex flex-col gap-3">
                  <span className="w-12 h-12 rounded-2xl bg-brand-gold text-on-brand-gold inline-flex items-center justify-center">
                    <Utensils className="w-6 h-6" />
                  </span>
                  <h3 className="font-headline text-headline-md text-light-on-surface">
                    Untuk Pembeli
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Jelajahi warung terdekat, pakai promo harian, pesan dalam
                    hitungan detik, dan pantau posisi kurir langsung di peta.
                  </p>
                </div>
                <ul className="flex flex-col gap-2 text-body-sm text-light-on-surface">
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    Pilihan warung &amp; cabang sekitar Anda
                  </li>
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    Simpan banyak alamat pengantaran
                  </li>
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    Tersedia di Aplikasi Android (APK)
                  </li>
                </ul>
              </div>

              <div className="rounded-2xl bg-light-surface-container-low p-6 flex flex-col justify-between gap-5 border border-light-outline-variant">
                <div className="flex flex-col gap-3">
                  <span className="w-12 h-12 rounded-2xl bg-ink text-brand-gold inline-flex items-center justify-center">
                    <Store className="w-6 h-6" />
                  </span>
                  <h3 className="font-headline text-headline-md text-light-on-surface">
                    Untuk Mitra Warung
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Atur menu &amp; stok, buka-tutup warung satu sentuhan, cetak
                    struk printer thermal 58mm/80mm, dan pantau laporan omzet.
                  </p>
                </div>
                <ul className="flex flex-col gap-2 text-body-sm text-light-on-surface">
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    Kelola multi-cabang &amp; promo warung
                  </li>
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    Rekap terjual per menu &amp; laporan harian
                  </li>
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    Tersedia di Aplikasi Android (APK)
                  </li>
                </ul>
              </div>

              <div className="rounded-2xl bg-light-surface-container-low p-6 flex flex-col justify-between gap-5 border border-light-outline-variant">
                <div className="flex flex-col gap-3">
                  <span className="w-12 h-12 rounded-2xl bg-brand-gold text-on-brand-gold inline-flex items-center justify-center">
                    <Bike className="w-6 h-6" />
                  </span>
                  <h3 className="font-headline text-headline-md text-light-on-surface">
                    Untuk Mitra Driver
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Sistem antrean order bergilir yang adil, notifikasi alarm
                    order masuk, top-up saldo instan, dan penarikan dana mudah.
                  </p>
                </div>
                <ul className="flex flex-col gap-2 text-body-sm text-light-on-surface">
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    Antrean order merata antar driver
                  </li>
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    Top-up saldo cepat via QRIS / GoPay
                  </li>
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                    Tarik dana ke Bank &amp; E-Wallet
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Cara Kerja */}
        <section
          id="cara-kerja"
          className="border-t border-light-outline-variant bg-light-surface-container-low py-16"
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8 flex flex-col gap-10">
            <div className="flex flex-col gap-2">
              <span className="font-label text-label-sm uppercase tracking-wider text-light-primary">
                Cara Kerja
              </span>
              <h2 className="font-headline text-headline-lg text-light-on-surface">
                Pesan Makanan Semudah Tiga Langkah
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant p-6 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-full bg-ink text-brand-gold font-headline text-title-md inline-flex items-center justify-center">
                    1
                  </span>
                  <Search className="w-5 h-5 text-light-on-surface-variant" />
                </div>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  Pilih Warung &amp; Menu Favorit
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Buka aplikasi Android Kita Pesan, temukan warung terdekat dari
                  lokasi Anda, lalu masukkan menu ke keranjang.
                </p>
              </div>

              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant p-6 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-full bg-ink text-brand-gold font-headline text-title-md inline-flex items-center justify-center">
                    2
                  </span>
                  <QrCode className="w-5 h-5 text-light-on-surface-variant" />
                </div>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  Konfirmasi &amp; Pilih Pembayaran
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Tentukan titik alamat di peta, pakai promo warung yang
                  tersedia, lalu pilih bayar Tunai (COD) atau QRIS.
                </p>
              </div>

              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant p-6 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-full bg-ink text-brand-gold font-headline text-title-md inline-flex items-center justify-center">
                    3
                  </span>
                  <Clock className="w-5 h-5 text-light-on-surface-variant" />
                </div>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  Pantau Kurir Sampai Depan Rumah
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Warung memasak pesanan Anda, kurir menjemput, dan Anda bisa
                  memantau pengantaran secara langsung hingga tiba.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Download APK & Mitra CTA */}
        <section
          id="unduh-apk"
          className="max-w-6xl mx-auto px-5 sm:px-8 py-16"
        >
          <div className="rounded-3xl bg-ink text-on-ink p-8 sm:p-12 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
            <div className="flex flex-col gap-3 max-w-xl">
              <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-brand-gold/20 text-brand-gold px-3 py-1 font-label text-label-sm">
                <Smartphone className="w-3.5 h-3.5" />
                Aplikasi Resmi Kita Pesan
              </span>
              <h2 className="font-headline text-headline-lg text-on-ink">
                Mulai Gunakan Kita Pesan di HP Android Anda
              </h2>
              <p className="font-body text-body-md text-on-ink/80">
                Pasang aplikasi Android Kita Pesan untuk menikmati layanan pesan
                antar makanan, kelola mitra warung, atau mulai menerima orderan
                sebagai mitra driver.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 shrink-0 w-full lg:w-auto">
              <Link
                href="/driver/register"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-brand-gold text-on-brand-gold px-6 py-3.5 font-label text-label-lg hover:opacity-95 transition-opacity"
              >
                <Bike className="w-4 h-4" />
                <span>Daftar Mitra Driver</span>
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-dark-surface-container-high text-on-ink px-6 py-3.5 font-label text-label-lg hover:opacity-95 transition-opacity"
              >
                <span>Masuk Akun / Admin</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-light-outline-variant bg-light-surface-container-low">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <img
              src="/brand/kita-pesan-mark.svg"
              alt="Kita Pesan"
              className="w-7 h-7 rounded-full"
            />
            <span className="font-body text-body-sm text-light-on-surface-variant">
              © {new Date().getFullYear()} Kita Pesan Indonesia. Semua hak
              dilindungi.
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-5">
            <Link
              href="/driver/register"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-on-surface"
            >
              Daftar Driver
            </Link>
            <Link
              href="/hapus-akun"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-on-surface"
            >
              Hapus Akun
            </Link>
            <Link
              href="/login"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-on-surface"
            >
              Masuk
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
