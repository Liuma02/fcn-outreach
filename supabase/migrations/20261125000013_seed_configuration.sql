-- =====================================================================
-- 0013 Initial SYSTEM CONFIGURATION only.
-- No people, donations or financial transactions are seeded here.
-- =====================================================================
insert into public.system_settings (key, value, description, is_public) values
  ('general', jsonb_build_object(
      'church_name', 'First Church of our Lord Jesus Christ Namibia',
      'repository_name', 'Outreach Repository',
      'short_name', 'FCN Outreach',
      'currency', 'NAD', 'currency_symbol', 'N$',
      'timezone', 'Africa/Windhoek',
      'contact_email', '', 'contact_phone', '', 'address', '',
      'logo_path', null), 'Church identity and locale', true),
  ('appearance', jsonb_build_object(
      'default_theme', 'system', 'accent_color', '#B8964E',
      'nav_style', 'floating', 'glass_intensity', 'medium'), 'Global appearance defaults', true),
  ('finance.approval_rules', jsonb_build_object(
      'expenditure_authorisation_threshold', 5000,
      'authorisers', jsonb_build_array('chairperson', 'super_admin')),
      'Expenditure above the threshold (NAD) needs Chairperson authorisation before the Treasurer can verify it', false),
  ('finance.reporting', jsonb_build_object('committee_can_view_summary', true, 'fiscal_year_start_month', 1),
      'Financial reporting preferences', false),
  ('repository', jsonb_build_object(
      'max_photo_mb', 10, 'max_document_mb', 25, 'max_photos_per_record', 12,
      'committee_submissions_require_review', true), 'Upload restrictions and workflow', false),
  ('notifications.channels', jsonb_build_object(
      'email', jsonb_build_object('enabled', false, 'provider', 'resend', 'from_address', ''),
      'sms', jsonb_build_object('enabled', false, 'provider', 'twilio', 'sender_id', ''),
      'whatsapp', jsonb_build_object('enabled', false, 'provider', 'meta_cloud', 'template_name', 'meeting_reminder')),
      'Channel switches (non-secret). API keys are Edge Function secrets.', false),
  ('notifications.reminders', jsonb_build_object('offsets_days', jsonb_build_array(7, 3, 1, 0), 'send_hour_local', 8),
      'Meeting reminder schedule (days before meeting)', false),
  ('portal.config', jsonb_build_object(
      'enabled', true,
      'gateway_enabled', false, 'gateway_provider', null,
      'intro', 'Thank you for supporting the outreach ministry of the First Church of our Lord Jesus Christ Namibia.',
      'bank_details', jsonb_build_object('account_name', '', 'bank', '', 'branch_code', '', 'account_number', '', 'reference_hint', 'Use your submission reference'),
      'dropoff_instructions', ''), 'Public donation portal (shown to the public)', true),
  ('security', jsonb_build_object('session_timeout_minutes', 60, 'shared_session_timeout_minutes', 30),
      'Client session handling', false)
on conflict (key) do nothing;

insert into public.donation_categories (name, kind, sort_order) values
  ('Monetary gift', 'financial', 1), ('Pledge payment', 'financial', 2), ('Fundraising proceeds', 'financial', 3),
  ('Food parcels', 'non_financial', 10), ('Clothing', 'non_financial', 11), ('Medical supplies', 'non_financial', 12),
  ('Furniture', 'non_financial', 13), ('Equipment', 'non_financial', 14), ('Building materials', 'non_financial', 15),
  ('Stationery', 'non_financial', 16), ('Volunteer services', 'non_financial', 17), ('Other resources', null, 99)
on conflict (name) do nothing;

insert into public.financial_categories (name, direction, sort_order) values
  ('Donations — individuals', 'income', 1), ('Donations — organisations', 'income', 2),
  ('Church allocation', 'income', 3), ('Fundraising', 'income', 4), ('Other income', 'income', 9),
  ('Food & groceries', 'expense', 10), ('Transport', 'expense', 11), ('Medical', 'expense', 12),
  ('Venue & equipment', 'expense', 13), ('Printing & stationery', 'expense', 14),
  ('Bank charges', 'expense', 15), ('Other expenditure', 'expense', 19)
on conflict (name, direction) do nothing;

insert into public.document_categories (name, default_visibility, sort_order) values
  ('Meeting minutes', 'committee', 1), ('Agendas', 'committee', 2), ('Financial statements', 'finance', 3),
  ('Receipts', 'finance', 4), ('Invoices', 'finance', 5), ('Donation documents', 'committee', 6),
  ('Outreach reports', 'committee', 7), ('Official church documents', 'leadership', 8), ('Other', 'committee', 99)
on conflict (name) do nothing;

insert into public.notification_templates (key, channel, subject, body) values
  ('meeting_reminder', 'email', 'Reminder: {{meeting_title}} on {{meeting_date}}',
   E'Dear {{member_name}},\n\nThis is a reminder that "{{meeting_title}}" takes place on {{meeting_date}} at {{meeting_time}} ({{location}}).\n\nFirst Church of our Lord Jesus Christ Namibia — Outreach Advisory Committee'),
  ('meeting_reminder', 'sms', null,
   'FCN Outreach: {{meeting_title}} on {{meeting_date}} {{meeting_time}} at {{location}}.'),
  ('meeting_reminder', 'whatsapp', null,
   'Hello {{member_name}}, reminder: {{meeting_title}} on {{meeting_date}} at {{meeting_time}}, {{location}}.')
on conflict (key, channel) do nothing;
