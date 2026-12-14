# Arsitektur Teknis & Struktur Proyek

## 1. Tech Stack Final

- **Framework Frontend:** Next.js (App Router) + TypeScript
- **Styling & UI:** Tailwind CSS + Lucide Icons
- **Backend, Auth, Database, Realtime, Storage:** Supabase (PostgreSQL)
- **Peta & Geolokasi:** Leaflet.js + OpenStreetMap. Geocoding hybrid via Edge Function `geocode`: Photon (gratis) sebagai sumber utama, Google Geocoding dipanggil hanya bila alamat memuat nomor rumah dan Photon gagal (hasil di-cache di tabel `geocode_cache`). Navigasi belokan driver tetap membuka _deep link_ aplikasi Google Maps eksternal.
- **Notifikasi MVP:** WhatsApp Gateway (Fonnte / Wablas / WAHA) via Supabase Edge Functions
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
