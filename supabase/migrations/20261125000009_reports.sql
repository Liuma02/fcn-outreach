-- =====================================================================
-- 0009 Reporting.
-- report_archives stores every generated report (monthly, quarterly,
-- annual, custom) with a frozen data snapshot + optional PDF.
-- monthly_reports / annual_reports are VIEWS over it (no duplicate tables).
-- report_data() builds report content ONLY from verified/approved records,
-- reusing fin_summary() so dashboards and reports always agree.
-- =====================================================================
create type public.report_period as enum ('monthly', 'quarterly', 'annual', 'custom');

create table public.report_archives (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  period_type    public.report_period not null,
  scope          text not null default 'comprehensive'
                   check (scope in ('comprehensive','financial','donations','outreach','meetings')),
  period_start   date not null,
  period_end     date not null,
  snapshot       jsonb not null,          -- data exactly as generated
  narrative      jsonb not null default '{}',  -- highlights, developments, outstanding, recommendations
  pdf_path       text,                    -- bucket: reports
  status         text not null default 'draft' check (status in ('draft','published','archived')),
  generated_by   uuid references public.profiles(id) default auth.uid(),
  generated_at   timestamptz not null default now(),
  published_at   timestamptz,
  updated_at     timestamptz not null default now(),
  check (period_end >= period_start)
);
create index idx_reports_period on public.report_archives(period_type, period_start desc);
create trigger trg_reports_updated before update on public.report_archives
  for each row execute function public.set_updated_at();

create view public.monthly_reports with (security_invoker = true) as
  select * from public.report_archives where period_type = 'monthly';
create view public.annual_reports with (security_invoker = true) as
  select * from public.report_archives where period_type = 'annual';

-- Snapshot is frozen once published.
create or replace function public.guard_report_update()
returns trigger language plpgsql as $$
begin
  if old.status = 'published' and new.snapshot <> old.snapshot then
    raise exception 'A published report snapshot cannot be changed; generate a new report';
  end if;
  if new.status = 'published' and old.status <> 'published' then new.published_at := now(); end if;
  return new;
end $$;
create trigger trg_reports_guard before update on public.report_archives
  for each row execute function public.guard_report_update();

alter table public.report_archives enable row level security;
create policy reports_read on public.report_archives for select to authenticated
  using (public.is_leader() or public.is_finance() or (public.is_member() and status = 'published'));
create policy reports_insert on public.report_archives for insert to authenticated
  with check (public.is_leader() or public.is_finance());
create policy reports_update on public.report_archives for update to authenticated
  using (public.is_leader() or public.is_finance()) with check (public.is_leader() or public.is_finance());

create or replace function public.report_data(p_start date, p_end date, p_scope text default 'comprehensive')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := jsonb_build_object('period_start', p_start, 'period_end', p_end, 'scope', p_scope,
                                'generated_at', now(), 'timezone', 'Africa/Windhoek', 'currency', 'NAD');
  v_show_donor boolean := public.is_leader() or public.is_finance();
begin
  if not (public.is_leader() or public.is_finance()) then
    raise exception 'Only the Chairperson, Treasurer or Super Administrator can generate reports';
  end if;

  if p_scope in ('comprehensive', 'financial') then
    v := v || jsonb_build_object('financial', public.fin_summary(p_start, p_end));
    v := v || jsonb_build_object('adjustments', coalesce((
      select jsonb_agg(jsonb_build_object('reference', t.reference, 'date', t.transaction_date,
        'description', t.description, 'amount', t.direction * t.amount) order by t.transaction_date)
      from public.financial_transactions t
      where t.entry_type in ('reversal','adjustment') and t.status = 'verified' and t.voided_at is null
        and t.transaction_date between p_start and p_end), '[]'));
  end if;

  if p_scope in ('comprehensive', 'donations') then
    v := v || jsonb_build_object('donations', jsonb_build_object(
      'financial_count', (select count(*) from public.donations where kind = 'financial' and status = 'approved'
                          and deleted_at is null and date_received between p_start and p_end),
      'financial_total', (select coalesce(sum(amount), 0) from public.donations where kind = 'financial'
                          and status = 'approved' and deleted_at is null and date_received between p_start and p_end),
      'non_financial_count', (select count(*) from public.donations where kind = 'non_financial' and status = 'approved'
                          and deleted_at is null and date_received between p_start and p_end),
      'non_financial_estimated_value', (select coalesce(sum(estimated_value), 0) from public.donations
                          where kind = 'non_financial' and status = 'approved' and deleted_at is null
                          and date_received between p_start and p_end),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'reference', d.reference, 'title', d.title, 'kind', d.kind, 'date', d.date_received,
          'donor', case when d.donor_is_anonymous then 'Anonymous'
                        when v_show_donor then coalesce(d.donor_organisation, d.donor_name) else 'Withheld' end,
          'category', c.name, 'quantity', d.quantity, 'unit', d.unit,
          'estimated_value', d.estimated_value, 'amount', d.amount,
          'photo_count', (select count(*) from public.donation_photos p where p.donation_id = d.id and p.deleted_at is null),
          'cover_photo', (select jsonb_build_object('bucket', p.bucket, 'path', p.storage_path) from public.donation_photos p
                          where p.donation_id = d.id and p.deleted_at is null order by p.is_cover desc, p.created_at limit 1)
        ) order by d.date_received)
        from public.donations d left join public.donation_categories c on c.id = d.category_id
        where d.status = 'approved' and d.deleted_at is null and d.date_received between p_start and p_end), '[]')));
  end if;

  if p_scope in ('comprehensive', 'outreach') then
    v := v || jsonb_build_object('outreach', coalesce((
      select jsonb_agg(jsonb_build_object('reference', a.reference, 'name', a.name, 'date', a.activity_date,
        'location', a.location, 'outcomes', a.outcomes, 'beneficiaries', a.beneficiaries_count,
        'participants', (select count(*) from public.outreach_participants p where p.activity_id = a.id),
        'photo_count', (select count(*) from public.outreach_activity_photos p where p.activity_id = a.id and p.deleted_at is null),
        'cover_photo', (select p.storage_path from public.outreach_activity_photos p where p.activity_id = a.id
                        and p.deleted_at is null order by p.is_cover desc, p.created_at limit 1)
      ) order by a.activity_date)
      from public.outreach_activities a
      where a.status = 'approved' and a.deleted_at is null and a.activity_date between p_start and p_end), '[]'));
  end if;

  if p_scope in ('comprehensive', 'meetings') then
    v := v || jsonb_build_object('meetings', jsonb_build_object(
      'scheduled', (select count(*) from public.meetings m where m.deleted_at is null
                    and (m.starts_at at time zone 'Africa/Windhoek')::date between p_start and p_end),
      'held', (select count(*) from public.meetings m where m.deleted_at is null and m.status = 'held'
                    and (m.starts_at at time zone 'Africa/Windhoek')::date between p_start and p_end),
      'cancelled', (select count(*) from public.meetings m where m.deleted_at is null and m.status = 'cancelled'
                    and (m.starts_at at time zone 'Africa/Windhoek')::date between p_start and p_end),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('title', m.title, 'starts_at', m.starts_at, 'status', m.status,
          'location', m.location,
          'present', (select count(*) from public.meeting_attendance a where a.meeting_id = m.id and a.status in ('present','late')),
          'apologies', (select count(*) from public.meeting_attendance a where a.meeting_id = m.id and a.status = 'apologies'),
          'resolutions', (select mm.resolutions from public.meeting_minutes mm where mm.meeting_id = m.id and mm.is_approved),
          'minutes_approved', exists (select 1 from public.meeting_minutes mm where mm.meeting_id = m.id and mm.is_approved)
        ) order by m.starts_at)
        from public.meetings m where m.deleted_at is null
          and (m.starts_at at time zone 'Africa/Windhoek')::date between p_start and p_end), '[]')));
  end if;

  v := v || jsonb_build_object('outstanding', jsonb_build_object(
    'pending_donations', (select count(*) from public.donations where status in ('pending','under_review') and deleted_at is null),
    'pending_financial', (select count(*) from public.financial_transactions where status = 'pending' and voided_at is null),
    'pending_activities', (select count(*) from public.outreach_activities where status in ('pending','under_review') and deleted_at is null)));
  return v;
end $$;
