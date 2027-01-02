# Skema Database Supabase (PostgreSQL)

## Lokasi dan peta (migrasi 0039–0040)

- `valid_coordinates` dan trigger menolak koordinat nonfinite/di luar latitude
  ±90, longitude ±180 pada penulisan lokasi. Checkout memeriksa koordinat sebelum
  menghitung ongkir. Data historis yang salah tidak ditebak atau direkonstruksi;
  pembatalan order lama tetap dimungkinkan, penyelesaiannya memerlukan titik valid.
- `save_my_address`, `set_my_default_address`, dan `delete_my_address` mengambil
  identitas dari JWT, mengunci profil pemilik, dan mengubah alamat utama dalam satu
  transaksi. Unique partial index menjamin maksimal satu alamat utama per akun.
  Penulisan tabel langsung dicabut dari anon/authenticated; SELECT tetap melalui RLS.
- `drivers.location_updated_at` dan `location_accuracy_m` mencatat waktu observasi
  dan akurasi GPS. RPC `update_driver_location` memerlukan sampel valid, akurasi
  maksimal 100 m, dan umur maksimal 2 menit. Sampel lebih lama tidak boleh menimpa
  sampel baru. Online/dispatch memerlukan lokasi segar; penyelesaian dengan radius
  aktif memerlukan sampel maksimal 30 detik dan akurasi maksimal max(50 m, radius).
  Radius memakai lokasi yang sudah direkam, bukan parameter kedatangan bebas.
- `get_order_driver_location` membatasi pembaca ke pelanggan pemilik/admin aktif,
  mengembalikan timestamp/akurasi, dan mengembalikan null saat lokasi kedaluwarsa.
  `get_my_driver_state` mengembalikan profil driver sendiri beserta has_active_order.
  Broadcast GPS hanya berisi sinyal invalidasi/timestamp, bukan koordinat. Setiap
  pembacaan koordinat melewati otorisasi RPC terkini, termasuk setelah akun diblokir.
- `geocode_usage` adalah tabel privat ber-RLS tanpa akses pengguna. RPC
  `reserve_geocode_request` membatasi search dan reverse masing-masing 20/menit/akun
  serta 200/menit/aplikasi; Google 10/hari/akun dan 100/hari/aplikasi. Penghitung
  dibersihkan lewat cron. Batas ini dapat disesuaikan melalui migrasi baru.
- `driver_location_sessions` menyimpan hash token GPS dan expiry, bukan refresh
  token akun. Token native berlaku 8 jam, berotasi saat sesi pelacakan dimulai,
  dapat dicabut pemilik, dan hanya mengizinkan publikasi GPS saat Online/mengantar.
  Blokir, penangguhan, Offline tanpa order, expiry, atau pencabutan menghentikan izin.
  Edge `driver-location` memanggil RPC khusus service_role; klien tidak dapat
  menggunakan token ini untuk membaca order, akun, atau saldo.

## Operasional merchant (migrasi 0037–0038)

- Provisioning merchant/cabang, perubahan pemilik/slug, dan aktivasi hanya melalui
  admin. Pemilik aktif dapat mengubah profil dan katalog pada cabang aktif miliknya.
  Merchant/cabang nonaktif atau pemilik diblokir tidak dapat menerima order baru,
  mengubah status order, mengubah katalog, atau mengunggah aset. Order lama yang
  memerlukan tindakan saat dinonaktifkan harus ditangani admin.
- `merchant_get_context()` mengembalikan hanya merchant beserta cabang milik akun
  pemanggil, termasuk status nonaktif agar UI dapat menjelaskan pembatasan.
- `merchant_get_orders(branch, history_limit)` mengembalikan seluruh antrean
  pending/cooking/ready, ditambah riwayat delivering/completed/cancelled terbaru
  (default 50, maksimal 500). Kontak driver terbatas pada nama, telepon, kendaraan,
  dan pelat; dokumen dan dompet tidak ikut dikembalikan.
- `merchant_get_dashboard_stats`, `merchant_get_report`, dan
  `merchant_get_menu_sold_counts` melakukan agregasi di PostgreSQL. Penjualan hanya
  berasal dari order completed dan paid berdasarkan completed_at, hari WIB,
  subtotal dikurangi diskon warung, tanpa ongkir/biaya aplikasi. Menu terlaris
  memakai nilai bruto snapshot item. Periode laporan: 1, 7, atau 30 hari kalender.
- `rename_merchant_category` dan trigger kategori menyinkronkan nama pada menu di
  seluruh cabang merchant secara atomik, termasuk jika pemanggil memakai UPDATE
  langsung. Menghapus master kategori tetap mempertahankan label menu lama.
- Validasi trigger menolak nama kosong, harga nonfinite/pecahan rupiah, diskon
  persen di atas 100, jam tidak valid, dan pemindahan katalog antar cabang.
- Channel privat `merchant-state-<owner_id>` dan `merchant-branch-<branch_id>`
  mengirim sinyal invalidasi berisi nama sumber perubahan. RLS membatasi penerima;
  klien tidak diberi izin menulis broadcast. Data order dimuat ulang lewat RPC.
- Migrasi 0038 memperbaiki snapshot harga per baris keranjang untuk menu yang sama
  dengan opsi berbeda. Menu dikunci SHARE selama checkout. Harga/promo lama yang
  tidak valid ditolak saat checkout. Snapshot order historis tidak direkonstruksi.

## Operasional driver (migrasi 0036)

- `submit_driver_application` menyimpan profil dan pendaftaran dalam satu transaksi.
  Hanya pendaftaran baru, pending, atau rejected yang dapat diajukan; driver aktif,
  ditangguhkan, atau yang masih memiliki order aktif tidak dapat mendaftar ulang.
  Update langsung pada kolom pendaftaran driver ditolak untuk pengguna biasa.
- `driver_wallet_transaction` dinonaktifkan. Penarikan tetap melalui
  `request_driver_withdraw` dan `review_driver_withdraw` dengan persetujuan admin.
- `request_driver_manual_topup` menghitung fee fixed/persen dan total pembayaran dari
  metode manual aktif di database. INSERT langsung pada `driver_topup_requests`
  dicabut dari pengguna; service role tetap digunakan integrasi Midtrans.
- Trigger pada drivers, driver_wallet_logs, driver_topup_requests, dan
  driver_withdraw_requests menerbitkan sinyal revalidasi ke channel privat
  `driver-state-<user_id>` / `driver-wallet-<user_id>`. Payload hanya berisi sumber
  perubahan. RLS membatasi penerima ke pemilik akun; tidak ada izin broadcast klien.
  Perubahan koordinat saja tidak memicu revalidasi profil/dompet.

## Tambahan keamanan production (migrasi 0032–0035)

- Semua UPDATE order dari pengguna, termasuk admin, dilakukan lewat RPC. Trigger
  database menegakkan urutan `pending -> cooking -> ready -> delivering -> completed`;
  pembatalan hanya berasal dari status nonterminal sesuai otorisasi peran.
- Unique partial index `orders_one_active_per_driver` membatasi satu order aktif
  (`pending`, `cooking`, `ready`, `delivering`) per driver. `order_offers` memiliki
  unique partial index untuk satu tawaran berstatus `offered` per order dan per driver.
- `push_jobs`: outbox privat berisi payload event, status, attempts, available_at,
  expires_at, lease_token, locked_until, last_error, dan created_at. RLS aktif tanpa
  policy pengguna; hanya service role/worker internal yang dapat mengaksesnya.
- `web_push_subscriptions`: id, user_id, endpoint unik, p256dh, auth_key, updated_at.
  RLS aktif tanpa akses tabel langsung dari pengguna. Pendaftaran/penghapusan melalui
  RPC yang memeriksa identitas dan allowlist endpoint push.
- `driver_topup_requests` bertambah request_key (unik bersama driver_id),
  provider_status, provider_transaction_id, provider_error, reconciliation_after,
  reconciliation_attempts. Intent provider disimpan sebelum request Snap; saldo
  diperbarui secara atomik setelah nominal dan status resmi provider divalidasi.
- `internal_push_config` bertambah topup_reconcile_url. Nilai secret tetap privat.
- Policy pada `realtime.messages` membatasi pembacaan tracking ke customer pemilik
  order aktif dan admin. Klien tidak boleh menulis broadcast; `update_driver_location`
  memvalidasi driver lalu menerbitkan lokasi ke channel privat dari database.

Lihat [panduan aktivasi dan pengujian](PRODUCTION_HARDENING.md) untuk konfigurasi cron,
secrets, urutan rilis, dan batas verifikasi.

Skema ini dirancang untuk mendukung fitur **Multi-Cabang Warung** sekaligus siap diekspansi ke layanan **Ojek (_ride-hailing_)** tanpa perlu merombak tabel utama `orders` dan `drivers`.

## 1. Diagram Relasi Tabel (ERD)

```mermaid
erDiagram
    profiles ||--o{ saved_addresses : memiliki
    profiles ||--o| drivers : mendaftar_sebagai
    profiles ||--o{ merchants : memiliki
    merchants ||--o{ merchant_branches : punya_cabang
    merchant_branches ||--o{ menus : menyediakan
    profiles ||--o{ orders : memesan
    merchant_branches ||--o{ orders : menerima_order
    drivers ||--o{ orders : mengantar
    orders ||--o{ order_items : berisi
    menus ||--o{ order_items : dipesan_dalam
    drivers ||--o{ driver_wallet_logs : riwayat_saldo
    drivers ||--o{ driver_topup_requests : mengajukan

    profiles {
        uuid id PK
        text full_name
        text phone UK
        text avatar_url
        boolean is_customer
        boolean is_merchant
        boolean is_driver
        boolean is_admin
        boolean is_blocked
        timestamptz created_at
    }

    saved_addresses {
        uuid id PK
        uuid user_id FK
        text label
        text address_text
        text landmark
        double precision lat
        double precision lng
        boolean is_default
    }

    drivers {
        uuid id PK
        uuid user_id FK
        text status "pending | active | rejected | suspended"
        text rejection_reason
        text address_domicile
        text vehicle_type "motor | mobil"
        text vehicle_brand
        int vehicle_year
        text plate_number UK
        text ktp_url
        text sim_url
        text stnk_url
        text selfie_ktp_url
        boolean is_online
        double precision current_lat
        double precision current_lng
        numeric wallet_balance
        timestamptz verified_at
    }

    merchants {
        uuid id PK
        uuid owner_id FK
        text name
        text slug UK
        text description
        text logo_url
        boolean is_active
        timestamptz created_at
    }

    merchant_branches {
        uuid id PK
        uuid merchant_id FK
        text branch_name
        text phone_wa
        text address_text
        text district
        double precision lat
        double precision lng
        text open_time
        text close_time
        boolean is_open
        boolean is_active
    }

    menus {
        uuid id PK
        uuid branch_id FK
        text category
        text name
        text description
        numeric price
        text image_url
        jsonb options
        boolean is_available
        timestamptz created_at
    }

    orders {
        uuid id PK
        text order_code UK
        text service_type "food | ride"
        uuid customer_id FK
        uuid branch_id FK "Nullable untuk layanan ojek"
        uuid driver_id FK
        text status
        text pickup_address
        double precision pickup_lat
        double precision pickup_lng
        text dropoff_address
        double precision dropoff_lat
        double precision dropoff_lng
        text customer_note
        numeric distance_km
        numeric subtotal_amount
        numeric delivery_fee
        numeric app_fee
        numeric discount_amount
        numeric total_amount
        text payment_method "cod | qris"
        text payment_status "unpaid | paid"
        timestamptz paid_at
        text cancel_reason
        timestamptz created_at
        timestamptz completed_at
    }

    order_items {
        uuid id PK
        uuid order_id FK
        uuid menu_id FK
        text menu_name_snapshot
        numeric unit_price_snapshot
        int quantity
        jsonb selected_options
        text item_note
    }

    platform_settings {
        int id PK "Selalu 1"
        numeric base_distance_km
        numeric base_delivery_fee
        numeric per_km_fee
        numeric max_driver_radius_km
        numeric commission_percent
        numeric driver_min_deposit
        boolean enable_cod
        boolean enable_qris
        text qris_image_url
        text qris_owner_name
        boolean service_food_active
        boolean service_ride_active
    }

    driver_wallet_logs {
        uuid id PK
        uuid driver_id FK
        uuid order_id FK
        text type "topup | commission_cut | app_fee_cut | bonus | withdraw"
        numeric amount
        text description
        timestamptz created_at
    }

    driver_topup_requests {
        uuid id PK
        uuid driver_id FK
        numeric amount
        text note
        text status "pending | approved | rejected"
        uuid reviewed_by FK
        timestamptz reviewed_at
        text review_note
        timestamptz created_at
    }

    hero_slides {
        uuid id PK
        text name
        text image_url
        text link_url
        int sort_order
        boolean is_active
        timestamptz created_at
    }
```
