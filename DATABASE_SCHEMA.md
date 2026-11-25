# Database schema — FCN Outreach

Supabase PostgreSQL 17 · project `fcnoutreach` · timezone `Africa/Windhoek` · currency `NAD`.
Migrations: [`supabase/migrations`](supabase/migrations) (15 files, applied in order).

## Entity-relationship diagram

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : "1:1 (trigger)"
  PROFILES ||--o{ USER_ROLES : has
  PROFILES ||--|| USER_PREFERENCES : has
  PROFILES ||--o{ NOTIFICATIONS : receives
  PROFILES ||--o{ ACTIVITY_LOGS : performs
  PROFILES ||--o| MEMBER_ACCESS : "future individual login"
  COMMITTEE_MEMBERS ||--o| MEMBER_ACCESS : linked
  COMMITTEE_MEMBERS ||--o{ NOTIFICATION_PREFERENCES : chooses
  PROFILES ||--o{ INVITATIONS : sends

  DONATION_CATEGORIES ||--o{ DONATIONS : classifies
  DONATIONS ||--o{ DONATION_ITEMS : lists
  DONATIONS ||--o{ DONATION_PHOTOS : has
  DONATIONS ||--o{ DONATION_DOCUMENTS : has
  DONATIONS ||--o{ DONATION_VERIFICATIONS : "status history"
  DONATIONS |o--o| FINANCIAL_TRANSACTIONS : "verified into (unique)"
  DONATIONS ||--o{ PAYMENTS : "online gateway"
  OUTREACH_ACTIVITIES |o--o{ DONATIONS : "associated with"

  FINANCIAL_CATEGORIES ||--o{ FINANCIAL_TRANSACTIONS : classifies
  FINANCIAL_TRANSACTIONS ||--o{ FINANCIAL_RECEIPTS : "receipts/invoices"
  FINANCIAL_TRANSACTIONS ||--o{ FINANCIAL_AUDIT_LOGS : "every change"
  FINANCIAL_TRANSACTIONS |o--o| FINANCIAL_TRANSACTIONS : "reversed_by / related"
  FINANCIAL_ADJUSTMENTS }o--|| FINANCIAL_TRANSACTIONS : "original / reversal / replacement"
  FINANCIAL_ADJUSTMENTS ||--o{ FINANCIAL_AUDIT_LOGS : references

  MEETINGS ||--o{ MEETING_AGENDAS : has
  MEETINGS ||--o{ MEETING_ATTENDANCE : records
  MEETINGS ||--o| MEETING_MINUTES : has
  MEETINGS ||--o{ MEETING_ATTACHMENTS : has
  MEETINGS ||--o{ NOTIFICATION_DELIVERY_LOGS : reminders
  COMMITTEE_MEMBERS ||--o{ MEETING_ATTENDANCE : attends

  OUTREACH_ACTIVITIES ||--o{ OUTREACH_ACTIVITY_PHOTOS : has
  OUTREACH_ACTIVITIES ||--o{ OUTREACH_PARTICIPANTS : involves
  COMMITTEE_MEMBERS ||--o{ OUTREACH_PARTICIPANTS : "takes part"

  DOCUMENT_CATEGORIES ||--o{ DOCUMENTS : classifies
  DOCUMENTS |o--o| DOCUMENTS : "supersedes (versions)"
  MEETINGS |o--o{ DOCUMENTS : "attached to"
  OUTREACH_ACTIVITIES |o--o{ DOCUMENTS : "attached to"

  REPORT_ARCHIVES ||..|| MONTHLY_REPORTS : "view"
  REPORT_ARCHIVES ||..|| ANNUAL_REPORTS : "view"
  DASHBOARD_WALLPAPERS ||--o{ WALLPAPER_HISTORY : logs

  FINANCIAL_TRANSACTIONS {
    uuid id PK
    text reference UK "FCN-CON-2026-000123"
    enum entry_type "contribution|expenditure|reversal|adjustment"
    smallint direction "+1 in / -1 out"
    numeric amount ">0, NAD"
    date transaction_date
    enum status "pending|verified|rejected"
    uuid donation_id UK
    uuid related_transaction_id FK
    uuid reversed_by_id UK
    bool requires_authorisation
    uuid authorised_by FK
    uuid recorded_by FK
    uuid verified_by FK
    timestamptz voided_at
  }
  DONATIONS {
    uuid id PK
    text reference UK
    enum kind "financial|non_financial"
    enum status "pending|under_review|approved|rejected"
    enum source "committee|public_portal|staff"
    text submitter_name "free text on shared login"
    uuid submitted_by FK
    uuid public_upload_token UK
  }
```

## Requested entities → implementation

| # | Requested | Implemented as |
|---|---|---|
| 1–6 | profiles, user_roles, system_settings, user_preferences, activity_logs, notifications | Tables |
| 7–9 | committee_members, member_access, invitations | Tables |
| 10–15 | donations … donation_verifications | Tables |
| 16 | financial_contributions | **View** over `financial_transactions` (`entry_type='contribution'`) |
| 17 | financial_expenditures | **View** over `financial_transactions` (`entry_type='expenditure'`) |
| 18–22 | financial_categories, financial_transactions, financial_receipts, financial_adjustments, financial_audit_logs | Tables. `financial_transactions` is the single ledger |
| 23–27 | meetings … meeting_attachments | Tables |
| 28–30 | outreach_activities, outreach_activity_photos, outreach_participants | Tables. Donations link via `donations.outreach_activity_id` |
| 31–32 | documents, document_categories | Tables. Version history via `supersedes_id` |
| 33–34 | notification_preferences, notification_delivery_logs | Tables, plus `notification_templates` |
| 35 | report_archives | Table (frozen JSON snapshot + PDF path) |
| 36–37 | monthly_reports, annual_reports | **Views** over `report_archives` |
| 38–39 | dashboard_wallpapers, wallpaper_history | Tables |
| — | payments | Added: online-gateway payment state |
| — | public_submission_throttle | Added: portal abuse throttle (no API access) |

The consolidations stop money from being stored twice. One ledger means a contribution can't be counted in two tables, and the reports come from one archive.
