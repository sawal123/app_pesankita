-- ============================================================================
-- 0028: Aktifkan Supabase Realtime pada tabel orders (dan order_items, drivers)
-- Sebelumnya tabel public.orders belum terdaftar di publication supabase_realtime
-- sehingga listener postgres_changes di Merchant, Driver, Customer & Admin
-- tidak menerima event realtime saat order baru masuk atau status berubah.
-- ============================================================================

alter table public.orders replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'order_items'
  ) then
    alter publication supabase_realtime add table public.order_items;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'drivers'
  ) then
    alter publication supabase_realtime add table public.drivers;
  end if;
end $$;
