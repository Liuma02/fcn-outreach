-- =====================================================================
-- 0008 Notifications: notification_preferences, notification_templates,
-- notification_delivery_logs.
-- Channel configuration (non-secret) lives in system_settings
-- ('notifications.channels', 'notifications.reminders').
-- Provider API keys are Edge Function secrets — never stored here.
-- =====================================================================
create type public.notify_channel as enum ('email', 'sms', 'whatsapp');

create table public.notification_preferences (
  id                   uuid primary key default gen_random_uuid(),
  committee_member_id  uuid not null references public.committee_members(id) on delete cascade,
  channel              public.notify_channel not null,
  enabled              boolean not null default true,
  meeting_reminders    boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (committee_member_id, channel)
);
create trigger trg_notif_pref_updated before update on public.notification_preferences
  for each row execute function public.set_updated_at();

create table public.notification_templates (
  id          uuid primary key default gen_random_uuid(),
  key         text not null,             -- e.g. meeting_reminder
  channel     public.notify_channel not null,
  subject     text,                      -- email only
  body        text not null,             -- placeholders: {{member_name}} {{meeting_title}} {{meeting_date}} {{meeting_time}} {{location}} {{days_before}}
  updated_by  uuid references public.profiles(id),
  updated_at  timestamptz not null default now(),
  unique (key, channel)
);
create trigger trg_notif_tpl_updated before update on public.notification_templates
  for each row execute function public.set_updated_at();

create table public.notification_delivery_logs (
  id                   uuid primary key default gen_random_uuid(),
  channel              public.notify_channel not null,
  template_key         text not null,
  meeting_id           uuid references public.meetings(id) on delete set null,
  committee_member_id  uuid references public.committee_members(id) on delete set null,
  recipient            text,              -- masked address/number
  reminder_offset_days int,
  status               text not null check (status in ('queued','sent','failed','skipped_not_configured','skipped_no_contact','skipped_opt_out','test')),
  provider             text,
  provider_message_id  text,
  error                text,
  created_at           timestamptz not null default now()
);
create index idx_delivery_meeting on public.notification_delivery_logs(meeting_id);
create index idx_delivery_created on public.notification_delivery_logs(created_at desc);
-- Never send the same reminder twice to the same person on the same channel.
create unique index uq_delivery_once on public.notification_delivery_logs(meeting_id, committee_member_id, channel, reminder_offset_days)
  where status in ('sent', 'queued') and meeting_id is not null and committee_member_id is not null;

alter table public.notification_preferences enable row level security;
alter table public.notification_templates enable row level security;
alter table public.notification_delivery_logs enable row level security;

create policy npref_read on public.notification_preferences for select to authenticated using (public.is_member());
create policy npref_write on public.notification_preferences for all to authenticated
  using (public.is_leader()) with check (public.is_leader());
create policy ntpl_read on public.notification_templates for select to authenticated using (public.is_leader());
create policy ntpl_write on public.notification_templates for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy ndl_read on public.notification_delivery_logs for select to authenticated using (public.is_leader());
-- Inserts only by edge functions with the service role.

-- Reminders due "today" (Windhoek) for the configured offsets.
-- Used by the meeting-reminders Edge Function (service role).
create or replace function public.due_meeting_reminders()
returns table (meeting_id uuid, title text, starts_at timestamptz, location text, offset_days int)
language sql stable security definer set search_path = public as $$
  with cfg as (
    select coalesce((select array(select jsonb_array_elements_text(value->'offsets_days'))::int[]
                     from public.system_settings where key = 'notifications.reminders'), array[7,3,1,0]) offs
  )
  select m.id, m.title, m.starts_at, m.location, o
  from public.meetings m, cfg, unnest(cfg.offs) o
  where m.deleted_at is null and m.reminders_enabled
    and m.status in ('scheduled', 'rescheduled')
    and (m.starts_at at time zone 'Africa/Windhoek')::date = public.app_today() + o
$$;
revoke execute on function public.due_meeting_reminders() from public, anon, authenticated;
