# Edge Function geocode

Pencarian dan reverse lokasi harus melewati sesi Supabase Auth aktif. Handler
memvalidasi token melalui Auth API; gateway memakai verify_jwt=false sesuai
supabase/config.jsonc. Token anon/publishable key saja tidak dianggap sesi pengguna.

- Search: Photon dahulu, Google hanya untuk nomor rumah yang belum ditemukan.
- Reverse: Photon, dengan koordinat hasil tetap memakai pin yang dipilih pengguna.
- Cache v2 menyertakan teks, bias lokasi, dan jenis pencarian, maksimal 30 hari.
- Kuota atomik melalui reserve_geocode_request: search/reverse masing-masing
  20/menit/akun dan 200/menit/aplikasi; Google 10/hari/akun dan 100/hari/aplikasi.
- Tidak memakai autocomplete Nominatim publik. Saat provider gagal, pin manual
  tetap dapat dipakai dengan alamat yang diisi dan dikonfirmasi pengguna.

## Request

POST dengan Authorization: Bearer <access token pengguna>.

```json
{"query":"Jalan Mawar No 1","lat":-6.2,"lng":106.8}
```

```json
{"mode":"reverse","lat":-6.201,"lng":106.801}
```

Response: lat, lng, address, precision (house/street/area), provider, dan cached.
Error: 400 input tidak valid, 401 sesi tidak valid, 404 hasil tidak ditemukan,
429 batas permintaan, 503 layanan/otorisasi/kuota belum tersedia. Kegagalan database
kuota tidak boleh meneruskan permintaan ke provider.

## Penerapan

Terapkan migrasi hingga 0039 terlebih dahulu. SUPABASE_URL dan
SUPABASE_SERVICE_ROLE_KEY tersedia sebagai environment Edge bawaan.
GOOGLE_MAPS_API_KEY yang sudah ada bersifat opsional; tanpa key, hanya Photon.
Deploy ulang fungsi geocode setelah migrasi; jangan menaruh key Google di frontend.
Ikuti docs/PRODUCTION_HARDENING.md untuk urutan rilis lengkap, termasuk 0040 dan
fungsi driver-location untuk GPS Android. Tidak memerlukan domain baru.

Kuota internal aplikasi bukan jaminan biaya/billing provider. Atur batas pada
akun Google dan verifikasi kebijakan layanan provider sebelum rilis. Uji dengan
npm test dan npm run check:edge; uji hosted terpisah tetap diperlukan.
