<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# AGENTS.md — Panduan Utama Pengembangan Aplikasi

## 1. Ringkasan Proyek

Aplikasi layanan pengantar makanan lokal (_local food delivery_) berbasis web/PWA yang ditujukan untuk area pinggiran kota. Sistem ini dibangun menggunakan **Next.js (App Router)**, **Tailwind CSS**, dan **Supabase**, dengan arsitektur yang dirancang siap dikembangkan ke layanan **ojek / antar-jemput (_ride-hailing_)** dan dibungkus menjadi **APK Android menggunakan Capacitor** di fase berikutnya.

## 2. Sumber Kebenaran (Source of Truth)

Sebelum menulis, mengubah, atau menghapus kode apa pun, AI agent **WAJIB** membaca dokumen referensi yang relevan di folder `docs/`:

- **`docs/ARCHITECTURE.md`**: _Tech stack_, konvensi folder, aturan keamanan, dan batasan kompatibilitas Capacitor.
- **`docs/FEATURES.md`**: Daftar fitur per peran (_Customer, Merchant, Driver, Admin_), rute halaman, dan prioritas Fase 1 (MVP) vs Fase 2.
- **`docs/SCHEMA.md`**: Skema tabel database Supabase, relasi (ERD), dan kebijakan akses (_Row Level Security_).
- **`docs/FLOW.md`**: Alur status pesanan (_state machine_), rumus ongkir, alur pendaftaran driver, dan integrasi WhatsApp Gateway.
- **`_design/`**: Referensi tampilan HTML/Tailwind dari Google Stitch. Gunakan struktur visual dan kelas Tailwind dari folder ini saat mengonversi halaman ke komponen React/Next.js.

## 3. Aturan Teknis Kritis (WAJIB DIPATUHI)

1. **Capacitor-Ready Architecture (Dilarang Pakai Next.js Server Backend):**
   - Jangan gunakan Next.js API Routes (`app/api/*`) atau Server Actions untuk logika bisnis atau pemanggilan API rahasia.
   - Seluruh logika sensitif (pembuatan order, validasi harga, klaim order oleh driver, pemotongan saldo) wajib ditaruh di **PostgreSQL Functions (RPC)** di Supabase.
   - Seluruh integrasi pihak ketiga ber-API Key (WhatsApp Gateway, Webhook Payment) wajib ditaruh di **Supabase Edge Functions**.
   - Tujuannya agar proyek Next.js dapat di-build sebagai _static export_ (`output: 'export'`) saat dibungkus menjadi APK Android dengan Capacitor nanti.
2. **Database & Migrasi:**
   - Jangan pernah mengubah file migrasi SQL lama yang sudah dibuat di `supabase/migrations/`. Selalu buat file migrasi baru untuk setiap perubahan skema.
   - Pastikan semua tabel memiliki kebijakan **Row Level Security (RLS)** yang aktif.
3. **UI/UX & Standar Antarmuka:**
   - Gunakan bahasa Indonesia yang natural dan ramah pengguna lokal untuk seluruh teks UI.
   - Halaman **Customer, Merchant, dan Driver** wajib dirancang _mobile-first_ (`max-w-md mx-auto` pada layar besar agar tetap proporsional).
   - Halaman **Admin (`/admin/*`)** dirancang _desktop-first_ menggunakan layout sidebar + tabel data.
   - Kompres semua gambar unggahan pengguna di sisi klien (_browser_) hingga maksimal ~500 KB sebelum diunggah ke Supabase Storage.
4. **Disiplin Pengerjaan:**
   - Kerjakan **satu modul/task spesifik** dalam satu waktu sesuai instruksi pengguna.
   - Jangan mengubah struktur database atau mengganti _library_ utama di luar daftar pada `docs/ARCHITECTURE.md` tanpa konfirmasi eksplisit.
