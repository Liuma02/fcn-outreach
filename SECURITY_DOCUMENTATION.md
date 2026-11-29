# Security documentation

## Principles

1. **The database is the authority.** Every permission is enforced by Row Level Security, guarded functions and triggers. The UI's role checks (`src/auth/permissions.ts`) only hide buttons.
2. **No secrets in the browser.** The site holds only the Supabase URL and publishable key, and refuses to start if a service-role key is supplied. Service-role access happens only inside Edge Functions.
3. **Money is append-only.** Verified ledger rows, adjustments, audit logs, donation verification history, wallpaper history and the activity log cannot be updated or deleted. Triggers enforce this even for the database owner.

## Role matrix (enforced in Postgres)

| Capability | Super Admin | Chairperson | Treasurer | Committee (shared) | Public |
|---|---|---|---|---|---|
| Read ledger and receipts | ✓ | ✓ | ✓ | — | — |
| Create/edit pending ledger entries, receipts | — | — | ✓ | — | — |
| Verify / reject / void / reverse | — | — | ✓ | — | — |
| Authorise expenditure above threshold | ✓ | ✓ | — | — | — |
| Read financial audit log | ✓ | — | ✓ | — | — |
| Financial totals (dashboard) | ✓ | ✓ | ✓ | if enabled in settings | — |
| Approve non-financial donations, activities, documents | ✓ | ✓ | — | — | — |
| Verify financial donations into the ledger | — | — | ✓ | — | — |
| Submit donations / activities / documents (as Pending) | ✓ | ✓ | ✓ | ✓ | portal only |
| Schedule meetings, minutes, attendance | ✓ | ✓ | — | view; approved minutes only | — |
| Generate reports | ✓ | ✓ | ✓ | view published | — |
| Directory: read active places | ✓ | ✓ | ✓ | ✓ | — |
| Directory: add, edit, deactivate, delete, see inactive | ✓ | — | — | — | — |
| Settings, accounts, wallpaper | ✓ | roster only | categories | own preferences | — |

The Super Administrator has oversight but no write access to the ledger. Every financial change is made by the Treasurer and traceable to them.

## Shared committee login

A shared account cannot identify a person. Records store the shared account, the time, and an optional free-text "submitted by" name, which is labelled as unverified everywhere it appears. The shared login has a shorter idle timeout (30 min by default). It cannot change its own account type or status. Only the Super Administrator sets its password, through `admin-users`. Known limitation: anyone holding the shared password could still call Supabase's password-change API directly. Rotate the shared password whenever membership changes. Individual accounts can be added later through `member_access`.

## Storage

All buckets are private except `branding` (the logo). Files are served through signed URLs that expire after one hour. Bucket-level MIME and size limits are enforced by Supabase: photos 10 MB, documents 25 MB, wallpapers 12 MB, portal photos 5 MB. Document file access follows the document row's visibility (committee / leadership / finance). Financial receipts can be read only by finance roles and are never deletable. Anonymous visitors can upload only into their own single-use token folder for 2 hours, and can never list or read files.

## Public portal hardening

There is no table access for anonymous visitors. Submissions go through validating functions with a honeypot field and an IP-hash throttle (6 per hour). Donor contact details are visible only to committee roles, never publicly. A payment is never marked paid by the browser; only a signature-verified webhook can confirm one.

## Function privileges

Postgres grants EXECUTE on new functions to everyone, so migration 0014 sets explicit grants:
- Trigger and internal functions have no API access.
- Signed-in functions are granted to `authenticated` only.
- The seven narrowly scoped portal and helper functions are granted to `anon`.

## Verification performed (25 Nov 2026)

- **Database tests:** 28 tests in `tests/db/database.test.ts`, covering anon, no-role user, committee, chair, treasurer and super admin, the ledger, reversals, threshold authorisation, audit immutability, storage, wallpaper and the portal.
- **Live checks on the production project:**
  - **Anonymous visitors:** reads of donations, ledger and audit tables returned nothing. Only the 3 public settings were readable, direct inserts were rejected by RLS, and protected functions returned "permission denied".
  - **Edge Functions:** they refuse calls without a valid admin token or cron secret.
- **Supabase security advisor:** reviewed after hardening. The remaining notices are the intentional public portal functions and signed-in functions that check roles internally.

## Operational recommendations

- Disable public sign-ups in Supabase Auth.
- Use custom SMTP for password-reset emails.
- Enable MFA on the Supabase dashboard account.
- Review **Authentication → Logs** for sign-in history.
- Back up regularly: daily backups are included on paid Supabase plans.

## Directory

Row Level Security enforces the rules above; `anon` has no table privileges at all. The database sets the author fields, checks phone, email and website formats (only `http`/`https` links), and refuses coordinates outside Namibia (about 2 km tolerance). Every change is written to the append-only activity log. Deleting a place is permanent.

Opening the Directory loads map images from OpenStreetMap, which therefore sees the visitor's IP address and the map area viewed. Place details are never sent to it.
