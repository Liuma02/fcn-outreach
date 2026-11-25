-- =====================================================================
-- 0005 Meetings: meetings, meeting_attendance, meeting_agendas,
-- meeting_minutes, meeting_attachments
-- Times stored as timestamptz; UI renders in Africa/Windhoek.
-- =====================================================================
create type public.meeting_status as enum ('scheduled', 'rescheduled', 'held', 'cancelled');
create type public.attendance_status as enum ('present', 'absent', 'apologies', 'late');

create table public.meetings (
  id                 uuid primary key default gen_random_uuid(),
  title              text not null check (length(trim(title)) >= 2),
  description        text,
  meeting_type       text not null default 'committee' check (meeting_type in ('committee','special','planning','outreach','other')),
  location           text,
  online_link        text,
  starts_at          timestamptz not null,
  ends_at            timestamptz,
  status             public.meeting_status not null default 'scheduled',
  original_starts_at timestamptz,
  cancel_reason      text,
  reminders_enabled  boolean not null default true,
  created_by         uuid references public.profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  check (ends_at is null or ends_at > starts_at),
  check (status <> 'cancelled' or cancel_reason is not null)
);
create index idx_meetings_starts on public.meetings(starts_at) where deleted_at is null;
create trigger trg_meetings_updated before update on public.meetings
  for each row execute function public.set_updated_at();

create or replace function public.meeting_track_reschedule()
returns trigger language plpgsql as $$
begin
  if new.starts_at <> old.starts_at and old.status in ('scheduled','rescheduled') then
    new.original_starts_at := coalesce(old.original_starts_at, old.starts_at);
    if new.status = old.status then new.status := 'rescheduled'; end if;
  end if;
  return new;
end $$;
create trigger trg_meetings_reschedule before update on public.meetings
  for each row execute function public.meeting_track_reschedule();

create table public.meeting_agendas (
  id           uuid primary key default gen_random_uuid(),
  meeting_id   uuid not null references public.meetings(id) on delete cascade,
  position     int not null default 0,
  item         text not null,
  presenter    text,
  duration_min int check (duration_min is null or duration_min > 0),
  notes        text,
  created_at   timestamptz not null default now()
);
create index idx_agenda_meeting on public.meeting_agendas(meeting_id, position);

create table public.meeting_attendance (
  id                   uuid primary key default gen_random_uuid(),
  meeting_id           uuid not null references public.meetings(id) on delete cascade,
  committee_member_id  uuid references public.committee_members(id),
  guest_name           text,
  status               public.attendance_status not null default 'present',
  note                 text,
  recorded_by          uuid references public.profiles(id) default auth.uid(),
  created_at           timestamptz not null default now(),
  check (committee_member_id is not null or guest_name is not null),
  unique (meeting_id, committee_member_id)
);

create table public.meeting_minutes (
  id           uuid primary key default gen_random_uuid(),
  meeting_id   uuid not null unique references public.meetings(id) on delete cascade,
  content      text not null,
  resolutions  text,
  action_items text,
  is_approved  boolean not null default false,
  approved_at  timestamptz,
  recorded_by  uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger trg_minutes_updated before update on public.meeting_minutes
  for each row execute function public.set_updated_at();

create table public.meeting_attachments (
  id           uuid primary key default gen_random_uuid(),
  meeting_id   uuid not null references public.meetings(id) on delete cascade,
  storage_path text not null unique,
  file_name    text not null,
  mime_type    text,
  size_bytes   bigint,
  uploaded_by  uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

alter table public.meetings enable row level security;
alter table public.meeting_agendas enable row level security;
alter table public.meeting_attendance enable row level security;
alter table public.meeting_minutes enable row level security;
alter table public.meeting_attachments enable row level security;

create policy meetings_read on public.meetings for select to authenticated
  using ((public.is_member() and deleted_at is null) or public.is_leader());
create policy meetings_insert on public.meetings for insert to authenticated with check (public.is_leader());
create policy meetings_update on public.meetings for update to authenticated
  using (public.is_leader()) with check (public.is_leader());

create policy agenda_read on public.meeting_agendas for select to authenticated using (public.is_member());
create policy agenda_write on public.meeting_agendas for all to authenticated
  using (public.is_leader()) with check (public.is_leader());
create policy attend_read on public.meeting_attendance for select to authenticated using (public.is_member());
create policy attend_write on public.meeting_attendance for all to authenticated
  using (public.is_leader()) with check (public.is_leader());
-- Draft minutes: leadership only. Approved minutes: all members.
create policy minutes_read on public.meeting_minutes for select to authenticated
  using (public.is_leader() or (public.is_member() and is_approved));
create policy minutes_write on public.meeting_minutes for all to authenticated
  using (public.is_leader()) with check (public.is_leader());
create policy matt_read on public.meeting_attachments for select to authenticated
  using ((public.is_member() and deleted_at is null) or public.is_leader());
create policy matt_insert on public.meeting_attachments for insert to authenticated with check (public.is_leader());
create policy matt_update on public.meeting_attachments for update to authenticated
  using (public.is_leader()) with check (public.is_leader());
