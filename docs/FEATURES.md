### 3. `docs/FEATURES.md`

```markdown
# Daftar Fitur & Peta Rute Halaman

## Pembagian Fase Pengembangan

- **Fase 1 (MVP — Fokus Utama Saat Ini):** Alur inti pemesanan makanan dengan pembayaran COD/QRIS statis, verifikasi driver manual oleh admin, dan notifikasi WhatsApp.
- **Fase 2 (Pengembangan Lanjutan):** Sistem dompet/komisi driver, promo & voucher, manajemen multi-cabang penuh, ulasan, dan persiapan ekspansi layanan Ojek.

---

## A. Peran Pelanggan (Customer) — _Mobile-First_

| Rute                 | Nama Halaman         | Referensi Desain (`_design/`) | Fase   | Deskripsi Fitur                                                                                                        |
| :------------------- | :------------------- | :---------------------------- | :----- | :--------------------------------------------------------------------------------------------------------------------- |
| `/`                  | Beranda Utama        | `beranda_semua_warung_cabang` | Fase 1 | Pencarian menu/warung, kategori makanan, daftar warung/cabang terdekat & status buka/tutup.                            |
| `/warung/[slug]`     | Detail Warung & Menu | `daftar_cabang_menu_warung`   | Fase 1 | Info warung, pilihan cabang (jika ada), daftar menu per kategori, tombol tambah ke keranjang.                          |
| `/menu/[id]`         | Detail Menu          | `detail_menu`                 | Fase 1 | Foto menu, deskripsi, pilihan varian/level pedas, catatan khusus, tombol tambah ke keranjang.                          |
| `/checkout`          | Keranjang & Checkout | `keranjang_checkout`          | Fase 1 | Ringkasan item (1 order = 1 cabang warung), pilih titik antar di peta Leaflet, hitung ongkir otomatis, pilih COD/QRIS. |
| `/orders`            | Daftar Pesanan       | `pesanan_saya`                | Fase 1 | Tab pesanan aktif dan riwayat pesanan selesai/dibatalkan.                                                              |
| `/orders/[id]`       | Lacak Pesanan        | `lacak_pesanan`               | Fase 1 | Timeline status pesanan _realtime_, info driver & plat motor, tombol hubungi WA warung/driver.                         |
| `/profile`           | Profil Pengguna      | `profil_pengguna`             | Fase 1 | Edit profil, tombol pindah mode ke **Dashboard Warung** atau **Mode Driver** (jika terdaftar).                         |
| `/profile/addresses` | Alamat Tersimpan     | `profil_alamat_tersimpan`     | Fase 1 | Simpan beberapa koordinat alamat rumah/kantor beserta patokan lokasi.                                                  |
| `/profile/vouchers`  | Voucher & Promo      | `profil_voucher_promo_saya`   | Fase 2 | Daftar kode promo/diskon ongkir yang tersedia.                                                                         |
| `/profile/help`      | Pusat Bantuan        | `profil_pusat_bantuan`        | Fase 2 | FAQ dan form kirim tiket komplain pesanan.                                                                             |

## B. Peran Mitra Warung (Merchant) — _Mobile-First_

| Rute                        | Nama Halaman       | Referensi Desain (`_design/`)    | Fase   | Deskripsi Fitur                                                                                                    |
| :-------------------------- | :----------------- | :------------------------------- | :----- | :----------------------------------------------------------------------------------------------------------------- |
| `/merchant`                 | Pesanan Masuk      | `merchant_beranda_pesanan_masuk` | Fase 1 | Toggle status warung (**Buka / Tutup**), tab pesanan `Baru`, `Dimasak`, `Siap Diambil`, tombol Terima/Tolak order. |
| `/merchant/menus`           | Kelola Menu & Stok | `merchant_kelola_menu_stok`      | Fase 1 | Daftar menu warung dengan _switch_ cepat **Tersedia / Habis** (`is_available`).                                    |
| `/merchant/menus/new`       | Tambah Menu        | `merchant_tambah_menu_baru`      | Fase 1 | Form tambah menu baru beserta upload foto (terkompresi) dan harga.                                                 |
| `/merchant/menus/[id]/edit` | Edit Menu          | `merchant_edit_menu`             | Fase 1 | Ubah harga, deskripsi, foto, atau hapus menu.                                                                      |
| `/merchant/reports`         | Laporan Penjualan  | `merchant_laporan_penjualan`     | Fase 2 | Rekap omzet harian/mingguan dan menu terlaris.                                                                     |
| `/merchant/promos`          | Kelola Promo       | `merchant_kelola_promo`          | Fase 2 | Buat diskon khusus item atau paket warung.                                                                         |

## C. Peran Mitra Driver — _Mobile-First_

| Rute               | Nama Halaman        | Referensi Desain (`_design/`)                                       | Fase   | Deskripsi Fitur                                                                                                                    |
| :----------------- | :------------------ | :------------------------------------------------------------------ | :----- | :--------------------------------------------------------------------------------------------------------------------------------- |
| `/driver/register` | Pendaftaran Driver  | `driver_pendaftaran_data_diri`, `..._kendaraan`, `..._foto_dokumen` | Fase 1 | Wizard 3 langkah: (1) Data Diri, (2) Data & Plat Motor, (3) Upload 4 foto (KTP, SIM C, STNK, Selfie KTP).                          |
| `/driver/status`   | Status Pendaftaran  | `driver_status_pendaftaran`                                         | Fase 1 | Tampil otomatis jika status `pending` (menunggu) atau `rejected` (menampilkan alasan penolakan & form upload ulang).               |
| `/driver`          | Beranda Order Masuk | `driver_beranda_order_masuk`                                        | Fase 1 | Switch **Online / Offline**, daftar order siap diambil dalam radius aktif, tombol **Ambil Order**.                                 |
| `/driver/active`   | Pengantaran Aktif   | `driver_pengantaran_aktif`                                          | Fase 1 | Detail alamat warung & pelanggan, tombol buka rute Google Maps, tombol update status (`Tiba di Warung` -> `Diantar` -> `Selesai`). |
| `/driver/wallet`   | Pendapatan & Dompet | `driver_pendapatan_dompet`                                          | Fase 2 | Riwayat ongkir harian, saldo deposit komisi, dan riwayat transaksi dompet.                                                         |

## D. Peran Admin Pusat — _Desktop-First_

| Rute               | Nama Halaman               | Fase   | Deskripsi Fitur                                                                                                              |
| :----------------- | :------------------------- | :----- | :--------------------------------------------------------------------------------------------------------------------------- |
| `/admin`           | Ringkasan Operasional      | Fase 1 | 4 kartu KPI hari ini, daftar pesanan berjalan, dan pintasan antrean verifikasi driver.                                       |
| `/admin/orders`    | Manajemen Pesanan          | Fase 1 | Filter semua order, detail drawer, tombol chat WA 3 pihak, **tugaskan driver manual**, & batalkan order.                     |
| `/admin/drivers`   | Verifikasi & Kelola Driver | Fase 1 | Tab status driver, modal inspeksi 4 foto dokumen (zoom), tombol **Approve / Reject (+ alasan)**, & tambah driver manual.     |
| `/admin/merchants` | Kelola Mitra Warung        | Fase 1 | Daftarkan warung & cabang baru, atur koordinat peta warung, dan toggle aktif/nonaktif mitra.                                 |
| `/admin/settings`  | Pengaturan Tarif & Layanan | Fase 1 | Atur jarak dasar, tarif minimal, tarif per km, radius driver, % komisi, & toggle layanan (`food` aktif, `ride` coming soon). |
| `/admin/finance`   | Keuangan & Dompet Driver   | Fase 2 | Verifikasi top-up saldo deposit driver dan rekap potongan komisi.                                                            |
| `/admin/customers` | Data Pelanggan             | Fase 2 | Monitoring rasio order sukses vs batal dan fitur blokir akun order fiktif.                                                   |
```
