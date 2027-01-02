# Aktivasi perbaikan keamanan pesanan dan pembayaran

Perubahan ini menangani tujuh temuan audit: akses anonimisasi, pembatalan anonim,
transisi order langsung, klaim driver, tracking publik, dispatch/notifikasi background,
dan pencatatan top-up Midtrans. Migrasi 0001–0031 tidak diubah.

## Isi perubahan

| Migrasi | Perubahan |
| --- | --- |
| 0032 | Pembatasan RPC, state machine, RPC merchant/driver, satu order aktif per driver, RLS tracking privat |
| 0033 | Tawaran eksklusif, expiry/sanksi server, outbox push dengan lease/retry, cron setiap 5 detik |
| 0034 | Intent Midtrans sebelum request provider, idempotency key, validasi nominal, rekonsiliasi setiap menit |
| 0035 | Langganan Web Push privat, validasi endpoint, RPC pendaftaran/penghapusan |
| 0036 | Pendaftaran driver atomik, larangan penarikan langsung, fee manual di database, sinyal privat profil/dompet |

Frontend tetap static export. Tidak ada API Route atau Server Action baru. `web-push`
digunakan di Edge Function untuk protokol Web Push standar. PGlite adalah dependency
pengujian PostgreSQL lokal, bukan pengganti Supabase.

## Pemeriksaan data sebelum migrasi

Jalankan pada staging yang memiliki salinan struktur/data operasional:

```sql
select driver_id, array_agg(id) as order_ids
from public.orders
where driver_id is not null and status in ('pending','cooking','ready','delivering')
group by driver_id having count(*) > 1;

select driver_id, array_agg(id) as offer_ids
from public.order_offers
where status = 'offered' and expires_at > now()
group by driver_id having count(*) > 1;

select order_id, array_agg(id) as offer_ids
from public.order_offers
where status = 'offered' and expires_at > now()
group by order_id having count(*) > 1;
```

Jika ada hasil, tentukan penugasan yang benar dan rekonsiliasi lewat operasional terlebih
dahulu. Unique index sengaja menggagalkan migrasi jika masih ada konflik aktif; migrasi
tidak otomatis membatalkan pesanan atau mengubah saldo. Aktifkan extension `pg_cron`
dan pastikan `pg_net` tersedia pada proyek tujuan.

## Konfigurasi

Secrets Edge Functions:

- `MIDTRANS_SERVER_KEY`: server key untuk environment Midtrans yang dipilih.
- `MIDTRANS_IS_PRODUCTION`: `false` untuk sandbox, `true` untuk production.
- `PUSH_WEBHOOK_SECRET`: secret acak internal yang sama dengan `internal_push_config`.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: service account FCM yang sudah digunakan aplikasi Android.
- `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, `WEB_PUSH_VAPID_SUBJECT`:
  pasangan VAPID tetap dan subjek seperti `mailto:admin@domain-aplikasi.id`.
- `APP_ALLOWED_ORIGINS`: daftar origin callback pembayaran, dipisah koma.

Pasangan VAPID dapat dibuat satu kali dengan:

```sh
npx --yes web-push@3.6.7 generate-vapid-keys
```

Simpan private key sebagai secret Supabase. Frontend hanya memerlukan public key
yang sama lewat `NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY`; lakukan build ulang setelah
menyetelnya. Jangan mengganti pasangan key tanpa mendaftarkan ulang langganan browser.

Konfigurasi internal database, dengan nilai placeholder diganti oleh operator:

```sql
update public.internal_push_config
set edge_function_url = 'https://PROJECT_REF.supabase.co/functions/v1/send-push-notification',
    topup_reconcile_url = 'https://PROJECT_REF.supabase.co/functions/v1/reconcile-midtrans-topups',
    push_webhook_secret = 'SECRET_INTERNAL_YANG_SAMA'
where id = 1;
```

`internal_push_config` dan `push_jobs` tidak memiliki policy akses pengguna. Jangan
memasukkan secret ini ke variabel `NEXT_PUBLIC_*`.

## Urutan rilis

Lakukan rilis terkoordinasi dalam jendela pemeliharaan karena frontend lama masih
memanggil UPDATE order langsung dan protokol push lama berbeda.

1. Terapkan migrasi 0032–0036 pada staging: `supabase db push` setelah target proyek
   dipastikan benar. Ulangi proses ini pada production setelah verifikasi staging.
2. Set secrets di proyek Supabase tujuan.
3. Deploy empat function berikut:

   ```sh
   supabase functions deploy midtrans-create-topup --no-verify-jwt
   supabase functions deploy midtrans-webhook --no-verify-jwt
   supabase functions deploy send-push-notification --no-verify-jwt
   supabase functions deploy reconcile-midtrans-topups --no-verify-jwt
   ```

   JWT gateway dinonaktifkan karena webhook/worker memakai secret/signature sendiri.
   `midtrans-create-topup` tetap memvalidasi token pengguna melalui Supabase Auth API.
   Konfigurasi yang sama tercatat di `supabase/config.jsonc`.
4. Isi `internal_push_config`, set public VAPID key pada hosting, build dan deploy
   frontend. Untuk Android, build ulang dan distribusikan aplikasi yang baru.
5. Arahkan notification URL Midtrans ke `midtrans-webhook` dan uji transaksi sandbox.
6. Pastikan kedua cron aktif dan lakukan uji operasional di bawah.

```sql
select jobname, schedule, active from cron.job
where jobname in ('kitapesan-dispatch-maintenance','kitapesan-midtrans-reconciliation');
```

Tracking baru diterbitkan database melalui `update_driver_location`, diterima dengan
`private: true`, dan dibatasi policy `realtime.messages`. Klien tidak dapat mengirim
broadcast tracking sendiri, termasuk driver yang sebelumnya pernah ditugaskan.
Semua klien yang mengirim lokasi harus diperbarui; klien lama masih memakai broadcast
publik. Jangan mengandalkan nama topic sebagai perlindungan. Setting global Realtime
`Allow public access` dapat dimatikan setelah seluruh pemakaian channel proyek
diverifikasi kompatibel; perbaikan ini tidak mengubah setting global proyek.

## Uji dan batas verifikasi

```sh
npm test
npm run test:push
npm run check:edge
npm run build
```

`npm test` menjalankan seluruh migrasi dengan mesin PostgreSQL PGlite dan pengujian
HTTP function memakai mock provider. Hanya schema/platform Auth, Storage, Realtime,
HTTP `pg_net`, dan scheduler `pg_cron` yang distub. `test:push` menguji handler push
dan pembuatan payload Web Push terenkripsi tanpa mengirim ke perangkat sungguhan.
Pemeriksaan ini tidak menggantikan pengujian concurrency pada PostgreSQL hosted,
otorisasi WebSocket Supabase yang sebenarnya, perangkat Android, atau browser fisik.

Uji staging: customer membuat order, merchant menerima dan menyiapkan, hanya driver
yang ditawari dapat menerima, lalu driver memulai pengantaran setelah status `ready`.
Pembayaran wajib dikonfirmasi sebelum selesai. Coba menerima tawaran kedaluwarsa,
mengakses tracking dengan akun lain, dan mengirim settlement duplikat; semuanya harus
mempertahankan aturan akses/saldo. Tutup tab atau background aplikasi saat tawaran
pertama timeout dan pastikan driver berikutnya mendapat notifikasi baru.

Web Push memerlukan HTTPS, izin notifikasi, dan dukungan browser/OS. Browser yang
benar-benar dihentikan paksa atau perangkat tanpa jaringan tetap dapat menunda push.
Tawaran yang sudah habis tidak dapat diklaim walaupun notifikasi terlambat. Tombol
aktivasi muncul setelah login bila public VAPID key tersedia.

## Pemantauan dan pemulihan

```sql
select status, count(*) from public.push_jobs group by status;
select id, attempts, last_error from public.push_jobs
where status = 'failed' order by created_at desc limit 50;

select id, provider_order_id, reconciliation_attempts, provider_error, created_at
from public.driver_topup_requests
where provider_order_id is not null and status = 'pending'
  and created_at < now() - interval '15 minutes';

select jobid, status, return_message, start_time
from cron.job_run_details order by start_time desc limit 20;
```

Job push memakai lease 45 detik, maksimal 8 upaya dengan backoff, dan expiry sesuai
masa tawaran untuk `offer_created`. Pengiriman bersifat at-least-once; tag notifikasi
browser/collapse key FCM membantu mengurangi duplikat. Baris `sent`/`failed` dapat
diarsipkan sesuai kebijakan retensi operator; jangan hapus job yang masih diproses.

Intent top-up tersimpan sebelum Snap dipanggil. Bila respons hilang atau provider
gagal, intent tetap dapat diperiksa. Retry browser memakai idempotency key yang sama.
Webhook mengambil status resmi Midtrans dan database mencocokkan nominal sebelum
mengkredit saldo satu kali. HTTP sukses dari RPC saja tidak dianggap pembayaran berhasil.
Cron memeriksa ulang top-up pending tanpa bergantung pada callback browser.

Jika Snap sudah dibuat tetapi tautannya tidak berhasil tersimpan, pembayaran tidak
dilaporkan sukses. Periksa transaksi provider melalui `provider_order_id`; intent
tetap pending untuk rekonsiliasi. Jangan menambah saldo hanya berdasarkan tangkapan
layar. Refund/chargeback dan transaksi yang sudah ditolak manual oleh admin memerlukan
rekonsiliasi operasional; perubahan ini tidak mengotomatisasi refund.

Referensi implementasi: [Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization),
[Supabase Cron](https://supabase.com/docs/guides/cron/quickstart),
[Midtrans Status API](https://docs.midtrans.com/docs/get-status-api-requests),
[web-push](https://github.com/web-push-libs/web-push).

## Perbaikan operasional driver lanjutan

Untuk enam temuan pada modul driver, terapkan migrasi **0036** dan deploy ulang
frontend/APK secara terkoordinasi. Jika migrasi 0032–0035 sudah diterapkan, cukup
terapkan 0036; file migrasi terdahulu tidak perlu diedit atau dijalankan ulang manual.
Perubahan ini tidak membutuhkan domain atau secret baru dan tidak mengaktifkan Web Push
yang masih ditunda.

Halaman pengantaran mengikuti perubahan order melalui Realtime dan polling cadangan
setiap 5 detik. Profil (status online/cooldown/saldo) dan riwayat dompet menerima sinyal
privat dari database, dengan polling cadangan yang sama. Browser focus, koneksi kembali,
notifikasi native, dan app resume memicu revalidasi. Polling berhenti ketika layar
tersembunyi/offline; listener dilepas saat unmount. Respons yang sudah kedaluwarsa atau
berasal dari akun/halaman sebelumnya tidak diterapkan ke tampilan saat ini.

Kompresi dokumen driver memakai batas **byte** (`500 * 1024`), sedangkan helper gambar
umum tetap menerima KB. Jika kompresi kualitas belum cukup, dimensi diturunkan; hasil
yang masih melebihi batas ditolak agar file besar tidak lolos diam-diam.

Uji tambahan di staging:

1. Biarkan halaman pengantaran terbuka saat merchant mengubah cooking menjadi ready,
   lalu batalkan/ganti penugasan melalui admin. Tombol/status harus mengikuti tanpa
   refresh manual; polling menangani event yang tidak lagi terbaca karena RLS berubah.
2. Dari background, lewatkan tawaran sampai cron memberi cooldown, lalu buka aplikasi.
   Status Offline dan masa jeda harus sesuai server. Setujui top-up/withdraw saat dompet
   terbuka; saldo dan riwayat harus ikut berubah, termasuk webhook yang masuk terlambat.
3. Unggah foto di atas 500 KB dan periksa ukuran objek Storage. Uji foto yang gagal
   diproses: tampilkan error dan jangan mengunggah hasil di atas batas.
4. Buka `/driver/register` dengan driver aktif/ditangguhkan dan coba ulang lewat RPC;
   pendaftaran harus ditolak, profil/order/saldo tetap utuh. Akun rejected dapat
   mengirim ulang dokumen miliknya sendiri menjadi pending.
5. Pastikan RPC penarikan lama ditolak dan tidak membuat log/debit. Pengajuan penarikan
   resmi tidak mengurangi saldo sebelum persetujuan admin.
6. Buat metode top-up manual berbiaya fixed dan persen; fee/total harus dihitung server,
   saldo hanya bertambah sebesar deposit setelah verifikasi admin. Metode nonaktif,
   metode Midtrans melalui RPC manual, dan INSERT langsung harus ditolak.

`npm test` mencakup pengujian database untuk batas akses dan fee, kompresi dengan Canvas
yang dimock, serta effect lifecycle hook terhadap browser/Capacitor/Realtime yang dimock.
Pengujian tersebut tidak menggantikan uji WebSocket hosted dan perangkat Android fisik.

## Perbaikan operasional merchant

Terapkan migrasi **0037**, lalu **0038**, setelah seluruh migrasi 0032–0036.
Deploy ulang frontend/APK setelah database siap karena merchant sekarang memakai
RPC baru untuk konteks, antrean, dan laporan. Migrasi lama tidak diubah. Tidak ada
secret atau domain baru yang dibutuhkan; Web Push tetap mengikuti keputusan penundaan.

Context merchant dibagikan melalui layout. Pilihan cabang disimpan per akun dan
divalidasi terhadap cabang aktif yang dimiliki. Form dan data halaman direset pada
pergantian akun/cabang; refresh metadata pada cabang yang sama mempertahankan draft.
Editor menu selalu membatasi baca, ubah, dan hapus ke cabang terpilih. Metadata dan
katalog menerima sinyal privat, sedangkan order juga mengikuti perubahan tabel.
Polling cadangan berjalan 8 detik untuk antrean dan 15 detik untuk metadata/laporan/
katalog, berhenti saat background/offline dan dilanjutkan saat fokus/resume/online.

Laporan menampilkan penjualan setelah diskon warung dari pesanan selesai dan lunas,
berdasarkan waktu selesai dalam WIB. Ini bukan laba akuntansi; biaya operasional dan
komisi tambahan tidak dihitung. Riwayat layar antrean dibatasi 50 terbaru; laporan
dan menu terjual tidak memiliki batas REST 1.000 baris.

Snapshot harga yang baru diperbaiki hanya berlaku pada order baru. Sebelum memakai
laporan historis untuk pembukuan, tinjau order lama yang total itemnya tidak cocok
dengan subtotal. Jangan mengoreksi transaksi historis otomatis tanpa data pendukung.
Periksa pula katalog/promo lama yang bernilai tidak valid; checkout akan menolaknya
sampai pemilik/admin memperbarui data tersebut.

Uji di staging:

1. Ganti akun dan cabang saat daftar/editor sedang memuat. Data cabang sebelumnya
   tidak boleh tampil atau menimpa isian. ID menu cabang lain harus tidak ditemukan.
   Refresh/pilih foto logo saat mengetik nama warung: draft harus tetap ada.
2. Buat lebih dari 50 order aktif, termasuk order kemarin. Semuanya harus muncul.
   Ubah status dari perangkat lain dan coba background/resume, offline/online,
   serta notifikasi native. Riwayat tetap maksimum 50 terbaru.
3. Bandingkan laporan dengan query completed+paid di sekitar pergantian hari WIB.
   Pending, dibatalkan, belum lunas, ongkir, dan biaya aplikasi tidak masuk penjualan.
4. Ubah kategori dengan dua cabang dan merchant lain yang memiliki nama kategori
   sama. Hanya cabang merchant terkait yang berubah. Konflik nama harus membatalkan
   seluruh perubahan. Coba promo >100%, harga pecahan/negatif, dan nama kosong.
5. Pesan menu sama dengan dua pilihan berbeda. Periksa pilihan/catatan di antrean
   dan struk, harga per item, diskon, dan total. Uji struk browser dan printer Android
   fisik. Teks seperti `<script>` harus tercetak sebagai teks, tanpa dieksekusi.
6. Ubah alamat dan pin pengambilan, lalu buat order baru: pickup_address/lat/lng harus
   sesuai. Uji JPG/PNG/WebP kecil dan foto >500 KB; MIME dan ekstensi harus cocok.
7. Nonaktifkan merchant/cabang dan blokir pemilik melalui admin. Coba katalog,
   upload, checkout, penerimaan order, dan aktivasi ulang melalui REST/RPC. Akses
   harus ditolak, dan admin menangani order lama yang masih perlu diselesaikan.

Pengujian otomatis memakai PostgreSQL PGlite untuk RLS/RPC serta mock untuk Storage,
Realtime, React state transitions, dan browser printer. Uji hosted dan perangkat
fisik tetap diperlukan untuk memastikan integrasi layanan dan hasil cetak.

## Penerapan perbaikan lokasi dan peta

Rilis terkoordinasi diperlukan karena klien lama belum mengirim waktu/akurasi GPS
dan masih menulis alamat langsung. Terapkan **0039**, kemudian **0040**, setelah
0032–0038; deploy ulang Edge **geocode** dan **driver-location**, lalu frontend dan
APK baru. Driver yang sebelumnya Online harus mengambil GPS baru sebelum kembali
memenuhi syarat dispatch. Jangan mengedit atau menjalankan ulang file migrasi lama.

Kedua Edge Function memvalidasi otorisasi di handler sehingga gateway memakai
`verify_jwt=false` sesuai supabase/config.jsonc. Geocode memeriksa sesi melalui
Supabase Auth dan kuota melalui RPC. Driver-location memakai token GPS terbatas
yang diterbitkan RPC untuk driver yang sedang Online/mengantar. SUPABASE_URL dan
SUPABASE_SERVICE_ROLE_KEY tetap secret bawaan Edge; GOOGLE_MAPS_API_KEY yang sudah
ada tetap opsional. Tidak membutuhkan domain atau secret publik tambahan.

Cache pencarian lama tidak dipakai oleh kunci v2. Cache baru menyertakan bias lokasi
dan filter umur 30 hari; cron membersihkan cache/penghitung kedaluwarsa. Jangan
menganggap kuota Google internal ini sebagai pengganti batas billing di akun Google.
Endpoint Photon tetap best-effort; UI menyediakan pemilihan pin manual ketika
pencarian gagal. Tile OSM hanya dimuat untuk peta interaktif dengan atribusi terlihat,
tanpa prefetch/offline download. Ikuti kebijakan layanan yang dipakai dan atur endpoint
sendiri melalui NEXT_PUBLIC_MAP_TILE_URL / NEXT_PUBLIC_ROUTING_URL jika diperlukan.

Token native berumur 8 jam dan berotasi saat resume/memulai pelacakan. Token hanya
ada di memori service; hash tersimpan dalam tabel privat. Tidak ada refresh token
akun yang dikirim ke native service. Logout mencabut token; Offline tanpa order,
blokir/suspend, expiry, atau pencabutan menolak publikasi berikutnya. Bila OS mematikan
proses, service tidak direstart diam-diam: buka aplikasi dan pilih Perbarui GPS.
GPS yang hilang/kedaluwarsa dikeluarkan dari pemilihan driver maksimal 2 menit setelah
sampel terakhir. Pelacakan background browser/PWA mengikuti batas browser dan tidak
disamakan dengan foreground service Android.

Sebelum rilis, periksa data lama tanpa menebak koordinat:

```sql
select id,user_id from public.saved_addresses where not public.valid_coordinates(lat,lng);
select id from public.merchant_branches where not public.valid_coordinates(lat,lng);
select id,status from public.orders where not public.valid_coordinates(pickup_lat,pickup_lng)
  or not public.valid_coordinates(dropoff_lat,dropoff_lng);
```

Pemilik perlu memilih pin baru untuk alamat/cabang yang salah. Checkout mengabaikan
alamat tersimpan yang koordinatnya tidak valid. Order historis tidak dikoreksi
otomatis; admin menangani order aktif yang tidak memiliki titik yang benar.

Pengujian staging/perangkat wajib mencakup:

1. Pilih pin A lalu B dengan jaringan lambat; B harus tetap dipilih. Edit teks alamat
   saat reverse lookup berjalan; respons lama tidak boleh menimpa teks/titik baru.
   Alamat/cabang baru harus mengonfirmasi pin; mengganti teks membatalkan konfirmasi.
2. Ganti akun saat alamat/beranda/checkout memuat. Data/form sebelumnya harus hilang.
   Coba ubah/hapus alamat akun lain lewat RPC. Gagalkan penyimpanan alamat utama;
   alamat utama lama harus tetap utuh. Uji dua permintaan dari perangkat berbeda.
3. Login driver Android, izinkan lokasi presisi, tekan Online, lalu buka Google Maps,
   kunci layar, dan uji jaringan putus/kembali. Notifikasi service harus terlihat;
   timestamp GPS pelanggan harus bergerak. Uji Android 24/26, 33, dan 34+ bila tersedia.
4. Tolak izin lokasi, gunakan approximate location, matikan GPS, logout, dan blokir
   driver dari admin. Uji service stop/restart dan expiry token. Token GPS tidak boleh
   dapat dipakai membaca akun/order/saldo; jangan mencatat token dalam log.
5. Uji radius penyelesaian 20 m: sekitar 40 m tidak boleh tampil 0 m atau lolos.
   Sampel kedaluwarsa/akurasi buruk harus ditolak. Radius 0 tetap menonaktifkan aturan
   jarak sesuai konfigurasi admin. GPS bukan bukti anti-spoofing perangkat.
6. Putuskan Realtime dan routing, ganti driver/order, lalu resume aplikasi pelanggan.
   Status order tetap direvalidasi; marker lama harus hilang, rute awal harus muncul,
   dan fallback diberi label Perkiraan garis lurus. Nama warung berisi HTML tetap teks.
7. Cari nama jalan sama di dua kota. Cache harus terpisah. Uji 401, 429, kuota Google
   habis, serta gangguan Auth/database/provider: tidak boleh melewati pembatasan.

Verifikasi lokal: npm test, npm run test:push, npm run check:edge, npm run build,
dan gradlew :app:compileDebugJavaWithJavac. Untuk APK yang memuat frontend terbaru,
jalankan npm run cap:sync lalu build APK melalui Gradle/Android Studio. Kompilasi dan
mock tidak menggantikan pengujian GPS, baterai, jaringan, dan WebSocket hosted.
