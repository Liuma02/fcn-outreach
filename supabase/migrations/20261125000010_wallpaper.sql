-- =====================================================================
-- 0010 Dashboard wallpaper: dashboard_wallpapers, wallpaper_history.
-- At most ONE published wallpaper. No published row = default background.
-- =====================================================================
create table public.dashboard_wallpapers (
  id               uuid primary key default gen_random_uuid(),
  storage_path     text not null unique,        -- bucket: wallpapers
  mobile_path      text,                        -- optimised smaller variant
  file_name        text not null,
  mime_type        text not null check (mime_type in ('image/jpeg','image/png','image/webp')),
  width            int,
  height           int,
  size_bytes       bigint,
  position_x       int not null default 50 check (position_x between 0 and 100),
  position_y       int not null default 50 check (position_y between 0 and 100),
  brightness       int not null default 100 check (brightness between 30 and 150),
  overlay_light    int not null default 55 check (overlay_light between 0 and 95),
  overlay_dark     int not null default 60 check (overlay_dark between 0 and 95),
  blur_px          int not null default 0 check (blur_px between 0 and 20),
  is_published     boolean not null default false,
  published_at     timestamptz,
  uploaded_by      uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  check (not (is_published and deleted_at is not null))
);
create unique index uq_one_published_wallpaper on public.dashboard_wallpapers((true)) where is_published;
create trigger trg_wallpapers_updated before update on public.dashboard_wallpapers
  for each row execute function public.set_updated_at();

create table public.wallpaper_history (
  id            uuid primary key default gen_random_uuid(),
  wallpaper_id  uuid references public.dashboard_wallpapers(id),
  action        text not null check (action in ('uploaded','settings_changed','published','unpublished','removed','restored_default')),
  details       jsonb not null default '{}',
  actor_id      uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index idx_wallpaper_history_created on public.wallpaper_history(created_at desc);
create trigger trg_wallpaper_history_append_only before update or delete on public.wallpaper_history
  for each row execute function public.forbid_modification();

create or replace function public.wallpaper_track()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.wallpaper_history(wallpaper_id, action, details)
    values (new.id, 'uploaded', jsonb_build_object('file_name', new.file_name, 'size_bytes', new.size_bytes));
  else
    if new.deleted_at is not null and old.deleted_at is null then
      insert into public.wallpaper_history(wallpaper_id, action) values (new.id, 'removed');
    elsif new.is_published and not old.is_published then
      insert into public.wallpaper_history(wallpaper_id, action) values (new.id, 'published');
    elsif old.is_published and not new.is_published then
      insert into public.wallpaper_history(wallpaper_id, action) values (new.id, 'unpublished');
    elsif (new.position_x, new.position_y, new.brightness, new.overlay_light, new.overlay_dark, new.blur_px)
          is distinct from (old.position_x, old.position_y, old.brightness, old.overlay_light, old.overlay_dark, old.blur_px) then
      insert into public.wallpaper_history(wallpaper_id, action, details)
      values (new.id, 'settings_changed', jsonb_build_object(
        'position_x', new.position_x, 'position_y', new.position_y, 'brightness', new.brightness,
        'overlay_light', new.overlay_light, 'overlay_dark', new.overlay_dark, 'blur_px', new.blur_px));
    end if;
  end if;
  return new;
end $$;
create trigger trg_wallpaper_track after insert or update on public.dashboard_wallpapers
  for each row execute function public.wallpaper_track();

create or replace function public.wallpaper_publish(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the Super Administrator can publish wallpapers'; end if;
  if not exists (select 1 from public.dashboard_wallpapers where id = p_id and deleted_at is null) then
    raise exception 'Wallpaper not found';
  end if;
  update public.dashboard_wallpapers set is_published = false, published_at = null where is_published and id <> p_id;
  update public.dashboard_wallpapers set is_published = true, published_at = now() where id = p_id;
end $$;

create or replace function public.wallpaper_restore_default()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the Super Administrator can change the wallpaper'; end if;
  update public.dashboard_wallpapers set is_published = false, published_at = null where is_published;
  insert into public.wallpaper_history(action) values ('restored_default');
end $$;

alter table public.dashboard_wallpapers enable row level security;
alter table public.wallpaper_history enable row level security;
create policy wallpaper_read on public.dashboard_wallpapers for select to authenticated
  using ((public.is_member() and is_published) or public.is_admin());
create policy wallpaper_insert on public.dashboard_wallpapers for insert to authenticated
  with check (public.is_admin() and not is_published);
create policy wallpaper_update on public.dashboard_wallpapers for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy wallpaper_history_read on public.wallpaper_history for select to authenticated using (public.is_admin());
