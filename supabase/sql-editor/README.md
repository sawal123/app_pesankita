# Paket untuk Supabase SQL Editor

Gunakan **0032_0040_paket_lengkap.sql** jika paket lokasi 0039–0040 berhenti
dengan pesan bahwa prasyarat 0032–0038 belum lengkap. Salin seluruh file ke query
baru lalu Run. Skema dasar aplikasi 0001–0031 tetap diperlukan; paket memeriksa
tabel dasar dan konflik penugasan driver sebelum mengubah skema.

Paket lengkap menggabungkan migrasi asli 0032–0040 secara berurutan dalam satu
transaksi. Tabel, kolom, indeks, dan constraint yang sudah ada dipertahankan;
fungsi, policy, dan trigger milik migrasi diperbarui ke definisi akhir. Perubahan
ini memungkinkan paket dipakai ketika sebagian migrasi sudah terpasang. File
migrasi asli tidak diubah. Jika ada error, seluruh transaksi dibatalkan.

Paket **0039_0040_perbaikan_lokasi_map.sql** yang lebih kecil hanya untuk database
yang sudah menerapkan prasyarat sampai 0038 dan belum menerapkan 0039–0040.
Paket ini memang menolak eksekusi ketika prasyarat belum lengkap.

SQL Editor tidak melakukan deploy Edge Functions/frontend/APK. Setelah SQL
berhasil, ikuti urutan rilis pada docs/PRODUCTION_HARDENING.md. Pengaturan domain
atau aktivasi Web Push browser tidak diwajibkan oleh paket ini.

Penerapan manual ini tidak otomatis menulis riwayat Supabase CLI. Jika nanti
menggunakan `supabase db push`, cocokkan status migrasi manual yang sudah berhasil
melalui mekanisme `supabase migration repair` terlebih dahulu; jangan menjalankan
ulang file migrasi asli yang tidak idempoten tanpa memeriksa riwayatnya.
