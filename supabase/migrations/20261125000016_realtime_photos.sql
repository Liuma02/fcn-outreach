-- =====================================================================
-- 0016 Realtime for the dashboard photo gallery.
-- New donation and outreach photographs appear on open dashboards
-- without a reload. Realtime applies each table's RLS per subscriber.
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'donation_photos') then
      alter publication supabase_realtime add table public.donation_photos;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'outreach_activity_photos') then
      alter publication supabase_realtime add table public.outreach_activity_photos;
    end if;
  end if;
end $$;
