-- =====================================================================
-- 0002 Members and administration
-- committee_members  = the human roster (may or may not have a login)
-- member_access      = links a roster entry to an individual auth account
--                      (future individual logins; the shared committee
--                      login is NOT linked to any one member)
-- invitations        = pending account invitations sent by the admin
-- =====================================================================

create table public.committee_members (
  id           uuid primary key default gen_random_uuid(),
  full_name    text not null check (length(trim(full_name)) > 0),
  position     text,                 -- e.g. Secretary, Member
  email        text,
  phone        text,                 -- E.164 preferred, used for SMS/WhatsApp
  whatsapp     text,
  is_active    boolean not null default true,
  joined_on    date,
  notes        text,
  created_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index idx_members_active on public.committee_members(is_active) where deleted_at is null;
create trigger trg_members_updated before update on public.committee_members
  for each row execute function public.set_updated_at();

create table public.member_access (
  id                   uuid primary key default gen_random_uuid(),
  committee_member_id  uuid not null references public.committee_members(id) on delete cascade,
  user_id              uuid not null references public.profiles(id) on delete cascade,
  granted_by           uuid references public.profiles(id),
  created_at           timestamptz not null default now(),
  unique (committee_member_id),
  unique (user_id)
);

create table public.invitations (
  id           uuid primary key default gen_random_uuid(),
  email        text not null,
  role         public.app_role not null,
  full_name    text,
  invited_by   uuid references public.profiles(id),
  status       text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  expires_at   timestamptz not null default now() + interval '7 days',
  accepted_at  timestamptz,
  created_at   timestamptz not null default now()
);
create unique index uq_invitation_pending on public.invitations(lower(email)) where status = 'pending';

alter table public.committee_members enable row level security;
alter table public.member_access enable row level security;
alter table public.invitations enable row level security;

create policy members_read on public.committee_members for select to authenticated
  using (public.is_member() and deleted_at is null or public.is_admin());
create policy members_write on public.committee_members for insert to authenticated
  with check (public.is_leader());
create policy members_update on public.committee_members for update to authenticated
  using (public.is_leader()) with check (public.is_leader());

create policy access_read on public.member_access for select to authenticated
  using (public.is_member());
create policy access_admin on public.member_access for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy invitations_admin on public.invitations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- One-time bootstrap / admin role assignment by email.
-- Executable ONLY by the database owner (SQL editor) or service role.
create or replace function public.admin_assign_role(p_email text, p_role public.app_role,
  p_account_type public.account_type default 'individual')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(p_email);
  if v_id is null then raise exception 'No auth user with email %', p_email; end if;
  insert into public.profiles(id, email) values (v_id, p_email) on conflict (id) do nothing;
  update public.profiles set account_type = p_account_type where id = v_id;
  insert into public.user_roles(user_id, role) values (v_id, p_role) on conflict do nothing;
  return v_id;
end $$;
revoke all on function public.admin_assign_role(text, public.app_role, public.account_type) from public, anon, authenticated;
