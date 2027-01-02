# Arsitektur Teknis & Struktur Proyek

## 1. Tech Stack Final

- **Framework Frontend:** Next.js (App Router) + TypeScript
- **Styling & UI:** Tailwind CSS + Lucide Icons
- **Backend, Auth, Database, Realtime, Storage:** Supabase (PostgreSQL)
- **Peta & Geolokasi:** Leaflet.js + OpenStreetMap. Geocoding hybrid via Edge Function `geocode`: Photon (gratis) sebagai sumber utama, Google Geocoding dipanggil hanya bila alamat memuat nomor rumah dan Photon gagal (hasil di-cache di tabel `geocode_cache`). Navigasi belokan driver tetap membuka _deep link_ aplikasi Google Maps eksternal.

  Pencarian/reverse lokasi melewati Edge Function terautentikasi dengan kuota
  PostgreSQL. Autocomplete Nominatim publik tidak dipakai. Cache membedakan teks,
  bias lokasi, dan jenis pencarian, dengan retensi 30 hari. Peta menampilkan atribusi
  OpenStreetMap; `NEXT_PUBLIC_MAP_TILE_URL` dan `NEXT_PUBLIC_ROUTING_URL` dapat
  mengganti endpoint. Rute jalan bersifat best-effort dengan fallback garis lurus
  yang diberi label. Penghitungan meter memakai jarak tanpa pembulatan.

  `DriverProvider` global mempertahankan GPS lintas halaman saat Online/mengantar.
  Android memakai plugin lokal `DriverLocation` + foreground service bertipe location
  dengan notifikasi, tanpa library utama baru. Token GPS khusus disimpan di memori,
  dikirim melalui HTTPS ke Edge `driver-location`, dan tidak memberi akses akun.
  Browser memakai watchPosition dan menandai sampel kedaluwarsa; kontinuitas GPS
  browser saat background tidak dijamin. Service tidak otomatis hidup kembali setelah
  proses dimatikan; aplikasi perlu dibuka dan lokasi diperbarui.
- **Notifikasi yang diimplementasikan:** FCM untuk Android dan Web Push standar untuk browser,
  dikirim oleh Supabase Edge Function melalui outbox PostgreSQL. Pengiriman Web Push memakai
  utilitas `web-push`; izin pengguna dan pasangan VAPID harus dikonfigurasi. WhatsApp Gateway
  (Fonnte / Wablas / WAHA) tetap merupakan rencana integrasi terpisah.
- **Pekerjaan terjadwal:** Supabase Cron (`pg_cron`) untuk expiry/rotasi tawaran driver,
  pengiriman outbox, dan rekonsiliasi top-up Midtrans; `pg_net` memanggil Edge Functions.
- **Hosting Web/PWA:** Vercel (auto-deploy dari GitHub)
- **Target Mobile (Fase 2):** Capacitor (Android APK + FCM Push Notifications + Background Geolocation)

## 2. Struktur Folder Next.js (`src/`)

```text
src/
├── app/
│   ├── (public)/              # Landing page, daftar warung, detail menu (bisa diakses tanpa login)
│   ├── (auth)/                # /login, /register (satu pintu login untuk semua peran)
│   ├── (customer)/            # /checkout, /orders, /orders/[id], /profile/*
│   ├── merchant/              # /merchant (pesanan masuk), /merchant/menus, /merchant/reports
│   ├── driver/                # /driver/register (wizard 3 langkah), /driver/status, /driver (order), /driver/wallet
│   └── admin/                 # /admin, /admin/orders, /admin/drivers, /admin/merchants, /admin/settings
├── components/
│   ├── ui/                    # Komponen dasar (Button, Badge, Modal, Input, BottomNav)
│   ├── maps/                  # Komponen Leaflet MapPicker & OrderTracker
│   └── shared/                # Komponen lintas peran (OrderCard, StatusBadge)
├── lib/
│   ├── supabase/
│   │   ├── client.ts          # Browser Supabase client
│   │   └── queries/           # Fungsi query & pemanggilan RPC terpusat
│   ├── utils/
│   │   ├── distance.ts        # Rumus Haversine & estimasi ongkir lokal
│   │   ├── image.ts           # Kompresi gambar di browser sebelum upload
│   │   └── format.ts          # Format Rupiah (IDR), tanggal Indonesia, & link WhatsApp
│   └── store/                 # State management ringan (Zustand / Context untuk keranjang belanja)
└── types/
    └── database.ts            # TypeScript types hasil generate dari skema Supabase
```
