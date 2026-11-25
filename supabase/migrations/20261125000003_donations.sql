-- =====================================================================
-- 0003 Donations repository
-- donations, donation_categories, donation_items, donation_photos,
-- donation_documents, donation_verifications
--
-- Financial donations do NOT touch the balance by themselves. When the
-- Treasurer verifies a financial donation, a single ledger entry is
-- created in financial_transactions (unique donation_id => no double count).
-- =====================================================================

create type public.donation_kind as enum ('financial', 'non_financial');
create type public.submission_source as enum ('committee', 'public_portal', 'staff');

create table public.donation_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  kind        public.donation_kind,       -- null = applies to both
  description text,
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (name)
);

create table public.donations (
  id                    uuid primary key default gen_random_uuid(),
  reference             text not null unique default public.next_reference('DON'),
  kind                  public.donation_kind not null,
  title                 text not null check (length(trim(title)) between 2 and 200),
  description           text,
  donor_name            text,
  donor_organisation    text,
  donor_email           text,          -- confidential: never shown publicly
  donor_phone           text,          -- confidential
  donor_is_anonymous    boolean not null default false,
  date_received         date,
  category_id           uuid references public.donation_categories(id),
  quantity              numeric(12,2) check (quantity is null or quantity >= 0),
  unit                  text,
  estimated_value       numeric(14,2) check (estimated_value is null or estimated_value >= 0),
  amount                numeric(14,2) check (amount is null or amount > 0),   -- financial only
  currency              char(3) not null default 'NAD',
  payment_method        text,
  intended_purpose      text,
  delivery_arrangement  text,
  notes                 text,
  status                public.review_status not null default 'pending',
  source                public.submission_source not null default 'committee',
  submitter_name        text,          -- optional free text on shared login; NOT an identity
  submitted_by          uuid references public.profiles(id),  -- auth account (may be shared)
  outreach_activity_id  uuid,          -- FK added in 0006
  public_upload_token   uuid unique,   -- lets an anonymous donor attach photos once
  reviewed_by           uuid references public.profiles(id),
  reviewed_at           timestamptz,
  review_note           text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  deleted_at            timestamptz,
  check (kind = 'non_financial' or amount is not null)
);
create index idx_donations_status on public.donations(status) where deleted_at is null;
create index idx_donations_date on public.donations(date_received desc);
create index idx_donations_kind on public.donations(kind);
create index idx_donations_category on public.donations(category_id);
create trigger trg_donations_updated before update on public.donations
  for each row execute function public.set_updated_at();

create table public.donation_items (
  id               uuid primary key default gen_random_uuid(),
  donation_id      uuid not null references public.donations(id) on delete cascade,
  item_name        text not null,
  quantity         numeric(12,2) not null default 1 check (quantity > 0),
  unit             text,
  estimated_value  numeric(14,2) check (estimated_value is null or estimated_value >= 0),
  created_at       timestamptz not null default now()
);
create index idx_donation_items_donation on public.donation_items(donation_id);

create table public.donation_photos (
  id            uuid primary key default gen_random_uuid(),
  donation_id   uuid not null references public.donations(id) on delete cascade,
  storage_path  text not null unique,      -- bucket: donation-media OR public-submissions
  bucket        text not null default 'donation-media',
  caption       text,
  is_cover      boolean not null default false,
  uploaded_by   uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index idx_donation_photos_donation on public.donation_photos(donation_id);

create table public.donation_documents (
  id            uuid primary key default gen_random_uuid(),
  donation_id   uuid not null references public.donations(id) on delete cascade,
  storage_path  text not null unique,
  file_name     text not null,
  mime_type     text,
  size_bytes    bigint,
  uploaded_by   uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

-- Every status change, appended by trigger. Never edited.
create table public.donation_verifications (
  id           uuid primary key default gen_random_uuid(),
  donation_id  uuid not null references public.donations(id) on delete cascade,
  from_status  public.review_status,
  to_status    public.review_status not null,
  note         text,
  acted_by     uuid references public.profiles(id),
  created_at   timestamptz not null default now()
);
create index idx_donation_verif_donation on public.donation_verifications(donation_id);
create trigger trg_donverif_append_only before update or delete on public.donation_verifications
  for each row execute function public.forbid_modification();

create or replace function public.track_donation_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.donation_verifications(donation_id, from_status, to_status, note, acted_by)
    values (new.id, null, new.status, 'Submitted', auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.donation_verifications(donation_id, from_status, to_status, note, acted_by)
    values (new.id, old.status, new.status, new.review_note, auth.uid());
  end if;
  return new;
end $$;
create trigger trg_donation_status after insert or update on public.donations
  for each row execute function public.track_donation_status();

-- Only reviewers can move status; financial donations only by Treasurer.
-- Members may still edit their own PENDING submissions' details.
create or replace function public.guard_donation_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- service role / migrations
  if new.status is distinct from old.status then
    if new.kind = 'financial' and not public.is_finance() then
      raise exception 'Only the Treasurer can verify financial donations';
    end if;
    if new.kind = 'non_financial' and not (public.is_leader() or public.is_finance()) then
      raise exception 'Only the Chairperson or an administrator can review donations';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  if old.status = 'approved' and not public.is_leader() and not public.is_finance() then
    raise exception 'Approved donations can only be changed by leadership';
  end if;
  if new.kind is distinct from old.kind or new.reference is distinct from old.reference then
    raise exception 'Donation kind and reference are immutable';
  end if;
  if old.kind = 'financial' and old.status = 'approved' and
     (new.amount is distinct from old.amount) then
    raise exception 'Amount of a verified financial donation cannot change; use a financial adjustment';
  end if;
  return new;
end $$;
create trigger trg_donation_guard before update on public.donations
  for each row execute function public.guard_donation_update();

-- ---------- RLS -----------------------------------------------------
alter table public.donation_categories enable row level security;
alter table public.donations enable row level security;
alter table public.donation_items enable row level security;
alter table public.donation_photos enable row level security;
alter table public.donation_documents enable row level security;
alter table public.donation_verifications enable row level security;

create policy doncat_read on public.donation_categories for select to anon, authenticated
  using (is_active or public.is_member());
create policy doncat_admin on public.donation_categories for all to authenticated
  using (public.is_leader()) with check (public.is_leader());

-- Members see approved records + their own account's submissions;
-- reviewers see everything.
create policy donations_read on public.donations for select to authenticated
  using (
    public.is_leader() or public.is_finance()
    or (public.is_member() and deleted_at is null and (status = 'approved' or submitted_by = auth.uid()))
  );
create policy donations_insert on public.donations for insert to authenticated
  with check (public.is_member() and submitted_by = auth.uid() and status = 'pending'
              and source in ('committee','staff'));
create policy donations_update on public.donations for update to authenticated
  using (
    public.is_leader() or public.is_finance()
    or (public.is_member() and submitted_by = auth.uid() and status = 'pending')
  )
  with check (public.is_member());

create policy donitems_read on public.donation_items for select to authenticated
  using (exists (select 1 from public.donations d where d.id = donation_id));
create policy donitems_write on public.donation_items for all to authenticated
  using (exists (select 1 from public.donations d where d.id = donation_id
                 and (public.is_leader() or d.submitted_by = auth.uid() and d.status = 'pending')))
  with check (exists (select 1 from public.donations d where d.id = donation_id
                 and (public.is_leader() or d.submitted_by = auth.uid() and d.status = 'pending')));

create policy donphotos_read on public.donation_photos for select to authenticated
  using (deleted_at is null and exists (select 1 from public.donations d where d.id = donation_id)
         or public.is_leader());
create policy donphotos_insert on public.donation_photos for insert to authenticated
  with check (public.is_member() and uploaded_by = auth.uid()
              and exists (select 1 from public.donations d where d.id = donation_id));
create policy donphotos_update on public.donation_photos for update to authenticated
  using (public.is_leader() or uploaded_by = auth.uid()) with check (public.is_member());

create policy dondocs_read on public.donation_documents for select to authenticated
  using (deleted_at is null and exists (select 1 from public.donations d where d.id = donation_id)
         or public.is_leader());
create policy dondocs_insert on public.donation_documents for insert to authenticated
  with check (public.is_member() and uploaded_by = auth.uid()
              and exists (select 1 from public.donations d where d.id = donation_id));
create policy dondocs_update on public.donation_documents for update to authenticated
  using (public.is_leader() or uploaded_by = auth.uid()) with check (public.is_member());

create policy donverif_read on public.donation_verifications for select to authenticated
  using (exists (select 1 from public.donations d where d.id = donation_id));
