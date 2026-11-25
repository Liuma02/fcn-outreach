-- =====================================================================
-- 0004 Financial management — ledger-based
--
-- financial_transactions is the SINGLE ledger. Every money movement is
-- exactly one row: direction +1 (inflow) or -1 (outflow).
--   entry_type: contribution | expenditure | reversal | adjustment
-- financial_contributions / financial_expenditures are VIEWS over the
-- ledger (no duplicated storage => no double counting).
--
-- Balance = SUM(direction * amount) over status = 'verified' only.
-- Verified/rejected rows are immutable. Corrections are made with an
-- audited reversal (+ optional replacement entry). Rows are never deleted.
-- Every insert/update is written to financial_audit_logs by trigger.
-- =====================================================================

create type public.fin_entry_type as enum ('contribution', 'expenditure', 'reversal', 'adjustment');
create type public.fin_status as enum ('pending', 'verified', 'rejected');
create type public.payment_method as enum ('cash', 'bank_transfer', 'eft', 'card', 'mobile_money', 'cheque', 'online_gateway', 'other');

create table public.financial_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  direction   text not null check (direction in ('income', 'expense')),
  description text,
  is_active   boolean not null default true,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  unique (name, direction)
);

create table public.financial_transactions (
  id                      uuid primary key default gen_random_uuid(),
  reference               text not null unique,
  entry_type              public.fin_entry_type not null,
  direction               smallint not null check (direction in (-1, 1)),
  amount                  numeric(14,2) not null check (amount > 0),
  currency                char(3) not null default 'NAD',
  transaction_date        date not null default public.app_today(),
  category_id             uuid references public.financial_categories(id),
  description             text not null check (length(trim(description)) > 0),
  counterparty            text,          -- donor (income) or recipient/supplier (expense)
  payment_method          public.payment_method not null default 'cash',
  bank_reference          text,
  receipt_number          text,
  donation_id             uuid unique references public.donations(id),   -- one ledger entry per donation
  related_transaction_id  uuid references public.financial_transactions(id),
  reversed_by_id          uuid unique references public.financial_transactions(id),
  status                  public.fin_status not null default 'pending',
  requires_authorisation  boolean not null default false,
  authorised_by           uuid references public.profiles(id),
  authorised_at           timestamptz,
  authorised_by_name      text,          -- e.g. external signatory printed on voucher
  recorded_by             uuid references public.profiles(id) default auth.uid(),
  verified_by             uuid references public.profiles(id),
  verified_at             timestamptz,
  rejection_reason        text,
  notes                   text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  voided_at               timestamptz,   -- soft-void of a PENDING entry entered in error
  -- integrity rules
  check (entry_type <> 'contribution' or direction = 1),
  check (entry_type <> 'expenditure' or direction = -1),
  check (entry_type <> 'reversal' or related_transaction_id is not null),
  check (status <> 'rejected' or rejection_reason is not null),
  check (currency = 'NAD')
);
create index idx_fin_tx_date on public.financial_transactions(transaction_date);
create index idx_fin_tx_status on public.financial_transactions(status);
create index idx_fin_tx_type on public.financial_transactions(entry_type);
create index idx_fin_tx_category on public.financial_transactions(category_id);
-- Prevent the same bank deposit/payment being recorded twice.
create unique index uq_fin_bank_ref on public.financial_transactions(entry_type, payment_method, lower(bank_reference))
  where bank_reference is not null and status <> 'rejected' and voided_at is null
    and reversed_by_id is null and entry_type in ('contribution', 'expenditure');
-- A transaction can be reversed at most once.
create unique index uq_fin_one_reversal on public.financial_transactions(related_transaction_id)
  where entry_type = 'reversal';

create trigger trg_fin_tx_updated before update on public.financial_transactions
  for each row execute function public.set_updated_at();

-- Views (security_invoker => caller's RLS applies)
create view public.financial_contributions with (security_invoker = true) as
  select * from public.financial_transactions where entry_type = 'contribution';
create view public.financial_expenditures with (security_invoker = true) as
  select * from public.financial_transactions where entry_type = 'expenditure';

create table public.financial_receipts (
  id              uuid primary key default gen_random_uuid(),
  transaction_id  uuid not null references public.financial_transactions(id),
  storage_path    text not null unique,      -- bucket: financial-receipts
  file_name       text not null,
  mime_type       text,
  size_bytes      bigint,
  receipt_kind    text not null default 'receipt' check (receipt_kind in ('receipt','invoice','proof_of_payment','other')),
  uploaded_by     uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  deleted_at      timestamptz
);
create index idx_fin_receipts_tx on public.financial_receipts(transaction_id);

create table public.financial_adjustments (
  id                         uuid primary key default gen_random_uuid(),
  reference                  text not null unique default public.next_reference('ADJ'),
  adjustment_type            text not null check (adjustment_type in ('reversal', 'correction')),
  original_transaction_id    uuid not null references public.financial_transactions(id),
  reversal_transaction_id    uuid references public.financial_transactions(id),
  replacement_transaction_id uuid references public.financial_transactions(id),
  reason                     text not null check (length(trim(reason)) >= 5),
  created_by                 uuid references public.profiles(id) default auth.uid(),
  created_at                 timestamptz not null default now()
);
create trigger trg_fin_adj_append_only before update or delete on public.financial_adjustments
  for each row execute function public.forbid_modification();

create table public.financial_audit_logs (
  id              uuid primary key default gen_random_uuid(),
  transaction_id  uuid not null references public.financial_transactions(id),
  action          text not null,     -- insert | update | verify | reject | reverse | authorise | void
  old_values      jsonb,
  new_values      jsonb,
  changed_fields  text[],
  reason          text,
  adjustment_id   uuid references public.financial_adjustments(id) deferrable initially deferred,
  actor_id        uuid references public.profiles(id),
  created_at      timestamptz not null default now()
);
create index idx_fin_audit_tx on public.financial_audit_logs(transaction_id, created_at);
create trigger trg_fin_audit_append_only before update or delete on public.financial_audit_logs
  for each row execute function public.forbid_modification();

-- Online gateway payments (portal). A payment only reaches the ledger
-- after trusted server-side confirmation (webhook edge function).
create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  donation_id         uuid not null references public.donations(id),
  provider            text not null,
  provider_reference  text,
  amount              numeric(14,2) not null check (amount > 0),
  currency            char(3) not null default 'NAD',
  status              text not null default 'initiated'
                        check (status in ('initiated','pending','succeeded','failed','cancelled','refunded')),
  checkout_url        text,
  raw_last_event      jsonb,
  confirmed_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (provider, provider_reference)
);
create trigger trg_payments_updated before update on public.payments
  for each row execute function public.set_updated_at();

-- ---------- Guards & audit -------------------------------------------
create or replace function public.fin_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Financial transactions are never deleted; use a reversal';
  end if;
  if old.status in ('verified', 'rejected') then
    -- The ONLY permitted change to a final row is linking its reversal.
    if (to_jsonb(new) - 'reversed_by_id' - 'updated_at') <> (to_jsonb(old) - 'reversed_by_id' - 'updated_at')
       or old.reversed_by_id is not null then
      raise exception 'Transaction % is %; it cannot be modified. Use an adjustment or reversal.', old.reference, old.status;
    end if;
  end if;
  if new.reference <> old.reference or new.entry_type <> old.entry_type or new.direction <> old.direction then
    raise exception 'Reference, entry type and direction are immutable';
  end if;
  if old.voided_at is not null then
    raise exception 'Voided transaction % cannot be modified', old.reference;
  end if;
  return new;
end $$;
create trigger trg_fin_guard before update or delete on public.financial_transactions
  for each row execute function public.fin_guard();

create or replace function public.fin_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb; v_new jsonb; v_fields text[]; v_action text;
begin
  v_new := to_jsonb(new);
  if tg_op = 'INSERT' then
    v_action := 'insert';
  else
    v_old := to_jsonb(old);
    select array_agg(k) into v_fields from jsonb_object_keys(v_new) k
      where v_new->k is distinct from v_old->k and k <> 'updated_at';
    if v_fields is null then return new; end if;
    v_action := coalesce(nullif(current_setting('fcn.fin_action', true), ''), 'update');
  end if;
  insert into public.financial_audit_logs(transaction_id, action, old_values, new_values, changed_fields,
                                          reason, adjustment_id, actor_id)
  values (new.id, v_action, v_old, v_new, v_fields,
          nullif(current_setting('fcn.change_reason', true), ''),
          nullif(current_setting('fcn.adjustment_id', true), '')::uuid,
          auth.uid());
  return new;
end $$;
create trigger trg_fin_audit after insert or update on public.financial_transactions
  for each row execute function public.fin_audit();

-- Set reference + approval requirement on insert; enforce recorder.
create or replace function public.fin_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_threshold numeric;
begin
  if new.reference is null then
    new.reference := public.next_reference(case new.entry_type
      when 'contribution' then 'CON' when 'expenditure' then 'EXP'
      when 'reversal' then 'REV' else 'ADJ' end);
  end if;
  if new.entry_type = 'contribution' then new.direction := 1; end if;
  if new.entry_type = 'expenditure' then new.direction := -1; end if;
  if auth.uid() is not null then new.recorded_by := auth.uid(); end if;
  if new.entry_type = 'expenditure' then
    select coalesce((value->>'expenditure_authorisation_threshold')::numeric, 0)
      into v_threshold from public.system_settings where key = 'finance.approval_rules';
    new.requires_authorisation := coalesce(v_threshold, 0) > 0 and new.amount > v_threshold;
  end if;
  return new;
end $$;
create trigger trg_fin_before_insert before insert on public.financial_transactions
  for each row execute function public.fin_before_insert();

-- ---------- RPCs (all financial state changes go through here) --------
create or replace function public._fin_ctx(p_action text, p_reason text, p_adj uuid default null)
returns void language sql as $$
  select set_config('fcn.fin_action', p_action, true),
         set_config('fcn.change_reason', coalesce(p_reason, ''), true),
         set_config('fcn.adjustment_id', coalesce(p_adj::text, ''), true);
$$;

-- Edit a PENDING transaction (Treasurer). Reason required.
create or replace function public.fin_update_pending(p_id uuid, p_changes jsonb, p_reason text)
returns public.financial_transactions language plpgsql security definer set search_path = public as $$
declare v public.financial_transactions;
begin
  if not public.is_finance() then raise exception 'Only the Treasurer can edit financial records'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'A reason for the change is required'; end if;
  select * into v from public.financial_transactions where id = p_id for update;
  if not found then raise exception 'Transaction not found'; end if;
  if v.status <> 'pending' then raise exception 'Only pending transactions can be edited; use an adjustment'; end if;
  perform public._fin_ctx('update', p_reason);
  update public.financial_transactions set
    amount           = coalesce((p_changes->>'amount')::numeric, amount),
    transaction_date = coalesce((p_changes->>'transaction_date')::date, transaction_date),
    category_id      = case when p_changes ? 'category_id' then nullif(p_changes->>'category_id','')::uuid else category_id end,
    description      = coalesce(p_changes->>'description', description),
    counterparty     = case when p_changes ? 'counterparty' then p_changes->>'counterparty' else counterparty end,
    payment_method   = coalesce((p_changes->>'payment_method')::public.payment_method, payment_method),
    bank_reference   = case when p_changes ? 'bank_reference' then nullif(p_changes->>'bank_reference','') else bank_reference end,
    receipt_number   = case when p_changes ? 'receipt_number' then nullif(p_changes->>'receipt_number','') else receipt_number end,
    authorised_by_name = case when p_changes ? 'authorised_by_name' then p_changes->>'authorised_by_name' else authorised_by_name end,
    notes            = case when p_changes ? 'notes' then p_changes->>'notes' else notes end
  where id = p_id returning * into v;
  -- re-evaluate authorisation if the amount changed; a changed amount voids any earlier authorisation
  if v.entry_type = 'expenditure' and (p_changes ? 'amount') then
    update public.financial_transactions t set
      requires_authorisation = coalesce(r.threshold, 0) > 0 and t.amount > r.threshold,
      authorised_by = null, authorised_at = null
    from (select (value->>'expenditure_authorisation_threshold')::numeric threshold
          from public.system_settings where key = 'finance.approval_rules'
          union all select null limit 1) r
    where t.id = p_id returning t.* into v;
  end if;
  return v;
end $$;

-- Chairperson / Super Admin authorisation for expenditure above threshold.
create or replace function public.fin_authorise(p_id uuid, p_note text default null)
returns public.financial_transactions language plpgsql security definer set search_path = public as $$
declare v public.financial_transactions;
begin
  if not public.is_leader() then raise exception 'Only the Chairperson or Super Administrator can authorise expenditure'; end if;
  select * into v from public.financial_transactions where id = p_id for update;
  if v.entry_type <> 'expenditure' or v.status <> 'pending' then raise exception 'Only pending expenditure can be authorised'; end if;
  perform public._fin_ctx('authorise', p_note);
  update public.financial_transactions set authorised_by = auth.uid(), authorised_at = now()
    where id = p_id returning * into v;
  return v;
end $$;

create or replace function public.fin_verify(p_id uuid, p_note text default null)
returns public.financial_transactions language plpgsql security definer set search_path = public as $$
declare v public.financial_transactions;
begin
  if not public.is_finance() then raise exception 'Only the Treasurer can verify financial transactions'; end if;
  select * into v from public.financial_transactions where id = p_id for update;
  if not found then raise exception 'Transaction not found'; end if;
  if v.status <> 'pending' or v.voided_at is not null then raise exception 'Only pending transactions can be verified'; end if;
  if v.requires_authorisation and v.authorised_by is null then
    raise exception 'This expenditure exceeds the approval threshold and must first be authorised by the Chairperson';
  end if;
  perform public._fin_ctx('verify', p_note);
  update public.financial_transactions set status = 'verified', verified_by = auth.uid(), verified_at = now()
    where id = p_id returning * into v;
  if v.donation_id is not null then
    update public.donations set status = 'approved', review_note = coalesce(p_note, 'Verified by Treasurer')
      where id = v.donation_id and status <> 'approved';
  end if;
  return v;
end $$;

create or replace function public.fin_reject(p_id uuid, p_reason text)
returns public.financial_transactions language plpgsql security definer set search_path = public as $$
declare v public.financial_transactions;
begin
  if not public.is_finance() then raise exception 'Only the Treasurer can reject financial transactions'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'A rejection reason is required'; end if;
  select * into v from public.financial_transactions where id = p_id for update;
  if v.status <> 'pending' then raise exception 'Only pending transactions can be rejected'; end if;
  perform public._fin_ctx('reject', p_reason);
  update public.financial_transactions set status = 'rejected', rejection_reason = p_reason,
    verified_by = auth.uid(), verified_at = now()
    where id = p_id returning * into v;
  return v;
end $$;

-- Void a PENDING entry recorded in error (kept, never deleted).
create or replace function public.fin_void_pending(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_finance() then raise exception 'Only the Treasurer can void entries'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'A reason is required'; end if;
  perform public._fin_ctx('void', p_reason);
  update public.financial_transactions set voided_at = now()
    where id = p_id and status = 'pending' and voided_at is null;
  if not found then raise exception 'Only an un-voided pending entry can be voided'; end if;
end $$;

-- Reverse a VERIFIED transaction. Optional replacement = correction.
-- The adjustment row is written last (append-only) holding all links;
-- audit rows reference it through a DEFERRABLE foreign key.
create or replace function public.fin_reverse(p_id uuid, p_reason text, p_replacement jsonb default null,
  p_reversal_date date default null)
returns public.financial_adjustments language plpgsql security definer set search_path = public as $$
declare
  v_orig public.financial_transactions;
  v_rev  public.financial_transactions;
  v_new_id uuid;
  v_adj  public.financial_adjustments;
  v_adj_id uuid := gen_random_uuid();
  v_adj_ref text := public.next_reference('ADJ');
begin
  if not public.is_finance() then raise exception 'Only the Treasurer can reverse or correct transactions'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'A reason of at least 5 characters is required'; end if;
  select * into v_orig from public.financial_transactions where id = p_id for update;
  if not found then raise exception 'Transaction not found'; end if;
  if v_orig.status <> 'verified' then raise exception 'Only verified transactions can be reversed'; end if;
  if v_orig.entry_type = 'reversal' then raise exception 'A reversal cannot itself be reversed'; end if;
  if v_orig.reversed_by_id is not null then raise exception 'Transaction % has already been reversed', v_orig.reference; end if;

  perform public._fin_ctx('reverse', p_reason, v_adj_id);

  insert into public.financial_transactions(entry_type, direction, amount, transaction_date, category_id,
      description, counterparty, payment_method, related_transaction_id, status, verified_by, verified_at, notes)
  values ('reversal', -v_orig.direction, v_orig.amount, coalesce(p_reversal_date, public.app_today()), v_orig.category_id,
      'Reversal of ' || v_orig.reference || ': ' || p_reason, v_orig.counterparty, v_orig.payment_method,
      v_orig.id, 'verified', auth.uid(), now(), 'Adjustment ' || v_adj_ref)
  returning * into v_rev;

  update public.financial_transactions set reversed_by_id = v_rev.id where id = v_orig.id;

  if p_replacement is not null then
    insert into public.financial_transactions(entry_type, direction, amount, transaction_date, category_id,
        description, counterparty, payment_method, bank_reference, receipt_number, related_transaction_id,
        authorised_by_name, notes, status)
    values (v_orig.entry_type, v_orig.direction,
        coalesce((p_replacement->>'amount')::numeric, v_orig.amount),
        coalesce((p_replacement->>'transaction_date')::date, v_orig.transaction_date),
        coalesce(nullif(p_replacement->>'category_id','')::uuid, v_orig.category_id),
        coalesce(nullif(p_replacement->>'description',''), v_orig.description),
        coalesce(p_replacement->>'counterparty', v_orig.counterparty),
        coalesce((nullif(p_replacement->>'payment_method',''))::public.payment_method, v_orig.payment_method),
        case when p_replacement ? 'bank_reference' then nullif(p_replacement->>'bank_reference','') else v_orig.bank_reference end,
        coalesce(p_replacement->>'receipt_number', v_orig.receipt_number),
        v_orig.id, v_orig.authorised_by_name,
        'Correction of ' || v_orig.reference || ' (' || v_adj_ref || '): ' || p_reason,
        'pending')
    returning id into v_new_id;
  end if;

  insert into public.financial_adjustments(id, reference, adjustment_type, original_transaction_id,
      reversal_transaction_id, replacement_transaction_id, reason)
  values (v_adj_id, v_adj_ref, case when p_replacement is null then 'reversal' else 'correction' end,
      v_orig.id, v_rev.id, v_new_id, p_reason)
  returning * into v_adj;

  return v_adj;
end $$;

-- Treasurer verifies a FINANCIAL donation => one verified ledger contribution.
create or replace function public.fin_verify_donation(p_donation_id uuid, p_category_id uuid,
  p_payment_method public.payment_method default null, p_bank_reference text default null,
  p_date date default null, p_note text default null)
returns public.financial_transactions language plpgsql security definer set search_path = public as $$
declare d public.donations; v public.financial_transactions;
begin
  if not public.is_finance() then raise exception 'Only the Treasurer can verify financial donations'; end if;
  select * into d from public.donations where id = p_donation_id for update;
  if not found or d.kind <> 'financial' then raise exception 'Financial donation not found'; end if;
  if d.status in ('approved', 'rejected') then raise exception 'Donation already %', d.status; end if;
  if exists (select 1 from public.financial_transactions where donation_id = d.id) then
    raise exception 'A ledger entry already exists for donation %', d.reference;
  end if;
  perform public._fin_ctx('verify', coalesce(p_note, 'Verified from donation ' || d.reference));
  insert into public.financial_transactions(entry_type, direction, amount, transaction_date, category_id,
      description, counterparty, payment_method, bank_reference, donation_id, status, verified_by, verified_at)
  values ('contribution', 1, d.amount, coalesce(p_date, d.date_received, public.app_today()), p_category_id,
      d.title, case when d.donor_is_anonymous then 'Anonymous donor' else coalesce(d.donor_organisation, d.donor_name) end,
      coalesce(p_payment_method,
        case when d.payment_method = any(enum_range(null::public.payment_method)::text[])
             then d.payment_method::public.payment_method else 'other' end), p_bank_reference, d.id,
      'verified', auth.uid(), now())
  returning * into v;
  update public.donations set status = 'approved', review_note = coalesce(p_note, 'Verified by Treasurer; ledger ' || v.reference)
    where id = d.id;
  return v;
end $$;

-- ---------- Calculations: ONE source of truth -------------------------
create or replace function public.fin_balance(p_as_of date default null)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(direction * amount), 0)::numeric(14,2)
  from public.financial_transactions
  where status = 'verified' and voided_at is null
    and transaction_date <= coalesce(p_as_of, public.app_today())
$$;

-- Period summary used by BOTH dashboard and reports.
create or replace function public.fin_summary(p_start date, p_end date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_open numeric; v_contrib numeric; v_exp numeric; v_adj numeric; v_close numeric;
  v_detail boolean; v_allowed boolean;
begin
  v_detail := public.can_view_finance_detail();
  select coalesce((value->>'committee_can_view_summary')::boolean, true) into v_allowed
    from public.system_settings where key = 'finance.reporting';
  if not (v_detail or (public.is_member() and coalesce(v_allowed, true))) then
    raise exception 'Not authorised to view financial summaries';
  end if;

  v_open := public.fin_balance(p_start - 1);
  select
    coalesce(sum(amount) filter (where entry_type = 'contribution'), 0),
    coalesce(sum(amount) filter (where entry_type = 'expenditure'), 0),
    coalesce(sum(direction * amount) filter (where entry_type in ('reversal', 'adjustment')), 0)
  into v_contrib, v_exp, v_adj
  from public.financial_transactions
  where status = 'verified' and voided_at is null and transaction_date between p_start and p_end;
  v_close := v_open + v_contrib - v_exp + v_adj;

  return jsonb_build_object(
    'period_start', p_start, 'period_end', p_end, 'currency', 'NAD',
    'opening_balance', v_open, 'total_contributions', v_contrib, 'total_expenditure', v_exp,
    'adjustments_net', v_adj, 'closing_balance', v_close,
    'pending_count', (select count(*) from public.financial_transactions
                       where status = 'pending' and voided_at is null),
    'contribution_breakdown', coalesce((
      select jsonb_agg(jsonb_build_object('category', coalesce(c.name, 'Uncategorised'), 'total', s.total) order by s.total desc)
      from (select category_id, sum(amount) total from public.financial_transactions
            where entry_type = 'contribution' and status = 'verified' and voided_at is null
              and transaction_date between p_start and p_end group by category_id) s
      left join public.financial_categories c on c.id = s.category_id), '[]'),
    'expenditure_breakdown', coalesce((
      select jsonb_agg(jsonb_build_object('category', coalesce(c.name, 'Uncategorised'), 'total', s.total) order by s.total desc)
      from (select category_id, sum(amount) total from public.financial_transactions
            where entry_type = 'expenditure' and status = 'verified' and voided_at is null
              and transaction_date between p_start and p_end group by category_id) s
      left join public.financial_categories c on c.id = s.category_id), '[]'),
    'monthly', coalesce((
      select jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
        'income', coalesce((select sum(amount) from public.financial_transactions t
                   where t.entry_type = 'contribution' and t.status = 'verified' and t.voided_at is null
                     and date_trunc('month', t.transaction_date) = m), 0),
        'expenditure', coalesce((select sum(amount) from public.financial_transactions t
                   where t.entry_type = 'expenditure' and t.status = 'verified' and t.voided_at is null
                     and date_trunc('month', t.transaction_date) = m), 0),
        'adjustments', coalesce((select sum(direction * amount) from public.financial_transactions t
                   where t.entry_type in ('reversal','adjustment') and t.status = 'verified' and t.voided_at is null
                     and date_trunc('month', t.transaction_date) = m), 0)) order by m)
      from generate_series(date_trunc('month', p_start), date_trunc('month', p_end), interval '1 month') m), '[]')
  );
end $$;

-- ---------- RLS -----------------------------------------------------
alter table public.financial_categories enable row level security;
alter table public.financial_transactions enable row level security;
alter table public.financial_receipts enable row level security;
alter table public.financial_adjustments enable row level security;
alter table public.financial_audit_logs enable row level security;
alter table public.payments enable row level security;

create policy fincat_read on public.financial_categories for select to authenticated using (public.is_member());
create policy fincat_write on public.financial_categories for all to authenticated
  using (public.is_finance() or public.is_admin()) with check (public.is_finance() or public.is_admin());

-- Ledger: Treasurer / Chair / Super Admin read. Only Treasurer inserts
-- (as pending). NO update/delete policies: changes only via RPCs above.
create policy fintx_read on public.financial_transactions for select to authenticated
  using (public.can_view_finance_detail());
create policy fintx_insert on public.financial_transactions for insert to authenticated
  with check (public.is_finance() and status = 'pending'
              and entry_type in ('contribution', 'expenditure', 'adjustment')
              and authorised_by is null and verified_by is null and reversed_by_id is null);

create policy finrec_read on public.financial_receipts for select to authenticated
  using (public.can_view_finance_detail());
create policy finrec_insert on public.financial_receipts for insert to authenticated
  with check (public.is_finance());
create policy finrec_softdelete on public.financial_receipts for update to authenticated
  using (public.is_finance()) with check (public.is_finance());

create policy finadj_read on public.financial_adjustments for select to authenticated
  using (public.can_view_finance_detail());

-- Audit logs: Treasurer + Super Admin only. Nobody can write directly.
create policy finaudit_read on public.financial_audit_logs for select to authenticated
  using (public.is_finance() or public.is_admin());

create policy payments_read on public.payments for select to authenticated
  using (public.can_view_finance_detail());

revoke execute on function public._fin_ctx(text, text, uuid) from public, anon, authenticated;
