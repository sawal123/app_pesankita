# Edge Function: `geocode`

Geocoding hybrid untuk alamat Indonesia. Dipakai agar alamat + nomor rumah bisa
langsung menuju titik koordinat tanpa membakar kuota Google.

## Alur

1. **Cache** (`public.geocode_cache`) dicek lebih dulu.
2. **Photon** (gratis, OpenStreetMap) dijadikan sumber utama.
3. **Google Geocoding** hanya dipanggil jika **dua-duanya** benar:
   - query memuat nomor rumah (`no 98`, `nomor 12b`, dst), dan
   - Photon belum menemukan titik level rumah.
4. Hasil terbaik disimpan ke cache, jadi alamat yang sama berikutnya gratis.

Tanpa `GOOGLE_MAPS_API_KEY`, function tetap jalan memakai Photon saja.

## Kontrak

`POST /functions/v1/geocode`

```json
{ "query": "Jl. Laksana No.98, Medan", "lat": 3.5952, "lng": 98.6712 }
```

`lat`/`lng` opsional, dipakai sebagai bias pencarian Photon.

Respons sukses:

```json
{
  "lat": 3.5954,
  "lng": 98.67155,
  "address": "Jl. Laksana No.98, Medan, Sumatera Utara, Indonesia",
  "precision": "house",
  "provider": "google",
  "cached": false
}
```

`precision`: `house` (level rumah), `street` (tengah jalan), `area` (kelurahan/kota).
Gunakan `precision` untuk memberi tahu pengguna apakah pin perlu digeser.

Error: `400 invalid_query` / `invalid_body`, `404 not_found`, `405 method_not_allowed`.

## Setup

```bash
# 1. Terapkan migrasi cache
npx supabase db push

# 2. Isi API key Google (opsional; tanpa ini hanya Photon yang dipakai)
npx supabase secrets set GOOGLE_MAPS_API_KEY=AIza...

# 3. Deploy
npx supabase functions deploy geocode
```

`SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` diisi otomatis oleh Supabase.

Uji lokal:

```bash
npx supabase functions serve geocode --env-file supabase/functions/.env
```

## Catatan biaya & API key

Function memakai **Geocoding API v4** (`https://geocode.googleapis.com/v4/...`) karena
versi ini yang didukung **Maps Demo Key**.

Dua pilihan key:

1. **Maps Demo Key** — gratis, tanpa billing, 100 request/hari per API. Wajib akun
   Gmail pribadi; untuk uji coba. Ambil di https://developers.google.com/maps/demo-key
2. **API key berbayar** — 10.000 request/bulan gratis, lalu $5 per 1.000 (SKU Essentials).
   Akun billing Indonesia butuh prepayment satu kali IDR 500.000 (masuk saldo, refundable).

Karena function hanya memanggil Google saat nomor rumah diminta dan Photon gagal,
pemakaian normal untuk 1–100 pengguna seharusnya tetap di dalam kuota gratis.

Tabel `geocode_cache` mengaktifkan RLS tanpa policy, sehingga hanya `service_role`
(yaitu function ini) yang bisa membaca/menulis. Client tidak perlu akses langsung.
