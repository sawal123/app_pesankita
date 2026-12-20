import React, { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft, ShieldAlert, Trash2, CheckCircle2 } from "lucide-react";
import { DeletionStatus } from "@/components/customer/DeletionStatus";

export const metadata = {
  title: "Hapus Akun — Kita Pesan",
  description:
    "Cara menghapus akun Kita Pesan beserta data pribadi Anda, sesuai kebijakan Google Play.",
};

export default function AccountDeletionInfoPage() {
  return (
    <div className="min-h-screen bg-light-background text-light-on-surface">
      <div className="max-w-md mx-auto min-h-screen flex flex-col">
        <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center gap-gutter-md sticky top-0 bg-light-surface z-10">
          <Link
            href="/"
            aria-label="Kembali"
            className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="font-headline text-headline-md">Hapus Akun</h1>
        </header>

        <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl pb-12">
          <Suspense fallback={null}>
            <DeletionStatus />
          </Suspense>

          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md">
              Hapus akun langsung dari aplikasi
            </h2>
            <ol className="font-body text-body-md text-light-on-surface-variant list-decimal pl-5 flex flex-col gap-2">
              <li>Masuk ke akun Anda di Kita Pesan.</li>
              <li>
                Buka menu <span className="font-label text-light-on-surface">Profil</span>.
              </li>
              <li>Pilih bagian “Hapus Akun” lalu tekan “Hapus Akun Saya”.</li>
              <li>
                Centang pernyataan, lalu konfirmasi. Akun langsung dinonaktifkan.
              </li>
            </ol>
            <Link
              href="/profile"
              className="self-start rounded-full bg-brand-gold text-on-brand-gold px-gutter-lg py-2.5 font-label text-label-md"
            >
              Buka Profil
            </Link>
          </section>

          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md">Data yang dihapus</h2>
            <ul className="font-body text-body-md text-light-on-surface-variant list-disc pl-5 flex flex-col gap-1">
              <li>Nama, nomor HP, dan email akun (disamarkan/dinonaktifkan)</li>
              <li>Alamat tersimpan beserta patokan lokasi</li>
              <li>Tiket bantuan yang pernah Anda kirim</li>
              <li>Dokumen driver (KTP, SIM, STNK, selfie) bila terdaftar</li>
            </ul>
          </section>

          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md">
              Data yang tetap disimpan
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Riwayat pesanan dan catatan pembayaran tetap disimpan tanpa
              identitas pribadi. Data ini diperlukan untuk pembukuan, sengketa
              transaksi, dan kewajiban hukum. Alamat pengantaran pada riwayat
              pesanan diubah menjadi “Alamat dihapus”.
            </p>
          </section>

          <section className="rounded-xl border border-light-error/40 bg-light-error-container/30 p-gutter-md flex items-start gap-gutter-sm">
            <ShieldAlert className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Akun tidak dapat dihapus jika masih ada pesanan aktif. Selesaikan
              atau batalkan semua pesanan lebih dulu, lalu ulangi prosesnya.
              Bagi driver, saldo deposit juga harus ditarik dan tidak ada
              pengajuan top-up yang menunggu verifikasi admin.
            </p>
          </section>

          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md">
              Butuh bantuan penghapusan?
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Jika tidak bisa masuk ke akun, hubungi kami melalui halaman
              Bantuan agar permintaan penghapusan diproses manual.
            </p>
            <Link
              href="/profile/help"
              className="self-start inline-flex items-center gap-2 rounded-full border border-light-outline-variant px-gutter-lg py-2.5 font-label text-label-md text-light-on-surface"
            >
              <CheckCircle2 className="w-4 h-4 text-success" />
              Buka Pusat Bantuan
            </Link>
          </section>

          <section className="flex items-center gap-2 font-body text-body-sm text-light-on-surface-variant">
            <Trash2 className="w-4 h-4" />
            <span>Permintaan diproses maksimal 7 hari kerja.</span>
          </section>
        </main>
      </div>
    </div>
  );
}
