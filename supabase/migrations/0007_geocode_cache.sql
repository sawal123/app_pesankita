-- ============================================================================
-- 0007: Cache hasil geocoding untuk Edge Function `geocode`
-- Menyimpan hasil Photon/Google agar alamat yang sama tidak memanggil API lagi.
-- ============================================================================

create table if not exists public.geocode_cache (
  query_key text primary key,
  query_text text not null,
  lat double precision not null,
  lng double precision not null,
  address text not null,
  precision text not null check (precision in ('house', 'street', 'area')),
  provider text not null check (provider in ('photon', 'google')),
  created_at timestamptz not null default now()
);

comment on table public.geocode_cache is
  'Cache hasil geocoding (Photon/Google). Ditulis & dibaca hanya oleh Edge Function geocode via service_role.';

alter table public.geocode_cache enable row level security;

-- Tidak ada policy SELECT/INSERT/UPDATE/DELETE untuk anon/authenticated:
-- RLS aktif tanpa policy = akses ditolak, kecuali service_role (Edge Function).
