-- =====================================================================
-- 0017 Login page wallpapers: a rotating set of background images
-- shown on the sign-in page. Managed by the Super Administrator only.
-- * The images are shown before anyone signs in, so they live in a
--   PUBLIC bucket ('login-wallpapers'). Upload only images meant to be
--   seen by anyone who opens the login page.
-- * Rows are soft-deleted; changes are recorded in wallpaper_history.
-- =====================================================================
create table public.login_wallpapers (
  id             uuid primary key default gen_random_uuid(),
  storage_path   text not null unique,          -- bucket: login-wallpapers
  mobile_path    text,
  file_name      text not null,
  width          int,
  height         int,
  size_bytes     bigint,
  sort_order     int not null default 0,
  is_active      boolean not null default true,
  position_x     int not null default 50 check (position_x between 0 and 100),
  position_y     int not null default 50 check (position_y between 0 and 100),
  brightness     int not null default 100 check (brightness between 30 and 150),
  overlay_light  int not null default 45 check (overlay_light between 0 and 95),
  overlay_dark   int not null default 55 check (overlay_dark between 0 and 95),
  uploaded_by    uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
create index idx_login_wallpapers_order on public.login_wallpapers(sort_order, created_at) where deleted_at is null;
create trigger trg_login_wallpapers_updated before update on public.login_wallpapers
  for each row execute function public.set_updated_at();

alter table public.login_wallpapers enable row level security;
-- Visitors cannot call is_admin(), so they get their own policy.
create policy login_wallpaper_anon_read on public.login_wallpapers for select to anon
  using (is_active and deleted_at is null);
create policy login_wallpaper_member_read on public.login_wallpapers for select to authenticated
  using ((is_active and deleted_at is null) or public.is_admin());
create policy login_wallpaper_insert on public.login_wallpapers for insert to authenticated
  with check (public.is_admin());
create policy login_wallpaper_update on public.login_wallpapers for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- No DELETE policy: removal is a soft delete (deleted_at).

-- History: reuse wallpaper_history with login-specific actions.
alter table public.wallpaper_history drop constraint if exists wallpaper_history_action_check;
alter table public.wallpaper_history add constraint wallpaper_history_action_check check (action in (
  'uploaded','settings_changed','published','unpublished','removed','restored_default',
  'login_uploaded','login_enabled','login_disabled','login_removed','login_settings_changed'));

create or replace function public.login_wallpaper_track()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.wallpaper_history(action, details)
    values ('login_uploaded', jsonb_build_object('login_wallpaper_id', new.id, 'file_name', new.file_name));
  elsif new.deleted_at is not null and old.deleted_at is null then
    insert into public.wallpaper_history(action, details) values ('login_removed', jsonb_build_object('login_wallpaper_id', new.id, 'file_name', new.file_name));
  elsif new.is_active is distinct from old.is_active then
    insert into public.wallpaper_history(action, details)
    values (case when new.is_active then 'login_enabled' else 'login_disabled' end, jsonb_build_object('login_wallpaper_id', new.id, 'file_name', new.file_name));
  elsif (new.position_x, new.position_y, new.brightness, new.overlay_light, new.overlay_dark, new.sort_order)
        is distinct from (old.position_x, old.position_y, old.brightness, old.overlay_light, old.overlay_dark, old.sort_order) then
    insert into public.wallpaper_history(action, details)
    values ('login_settings_changed', jsonb_build_object('login_wallpaper_id', new.id, 'file_name', new.file_name));
  end if;
  return new;
end $$;
create trigger trg_login_wallpaper_track after insert or update on public.login_wallpapers
  for each row execute function public.login_wallpaper_track();
revoke all on function public.login_wallpaper_track() from public, anon, authenticated;

-- Public bucket: files are served by public URL. No SELECT policy, so the
-- bucket cannot be listed through the API; only admins can write.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('login-wallpapers', 'login-wallpapers', true, 12582912, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "login-wallpapers insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'login-wallpapers' and public.is_admin());
create policy "login-wallpapers update" on storage.objects for update to authenticated
  using (bucket_id = 'login-wallpapers' and public.is_admin());
create policy "login-wallpapers delete" on storage.objects for delete to authenticated
  using (bucket_id = 'login-wallpapers' and public.is_admin());

-- Rotation settings, readable by the login page.
insert into public.system_settings (key, value, description, is_public) values
  ('login.wallpapers', jsonb_build_object('interval_seconds', 8, 'enabled', true),
   'Login page wallpaper rotation (seconds between images)', true)
on conflict (key) do nothing;
