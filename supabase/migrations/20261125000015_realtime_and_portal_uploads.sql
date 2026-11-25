-- =====================================================================
-- 0015 Realtime + portal uploads for signed-in visitors.
-- * Publish wallpaper + notification changes over Supabase Realtime
--   (Realtime still applies each table's RLS to every subscriber).
-- * A committee member who happens to be signed in can also use the
--   public portal's photo upload (same one-time token check as anon).
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'dashboard_wallpapers') then
      alter publication supabase_realtime add table public.dashboard_wallpapers;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications') then
      alter publication supabase_realtime add table public.notifications;
    end if;
  end if;
end $$;

create policy "public-submissions authenticated insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'public-submissions'
              and public.is_open_upload_token((storage.foldername(name))[1]));
