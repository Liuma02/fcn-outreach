# Database documentation

See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) for the diagram. This file explains how the database behaves.

## Migrations

| File | Contents |
|---|---|
| `…0001_core.sql` | Enums, helpers (`app_today`, `next_reference`), profiles, roles, role-check functions, settings, preferences, activity log, notifications |
| `…0002_members.sql` | Committee roster, member access, invitations, `admin_assign_role()` (owner-only) |
| `…0003_donations.sql` | Donations, items, photos, documents, verification history, status guards |
| `…0004_finance.sql` | Ledger, views, receipts, adjustments, audit log, payments, guards, financial RPCs, `fin_balance`, `fin_summary` |
| `…0005_meetings.sql` | Meetings, agendas, attendance, minutes, attachments, reschedule tracking |
| `…0006_outreach.sql` | Activities, participants, photos |
| `…0007_documents.sql` | Documents with visibility levels and versioning |
| `…0008_notifications.sql` | Preferences, templates, delivery log, `due_meeting_reminders()` |
| `…0009_reports.sql` | Report archive, monthly/annual views, `report_data()` |
| `…0010_wallpaper.sql` | Wallpapers, history, publish/restore functions |
| `…0011_storage.sql` | 9 storage buckets with size/type limits and policies |
| `…0012_portal_and_dashboard.sql` | Public portal functions, throttle, `dashboard_stats()` |
| `…0013_seed_configuration.sql` | Settings and categories only. No people, donations or money |
| `…0014_function_privileges.sql` | Explicit EXECUTE grants on every function |
| `…0015_realtime_and_portal_uploads.sql` | Realtime publication and portal upload for signed-in visitors |

To apply them to a new project: `npx supabase link --project-ref <ref>` then `npx supabase db push`. The production project `jebwnletmmkuzjkbwtoa` already has all 15.

## The financial ledger

- **One row per money movement**, in `financial_transactions`, with `direction` +1 (in) or −1 (out).
- **Balance** = `SUM(direction × amount)` over `status='verified'` and not voided. This is calculated only in `fin_balance()`. The dashboard, ledger page and reports all use `fin_summary()`, which calls it.
- **Lifecycle:** the Treasurer inserts entries as `pending`. Pending entries can be edited with `fin_update_pending()` (a reason is required), then become `verified` (`fin_verify`) or `rejected` (`fin_reject`, reason required). Entries recorded by mistake can be voided (`fin_void_pending`).
- **Immutability:** the `fin_guard` trigger blocks every UPDATE of a verified or rejected row, for the database owner too. The only exception is linking its reversal. DELETE is always blocked.
- **Corrections:** `fin_reverse()` posts an opposite, verified *reversal* entry. It can also create a *replacement* entry, which waits as pending for verification. It writes a `financial_adjustments` row (append-only) that links original, reversal and replacement. Each transaction can be reversed once.
- **Audit:** the `fin_audit` trigger writes old values, new values, changed fields, actor, reason and adjustment reference for every insert and update. `financial_audit_logs` is append-only, enforced by trigger.
- **Approval rule:** expenditure above `finance.approval_rules.expenditure_authorisation_threshold` (default N$5,000) gets `requires_authorisation = true`. `fin_verify` refuses it until `fin_authorise` has been called by the Chairperson or Super Admin. Changing the amount clears any earlier authorisation.
- **Duplicates:** a unique index on (type, payment method, bank reference) covers active entries, and `donation_id` is unique, so the same deposit or donation can't be recorded twice.

## Donations workflow

`pending → under_review → approved | rejected`. The `track_donation_status` trigger records every change in `donation_verifications`.
- Non-financial donations are approved by the Chairperson or Super Admin.
- Financial donations can only be approved through `fin_verify_donation()` (Treasurer). That creates exactly one verified ledger contribution.

## Public portal

Anonymous visitors cannot read or write any table. They can only call:
- `public_submit_donation(jsonb)`. It validates input, uses a honeypot field, and limits each IP hash to 6 submissions per hour. It returns a reference and a single-use upload token.
- `public_register_photo(token, path)`, which works for 2 hours, up to 6 photos.
- `public_submission_status(reference, contact)`.
- `public_portal_config()`, which returns public settings only.

## Times and numbering

All periods use `app_today()` in Africa/Windhoek. References look like `FCN-<TYPE>-<YEAR>-<seq>`: `DON`, `CON`, `EXP`, `REV`, `ADJ`, `OUT`.

## Seed data

Migration 0013 inserts only configuration: settings, categories and templates. It contains no fabricated people or transactions. There are no seeded user accounts; create real ones as described in ENVIRONMENT_SETUP.md.

## Directory (migration 18)

`directory_places` holds contact details and a map position. `is_in_namibia(lat, lon)` checks the border; the same points are in `src/lib/namibia.ts`, and a test fails if the two differ. `directory_stamp` sets author and time fields; `directory_audit` writes to `activity_logs`.
