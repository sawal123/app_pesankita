# Edge Function: `delete-account`

Menghapus akun pengguna sesuai syarat Google Play. Data pribadi dihapus atau
dianonimkan; riwayat transaksi tetap disimpan tanpa identitas.

## Perilaku

1. Memverifikasi JWT pengguna dari header `Authorization`.
2. Menolak (`409`) jika masih ada pesanan aktif sebagai customer, driver, atau
   pemilik warung. Akun admin ditolak (`403`).
3. Menghapus: `saved_addresses`, `support_tickets`, dan file di bucket
   `driver-documents` milik pengguna.
4. Menganonimkan: profil (nama, HP, avatar, role) dan alamat/catatan pada
   riwayat pesanan; data driver disamarkan dan statusnya `suspended`.
5. Menyensor email auth menjadi `deleted+<uuid>@deleted.invalid`, lalu
   **soft delete** akun (`should_soft_delete=true`) sehingga login tidak bisa
   dipakai lagi.

## Deploy

```bash
npx supabase db push        # terapkan migrasi 0011 (profiles.deleted_at)
npx supabase functions deploy delete-account
```

`SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` tersedia otomatis.

## Respons

```json
{ "success": true, "anonymized": true, "login_disabled": true }
```

Error: `401 unauthorized`, `403 admin_account`, `404 profile_not_found`,
`409 active_orders`, `409 wallet_balance`, `409 pending_topup` (dengan
`message` yang siap ditampilkan ke pengguna).

## Catatan Play Store

Halaman kebijakan/hapus akun publik tersedia di `/hapus-akun`. Alur dalam
aplikasi: Profil → Hapus Akun. Jika pengguna tidak bisa login, permintaan
ditangani manual lewat Pusat Bantuan — sebutkan ini pada kebijakan privasi.
