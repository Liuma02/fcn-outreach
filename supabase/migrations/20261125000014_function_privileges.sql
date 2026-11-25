-- =====================================================================
-- 0014 Function privilege hardening (from the Supabase security advisor).
-- Postgres grants EXECUTE on new functions to PUBLIC, so revoking from
-- anon alone is not enough. Here every function gets an explicit grant.
-- =====================================================================

-- 1. Pin search_path on the remaining helper functions.
alter function public.set_updated_at() set search_path = public;
alter function public.app_today() set search_path = public;
alter function public.next_reference(text) set search_path = public;
alter function public.forbid_modification() set search_path = public;
alter function public._fin_ctx(text, text, uuid) set search_path = public;
alter function public.meeting_track_reschedule() set search_path = public;
alter function public.guard_report_update() set search_path = public;

-- 2. Trigger functions are never called through the API.
--    (EXECUTE is checked when a trigger is created, not when it fires.)
do $$
declare f text;
begin
  foreach f in array array[
    'public.handle_new_user()', 'public.guard_profile_update()', 'public.track_donation_status()',
    'public.guard_donation_update()', 'public.fin_guard()', 'public.fin_audit()', 'public.fin_before_insert()',
    'public.guard_outreach_update()', 'public.documents_before_insert()', 'public.wallpaper_track()',
    'public.set_updated_at()', 'public.forbid_modification()', 'public.meeting_track_reschedule()',
    'public.guard_report_update()', 'public._fin_ctx(text, text, uuid)', 'public._caller_ip_hash()',
    'public.admin_assign_role(text, public.app_role, public.account_type)', 'public.due_meeting_reminders()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- 3. Signed-in only RPCs (each one also checks the caller's role inside).
do $$
declare f text;
begin
  foreach f in array array[
    'public.dashboard_stats(text)', 'public.report_data(date, date, text)', 'public.fin_summary(date, date)',
    'public.fin_balance(date)', 'public.fin_update_pending(uuid, jsonb, text)', 'public.fin_authorise(uuid, text)',
    'public.fin_verify(uuid, text)', 'public.fin_reject(uuid, text)', 'public.fin_void_pending(uuid, text)',
    'public.fin_reverse(uuid, text, jsonb, date)',
    'public.fin_verify_donation(uuid, uuid, public.payment_method, text, date, text)',
    'public.wallpaper_publish(uuid)', 'public.wallpaper_restore_default()', 'public.my_roles()',
    'public.log_activity(text, text, uuid, jsonb, text)',
    -- role predicates used by authenticated-only RLS policies
    'public.has_role(public.app_role)', 'public.is_admin()', 'public.is_leader()', 'public.is_finance()',
    'public.can_view_finance_detail()', 'public.can_see_visibility(public.doc_visibility)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- 4. Needed by anonymous visitors (each is narrowly scoped):
--    is_member/has_any_role: donation_categories read policy (returns false for anon)
--    is_open_upload_token:   public-submissions storage upload policy
--    public_*:               the public donation portal
do $$
declare f text;
begin
  foreach f in array array[
    'public.is_member()', 'public.has_any_role(public.app_role[])', 'public.is_open_upload_token(text)',
    'public.public_submit_donation(jsonb)', 'public.public_register_photo(uuid, text)',
    'public.public_submission_status(text, text)', 'public.public_portal_config()'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;

-- 5. Keep the WhatsApp reminder template identical everywhere.
update public.notification_templates
   set body = 'Hello {{member_name}}, reminder: {{meeting_title}} on {{meeting_date}} at {{meeting_time}}, {{location}}.'
 where key = 'meeting_reminder' and channel = 'whatsapp';
