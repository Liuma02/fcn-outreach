-- =====================================================================
-- 0007 Document repository: documents, document_categories.
-- Version history: uploading a new version inserts a row whose
-- supersedes_id points at the previous one; the previous row is kept
-- with is_current = false.
-- =====================================================================
create type public.doc_visibility as enum ('committee', 'leadership', 'finance');

create table public.document_categories (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null unique,
  default_visibility public.doc_visibility not null default 'committee',
  sort_order         int not null default 0,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now()
);

create table public.documents (
  id             uuid primary key default gen_random_uuid(),
  title          text not null check (length(trim(title)) >= 2),
  description    text,
  category_id    uuid references public.document_categories(id),
  visibility     public.doc_visibility not null default 'committee',
  document_date  date,
  storage_path   text not null unique,
  file_name      text not null,
  mime_type      text,
  size_bytes     bigint check (size_bytes is null or size_bytes >= 0),
  version        int not null default 1,
  supersedes_id  uuid references public.documents(id),
  is_current     boolean not null default true,
  status         public.review_status not null default 'approved',
  meeting_id     uuid references public.meetings(id) on delete set null,
  activity_id    uuid references public.outreach_activities(id) on delete set null,
  submitter_name text,
  uploaded_by    uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
create index idx_documents_cat on public.documents(category_id) where deleted_at is null;
create index idx_documents_date on public.documents(document_date desc);
create index idx_documents_search on public.documents
  using gin (to_tsvector('english', title || ' ' || coalesce(description, '')));
create unique index uq_documents_one_successor on public.documents(supersedes_id) where supersedes_id is not null;
create trigger trg_documents_updated before update on public.documents
  for each row execute function public.set_updated_at();

create or replace function public.documents_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_prev int;
begin
  -- committee uploads enter review and are limited to committee visibility
  if auth.uid() is not null and not (public.is_leader() or public.is_finance()) then
    new.status := 'pending';
    new.visibility := 'committee';
  end if;
  if new.supersedes_id is not null then
    select version into v_prev from public.documents where id = new.supersedes_id;
    new.version := coalesce(v_prev, 0) + 1;
    update public.documents set is_current = false where id = new.supersedes_id;
  end if;
  return new;
end $$;
create trigger trg_documents_before_insert before insert on public.documents
  for each row execute function public.documents_before_insert();

create or replace function public.can_see_visibility(v public.doc_visibility)
returns boolean language sql stable security definer set search_path = public as $$
  select case v
    when 'committee'  then public.is_member()
    when 'leadership' then public.is_leader() or public.is_finance()
    when 'finance'    then public.can_view_finance_detail()
  end
$$;

alter table public.document_categories enable row level security;
alter table public.documents enable row level security;

create policy doccat_read on public.document_categories for select to authenticated using (public.is_member());
create policy doccat_write on public.document_categories for all to authenticated
  using (public.is_leader()) with check (public.is_leader());

create policy documents_read on public.documents for select to authenticated
  using (public.is_leader()
         or (deleted_at is null and public.can_see_visibility(visibility)
             and (status = 'approved' or uploaded_by = auth.uid())));
create policy documents_insert on public.documents for insert to authenticated
  with check (public.is_member() and uploaded_by = auth.uid());
create policy documents_update on public.documents for update to authenticated
  using (public.is_leader() or (public.is_finance() and visibility = 'finance'))
  with check (public.is_leader() or public.is_finance());
