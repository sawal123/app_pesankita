# Skema Database Supabase (PostgreSQL)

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
