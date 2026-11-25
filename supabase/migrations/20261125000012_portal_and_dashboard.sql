-- =====================================================================
-- 0012 Public donation portal + dashboard statistics.
-- Anonymous visitors have NO direct table access. They can only call
-- the narrowly-scoped SECURITY DEFINER functions below.
-- =====================================================================

-- Simple abuse throttle keyed by a hash of the caller's IP.
create table public.public_submission_throttle (
  id          bigint generated always as identity primary key,
  ip_hash     text not null,
  created_at  timestamptz not null default now()
);
create index idx_throttle on public.public_submission_throttle(ip_hash, created_at);
alter table public.public_submission_throttle enable row level security;  -- no policies: invisible

create or replace function public._caller_ip_hash()
returns text language sql stable set search_path = public, extensions as $$
  select encode(digest(coalesce(
    split_part(coalesce(current_setting('request.headers', true), '{}')::jsonb->>'x-forwarded-for', ',', 1),
    'unknown') || 'fcn-salt', 'sha256'), 'hex')
$$;

create or replace function public.public_submit_donation(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v_kind public.donation_kind;
  v_ip text := public._caller_ip_hash();
  v_token uuid := gen_random_uuid();
  v_amount numeric; v_d public.donations; v_cfg jsonb;
  v_email text := nullif(trim(p->>'donor_email'), '');
begin
  select value into v_cfg from public.system_settings where key = 'portal.config';
  if coalesce((v_cfg->>'enabled')::boolean, true) = false then
    raise exception 'The donation portal is currently closed';
  end if;
  -- honeypot field must be empty
  if coalesce(p->>'website', '') <> '' then raise exception 'Submission rejected'; end if;
  if (select count(*) from public.public_submission_throttle
      where ip_hash = v_ip and created_at > now() - interval '1 hour') >= 6 then
    raise exception 'Too many submissions. Please try again later.';
  end if;

  v_kind := (p->>'kind')::public.donation_kind;
  if length(trim(coalesce(p->>'donor_name', ''))) < 2 and not coalesce((p->>'donor_is_anonymous')::boolean, false) then
    raise exception 'Please provide your name';
  end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid email address'; end if;
  if v_email is null and nullif(trim(p->>'donor_phone'), '') is null then
    raise exception 'Please provide an email address or phone number';
  end if;
  if length(coalesce(p->>'description', '')) > 4000 or length(coalesce(p->>'message', '')) > 2000 then
    raise exception 'Text is too long';
  end if;

  if v_kind = 'financial' then
    v_amount := (p->>'amount')::numeric;
    if v_amount is null or v_amount < 1 or v_amount > 1000000 then
      raise exception 'Amount must be between N$1 and N$1,000,000';
    end if;
    if coalesce(p->>'payment_method', '') not in ('bank_transfer', 'eft', 'cash', 'online_gateway', 'mobile_money') then
      raise exception 'Invalid payment method';
    end if;
  end if;

  insert into public.donations(kind, title, description, donor_name, donor_organisation, donor_email, donor_phone,
      donor_is_anonymous, date_received, quantity, unit, estimated_value, amount, payment_method,
      intended_purpose, delivery_arrangement, notes, status, source, public_upload_token)
  values (v_kind,
      left(coalesce(nullif(trim(p->>'title'), ''),
        case when v_kind = 'financial' then 'Financial contribution' else 'Non-financial donation' end), 200),
      nullif(left(p->>'description', 4000), ''),
      nullif(left(trim(p->>'donor_name'), 150), ''),
      nullif(left(trim(p->>'donor_organisation'), 150), ''),
      v_email, nullif(left(trim(p->>'donor_phone'), 30), ''),
      coalesce((p->>'donor_is_anonymous')::boolean, false),
      public.app_today(),
      case when v_kind = 'non_financial' then nullif(p->>'quantity', '')::numeric end,
      nullif(left(p->>'unit', 40), ''),
      case when v_kind = 'non_financial' then nullif(p->>'estimated_value', '')::numeric end,
      v_amount, case when v_kind = 'financial' then p->>'payment_method' end,
      nullif(left(p->>'intended_purpose', 500), ''),
      nullif(left(p->>'delivery_arrangement', 1000), ''),
      nullif(left(p->>'message', 2000), ''),
      'pending', 'public_portal', v_token)
  returning * into v_d;

  insert into public.public_submission_throttle(ip_hash) values (v_ip);
  insert into public.notifications(target_role, title, body, link)
  values (case when v_kind = 'financial' then 'treasurer' else 'chairperson' end::public.app_role,
          'New public ' || replace(v_kind::text, '_', '-') || ' donation',
          v_d.reference || ' awaits verification', '/donations/' || v_d.id);

  return jsonb_build_object('reference', v_d.reference, 'upload_token', v_token, 'kind', v_kind);
end $$;

-- Register an uploaded photo (anonymous). Path must sit in the token folder.
create or replace function public.public_register_photo(p_token uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare v_d public.donations;
begin
  select * into v_d from public.donations where public_upload_token = p_token;
  if not found or v_d.status <> 'pending' or v_d.created_at < now() - interval '2 hours' then
    raise exception 'Upload window has closed for this submission';
  end if;
  if split_part(p_path, '/', 1) <> p_token::text or p_path like '%..%' then raise exception 'Invalid path'; end if;
  if (select count(*) from public.donation_photos where donation_id = v_d.id) >= 6 then
    raise exception 'A maximum of 6 photographs may be attached';
  end if;
  insert into public.donation_photos(donation_id, storage_path, bucket, caption)
  values (v_d.id, p_path, 'public-submissions', 'Submitted by donor');
end $$;

-- Donor can check status with reference + the email/phone they gave.
create or replace function public.public_submission_status(p_reference text, p_contact text)
returns text language sql stable security definer set search_path = public as $$
  select status::text from public.donations
  where reference = upper(trim(p_reference)) and source = 'public_portal'
    and (lower(donor_email) = lower(trim(p_contact)) or donor_phone = trim(p_contact))
$$;

-- Public, non-sensitive portal configuration (bank details for manual EFT, etc.).
create or replace function public.public_portal_config()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}') from public.system_settings where is_public
$$;

revoke all on function public.public_submit_donation(jsonb) from public;
revoke all on function public.public_register_photo(uuid, text) from public;
revoke all on function public.public_submission_status(text, text) from public;
revoke all on function public.public_portal_config() from public;
grant execute on function public.public_submit_donation(jsonb) to anon, authenticated;
grant execute on function public.public_register_photo(uuid, text) to anon, authenticated;
grant execute on function public.public_submission_status(text, text) to anon, authenticated;
grant execute on function public.public_portal_config() to anon, authenticated;

-- Dashboard statistics: everything from real rows, finance via fin_summary().
create or replace function public.dashboard_stats(p_period text default 'month')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := public.app_today();
  v_start date; v_fin jsonb := null; v_all jsonb := null; v_first date;
  v_can_fin boolean;
begin
  if not public.is_member() then raise exception 'Not authorised'; end if;
  v_start := case p_period
    when 'quarter' then date_trunc('quarter', v_today)::date
    when 'year'    then date_trunc('year', v_today)::date
    else date_trunc('month', v_today)::date end;
  select coalesce((value->>'committee_can_view_summary')::boolean, true) into v_can_fin
    from public.system_settings where key = 'finance.reporting';
  v_can_fin := public.can_view_finance_detail() or coalesce(v_can_fin, true);

  if v_can_fin then
    v_fin := public.fin_summary(v_start, v_today);
    select min(transaction_date) into v_first from public.financial_transactions where status = 'verified';
    v_all := jsonb_build_object(
      'total_contributions', (select coalesce(sum(amount), 0) from public.financial_transactions
                              where entry_type = 'contribution' and status = 'verified' and voided_at is null),
      'total_expenditure',   (select coalesce(sum(amount), 0) from public.financial_transactions
                              where entry_type = 'expenditure' and status = 'verified' and voided_at is null),
      'adjustments_net',     (select coalesce(sum(direction * amount), 0) from public.financial_transactions
                              where entry_type in ('reversal','adjustment') and status = 'verified' and voided_at is null),
      'balance',             public.fin_balance(v_today),
      'trend', (public.fin_summary(coalesce(greatest(v_first, (v_today - interval '11 months')::date),
                                   date_trunc('month', v_today)::date), v_today))->'monthly');
  end if;

  return jsonb_build_object(
    'today', v_today, 'period', p_period, 'period_start', v_start,
    'finance_visible', v_can_fin, 'finance_period', v_fin, 'finance_all_time', v_all,
    'donations_total', (select count(*) from public.donations where status = 'approved' and deleted_at is null),
    'donations_non_financial_value', (select coalesce(sum(estimated_value), 0) from public.donations
        where kind = 'non_financial' and status = 'approved' and deleted_at is null),
    'pending_donations', (select count(*) from public.donations where status in ('pending','under_review') and deleted_at is null),
    'pending_financial', case when public.can_view_finance_detail() then
        (select count(*) from public.financial_transactions where status = 'pending' and voided_at is null) else null end,
    'pending_activities', (select count(*) from public.outreach_activities where status in ('pending','under_review') and deleted_at is null),
    'pending_documents', (select count(*) from public.documents where status = 'pending' and deleted_at is null),
    'upcoming_meetings', (select count(*) from public.meetings where deleted_at is null
        and status in ('scheduled','rescheduled') and starts_at >= now()),
    'activities_total', (select count(*) from public.outreach_activities where status = 'approved' and deleted_at is null)
  );
end $$;

-- Anonymous visitors may not write activity logs or call internal helpers.
revoke execute on function public.log_activity(text, text, uuid, jsonb, text) from public, anon;
grant execute on function public.log_activity(text, text, uuid, jsonb, text) to authenticated;
revoke execute on function public.dashboard_stats(text) from anon;
revoke execute on function public.report_data(date, date, text) from anon;
revoke execute on function public.fin_summary(date, date) from anon;
