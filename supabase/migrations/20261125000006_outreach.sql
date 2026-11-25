-- =====================================================================
-- 0006 Outreach activities: outreach_activities,
-- outreach_activity_photos, outreach_participants.
-- Donations link to activities via donations.outreach_activity_id.
-- =====================================================================
create table public.outreach_activities (
  id                  uuid primary key default gen_random_uuid(),
  reference           text not null unique default public.next_reference('OUT'),
  name                text not null check (length(trim(name)) >= 2),
  description         text,
  activity_date       date not null,
  end_date            date,
  location            text,
  organising_members  text,
  resources_used      text,
  beneficiaries_count int check (beneficiaries_count is null or beneficiaries_count >= 0),
  outcomes            text,
  notes               text,
  status              public.review_status not null default 'pending',
  submitter_name      text,
  submitted_by        uuid references public.profiles(id) default auth.uid(),
  reviewed_by         uuid references public.profiles(id),
  reviewed_at         timestamptz,
  review_note         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  check (end_date is null or end_date >= activity_date)
);
create index idx_outreach_date on public.outreach_activities(activity_date desc) where deleted_at is null;
create trigger trg_outreach_updated before update on public.outreach_activities
  for each row execute function public.set_updated_at();

alter table public.donations
  add constraint fk_donation_activity foreign key (outreach_activity_id)
  references public.outreach_activities(id) on delete set null;
create index idx_donations_activity on public.donations(outreach_activity_id);

create or replace function public.guard_outreach_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.status is distinct from old.status then
    if not public.is_leader() then
      raise exception 'Only the Chairperson or an administrator can review activities';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end $$;
create trigger trg_outreach_guard before update on public.outreach_activities
  for each row execute function public.guard_outreach_update();

create table public.outreach_participants (
  id                   uuid primary key default gen_random_uuid(),
  activity_id          uuid not null references public.outreach_activities(id) on delete cascade,
  committee_member_id  uuid references public.committee_members(id),
  participant_name     text,
  role                 text not null default 'participant' check (role in ('organiser','participant','volunteer','partner')),
  created_at           timestamptz not null default now(),
  check (committee_member_id is not null or participant_name is not null)
);
create index idx_participants_activity on public.outreach_participants(activity_id);

create table public.outreach_activity_photos (
  id            uuid primary key default gen_random_uuid(),
  activity_id   uuid not null references public.outreach_activities(id) on delete cascade,
  storage_path  text not null unique,
  caption       text,
  is_cover      boolean not null default false,
  uploaded_by   uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index idx_outreach_photos_activity on public.outreach_activity_photos(activity_id);

alter table public.outreach_activities enable row level security;
alter table public.outreach_participants enable row level security;
alter table public.outreach_activity_photos enable row level security;

create policy outreach_read on public.outreach_activities for select to authenticated
  using (public.is_leader()
         or (public.is_member() and deleted_at is null and (status = 'approved' or submitted_by = auth.uid())));
create policy outreach_insert on public.outreach_activities for insert to authenticated
  with check (public.is_member() and submitted_by = auth.uid() and (status = 'pending' or public.is_leader()));
create policy outreach_update on public.outreach_activities for update to authenticated
  using (public.is_leader() or (submitted_by = auth.uid() and status = 'pending'))
  with check (public.is_member());

create policy participants_read on public.outreach_participants for select to authenticated
  using (exists (select 1 from public.outreach_activities a where a.id = activity_id));
create policy participants_write on public.outreach_participants for all to authenticated
  using (exists (select 1 from public.outreach_activities a where a.id = activity_id
                 and (public.is_leader() or (a.submitted_by = auth.uid() and a.status = 'pending'))))
  with check (exists (select 1 from public.outreach_activities a where a.id = activity_id
                 and (public.is_leader() or (a.submitted_by = auth.uid() and a.status = 'pending'))));

create policy ophotos_read on public.outreach_activity_photos for select to authenticated
  using ((deleted_at is null and exists (select 1 from public.outreach_activities a where a.id = activity_id))
         or public.is_leader());
create policy ophotos_insert on public.outreach_activity_photos for insert to authenticated
  with check (public.is_member() and uploaded_by = auth.uid()
              and exists (select 1 from public.outreach_activities a where a.id = activity_id));
create policy ophotos_update on public.outreach_activity_photos for update to authenticated
  using (public.is_leader() or uploaded_by = auth.uid()) with check (public.is_member());
