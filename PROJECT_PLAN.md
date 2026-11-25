# Project plan — First Church of our Lord Jesus Christ Namibia Outreach Repository

## Architecture

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Lucide icons, Recharts, jsPDF. A static SPA hosted on Hostinger.
- **Backend:** Supabase (PostgreSQL 17 with RLS, Auth, Storage, Realtime, Edge Functions). Project `fcnoutreach`, region eu-central-1.
- **Source layout:**
  - `src/auth`: session, roles, guards
  - `src/components`: UI kit, layout, charts, media
  - `src/pages`: one file per screen; `settings/` and `public/` subfolders
  - `src/hooks`: settings, theme, data loading
  - `src/lib`: Supabase client, NAD and Windhoek formatting
  - `src/services`: lookups
  - `src/storage`: uploads, signed URLs, image optimisation
  - `src/reports`: PDF builder
  - `src/types`: database types
  - `supabase/migrations`, `supabase/functions`, `tests/`

## Phases

| Phase | Scope | Status |
|---|---|---|
| 1 Foundation | Scaffold, dependencies, env template, routing, layout | Done |
| 2 Database | 15 migrations, RLS, triggers, storage, tests | Done; applied to production |
| 3 Authentication | Login, password reset, roles, shared login, account management | Done; needs first real accounts |
| 4 Design & dashboard | Glass UI, floating nav, light/dark, accent, statistics, charts | Done |
| 5 Donations | Repository, gallery, uploads, verification workflow | Done |
| 6 Finance | Ledger, Treasurer workflow, adjustments, audit, summaries | Done |
| 7 Meetings & outreach | Calendar, agenda, attendance, minutes, activity timeline | Done |
| 8 Documents & reports | Repository, versions, monthly/quarterly/annual/category reports, PDF, print, archive | Done |
| 9 Public portal | Financial and goods submissions, reference numbers, status check, payment layer | Done for bank transfer/cash. Gateway awaits a provider decision |
| 10 Notifications | Email/SMS/WhatsApp providers, schedule, templates, delivery log | Code deployed. Sends once credentials and cron are configured |
| 11 Admin & wallpaper | All settings sections, wallpaper upload, preview, publish, history | Done |
| 12 Testing & deployment | Tests, build, Hostinger guide | Done. End-to-end testing of signed-in screens pending real accounts |

## Decisions needed from the church

1. **Payment gateway** for online card or mobile payments (provider and merchant account).
2. **Email, SMS and WhatsApp providers** and their accounts. Defaults: Resend, Twilio, Meta Cloud API.
3. **Expenditure authorisation threshold.** The default is N$5,000.
4. **Whether committee members see financial totals.** The default is yes; change it in Settings → Financial.
5. **Production domain** (for the Supabase redirect URLs).
