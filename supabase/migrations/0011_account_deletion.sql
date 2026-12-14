-- ============================================================================
-- 0011: Penghapusan akun (syarat Google Play)
-- Data pribadi dihapus/dianonimkan, riwayat transaksi tetap disimpan
-- tanpa identitas pengguna. Login dinonaktifkan lewat soft-delete auth.
-- ============================================================================

alter table public.profiles
  add column if not exists deleted_at timestamptz;

comment on column public.profiles.deleted_at is
  'Diisi saat pengguna menghapus akun. Profil sudah dianonimkan dan login dinonaktifkan.';

create index if not exists profiles_deleted_at_idx
  on public.profiles (deleted_at)
  where deleted_at is not null;
