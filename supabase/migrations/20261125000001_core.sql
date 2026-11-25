-- =====================================================================
-- FCN Outreach — 0001 Core system
-- profiles, user_roles, system_settings, user_preferences,
-- activity_logs, notifications + shared helper functions.
-- Timezone: Africa/Windhoek. Currency: NAD.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Enums ----------------------------------------------------
create type public.app_role as enum ('super_admin', 'chairperson', 'treasurer', 'committee');
create type public.account_type as enum ('individual', 'shared');
create type public.account_status as enum ('active', 'suspended', 'disabled');
create type public.review_status as enum ('pending', 'under_review', 'approved', 'rejected');
create type public.theme_mode as enum ('light', 'dark', 'system');

-- ---------- Generic helpers -----------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Today's date in the application timezone.
create or replace function public.app_today()
returns date language sql stable as $$
  select (now() at time zone 'Africa/Windhoek')::date
$$;

-- Human-readable, unique reference numbers e.g. FCN-CON-2026-000123
create sequence if not exists public.reference_seq;
create or replace function public.next_reference(prefix text)
returns text language sql volatile as $$
  select 'FCN-' || prefix || '-' || to_char(public.app_today(), 'YYYY') || '-' ||
         lpad(nextval('public.reference_seq')::text, 6, '0')
$$;

-- ---------- Profiles -------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  full_name     text not null default '',
  email         text,
  phone         text,
  account_type  public.account_type not null default 'individual',
  status        public.account_status not null default 'active',
  last_seen_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------- Roles ----------------------------------------------------
create table public.user_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role        public.app_role not null,
  granted_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  unique (user_id, role)
);
create index idx_user_roles_user on public.user_roles(user_id);

-- Role helpers. SECURITY DEFINER so RLS policies can call them without
-- recursion; search_path pinned to avoid hijacking.
create or replace function public.has_role(r public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role = r and p.status = 'active'
  )
$$;

create or replace function public.has_any_role(rs public.app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role = any(rs) and p.status = 'active'
  )
$$;

-- Any active committee-side account (all four roles).
create or replace function public.is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(array['super_admin','chairperson','treasurer','committee']::public.app_role[])
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('super_admin')
$$;

-- Leadership = can approve / oversee.
create or replace function public.is_leader()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(array['super_admin','chairperson']::public.app_role[])
$$;

create or replace function public.is_finance()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('treasurer')
$$;

-- Read-only financial oversight (no write).
create or replace function public.can_view_finance_detail()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(array['super_admin','chairperson','treasurer']::public.app_role[])
$$;

create or replace function public.my_roles()
returns public.app_role[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(role order by role), '{}') from public.user_roles where user_id = auth.uid()
$$;

-- Auto-create a profile when an auth user is created.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  insert into public.user_preferences (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

-- ---------- System settings -----------------------------------------
-- Non-secret configuration only. Integration SECRETS live in Supabase
-- Edge Function secrets, never in this table.
create table public.system_settings (
  key          text primary key,
  value        jsonb not null,
  description  text,
  is_public    boolean not null default false,  -- readable by anonymous visitors (portal)
  updated_by   uuid references public.profiles(id),
  updated_at   timestamptz not null default now()
);
create trigger trg_settings_updated before update on public.system_settings
  for each row execute function public.set_updated_at();

-- ---------- User preferences ----------------------------------------
create table public.user_preferences (
  user_id       uuid primary key references public.profiles(id) on delete cascade,
  theme         public.theme_mode,           -- null = use global default
  accent_color  text check (accent_color is null or accent_color ~ '^#[0-9a-fA-F]{6}$'),
  compact_mode  boolean not null default false,
  updated_at    timestamptz not null default now()
);
create trigger trg_prefs_updated before update on public.user_preferences
  for each row execute function public.set_updated_at();

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Activity logs (append-only) ------------------------------
create table public.activity_logs (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid references public.profiles(id),
  actor_label  text,            -- e.g. optional submitter name on shared login
  action       text not null,   -- e.g. 'donation.create'
  entity_type  text,
  entity_id    uuid,
  details      jsonb not null default '{}',
  created_at   timestamptz not null default now()
);
create index idx_activity_created on public.activity_logs(created_at desc);
create index idx_activity_entity on public.activity_logs(entity_type, entity_id);

create or replace function public.log_activity(p_action text, p_entity_type text, p_entity_id uuid,
  p_details jsonb default '{}', p_actor_label text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.activity_logs(actor_id, actor_label, action, entity_type, entity_id, details)
  values (auth.uid(), p_actor_label, p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'));
$$;

-- Generic append-only guard.
create or replace function public.forbid_modification()
returns trigger language plpgsql as $$
begin
  raise exception '% is append-only; % is not permitted', tg_table_name, tg_op
    using errcode = 'P0001';
end $$;
create trigger trg_activity_append_only before update or delete on public.activity_logs
  for each row execute function public.forbid_modification();

-- ---------- In-app notifications ------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references public.profiles(id) on delete cascade, -- null = broadcast to role
  target_role public.app_role,
  title       text not null,
  body        text,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  check (user_id is not null or target_role is not null)
);
create index idx_notifications_user on public.notifications(user_id, read_at);

-- ---------- RLS -----------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.system_settings enable row level security;
alter table public.user_preferences enable row level security;
alter table public.activity_logs enable row level security;
alter table public.notifications enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_member());
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_admin_update on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Users may not change their own account_type/status.
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null and
     (new.account_type is distinct from old.account_type or new.status is distinct from old.status) then
    raise exception 'Only the Super Administrator may change account type or status';
  end if;
  return new;
end $$;
create trigger trg_profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

create policy roles_select on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_member());
create policy roles_admin_all on public.user_roles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy settings_public_read on public.system_settings for select to anon
  using (is_public);
create policy settings_member_read on public.system_settings for select to authenticated
  using (is_public or public.is_member());
create policy settings_admin_write on public.system_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy prefs_self on public.user_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy activity_read on public.activity_logs for select to authenticated
  using (public.is_leader() or actor_id = auth.uid());
-- Inserts happen only through log_activity() / triggers (security definer).

create policy notif_read on public.notifications for select to authenticated
  using (user_id = auth.uid() or (target_role is not null and public.has_role(target_role)));
create policy notif_mark_read on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notif_admin_insert on public.notifications for insert to authenticated
  with check (public.is_leader() or public.is_finance());
