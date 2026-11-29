# Development progress

_Last updated: 25 November 2026_

## Completed and verified

- [x] **Phase 1:** Vite + React + TS + Tailwind project, env template, guarded Supabase client, routing, `.htaccess`.
- [x] **Phase 2:** 17 SQL migrations. Applied to Supabase project `fcnoutreach`; the live object counts match the tested copy (38 tables, 4 views, 80 table policies, 28 storage policies after migration 15, 9 buckets). 29 automated database tests pass.
- [x] **Security hardening:** migration 0014 applied after the Supabase advisor review. Anonymous access probed against production (all blocked as designed).
- [x] **Phases 3–11 UI:** every screen implemented against real tables and functions. No mock data and no placeholder buttons.
- [x] **Edge Functions:** `admin-users` and `meeting-reminders` deployed; both reject unauthenticated calls (checked live).
- [x] **Build:** `npm run build` succeeds; `dist/` includes `.htaccess`.
- [x] **Tests:** `npm test` gives 37 passing (8 unit, 29 database).
- [x] **Browser check:** login and public donation pages render with live data (desktop and mobile, light and dark); a signed-out visit to a private page redirects to login; no console errors.
- [x] **Dashboard photo gallery:** the financial chart on the dashboard is replaced by a live slideshow of donation and outreach photos (migration 16 adds both photo tables to Realtime). Currency now always shows as N$.
- [x] **Login page wallpapers:** Settings → Login wallpapers lets the Super Administrator upload several images that cross-fade behind the sign-in page, set their order, rotation speed (3–120 s), brightness and overlay, and hide or remove them. Images live in the public `login-wallpapers` bucket (migration 17); removing one deletes its files. Not yet tried with a real upload.

## Not yet verified (needs real accounts)

- [ ] Signed-in screens end to end in the browser: dashboard, donations, finance, meetings, outreach, documents, reports and PDF export, settings and wallpaper. Their database logic is covered by the tests; the screens themselves have not been clicked through.
- [ ] Creating accounts from Settings → Members (`admin-users`) with a real admin session.
- [ ] A public submission end to end on production. Not done, to avoid placing a test record in the live database.

## Outstanding (configuration or decisions)

- [ ] First Super Administrator account (Supabase dashboard + `admin_assign_role`).
- [ ] Email/SMS/WhatsApp provider secrets + `CRON_SECRET` + cron job (ENVIRONMENT_SETUP §5–6).
- [ ] Payment gateway choice and adapter (ENVIRONMENT_SETUP §7). Until then the portal offers bank transfer and cash.
- [ ] Banking details for the portal (Settings → General).
- [ ] Production domain, SSL, Supabase redirect URLs (HOSTINGER_DEPLOYMENT.md).

## Known limitations

- A shared login cannot attribute actions to individuals (by design; see SECURITY_DOCUMENTATION.md).
- Setting a password from the admin screen does not end sessions that are already signed in; they end at the idle timeout.
- The main JS bundle is about 520 KB (150 KB gzipped). The report PDF code loads only on report pages.
- Performance advisor items (RLS `auth.uid()` initplan, unindexed audit foreign keys) are negligible at a single church's data volume. Revisit if tables grow past ~100k rows.

## Directory (29 November 2026)

- **Implemented and tested locally.** Migration 18 was applied to the production database on 29 November 2026.
- Tested: `npm test` (50 tests, 13 of them new: 6 in `tests/directory.test.ts` and 7 in `tests/db/database.test.ts`), and a click-through against a local embedded database running all migrations: add, edit, drag pin, deactivate, reactivate, delete, search, failed save, member view, phone width.
- Not tested: real phones, screen readers, the production database.
- Google Maps link reader (`src/lib/mapLink.ts`): implemented, 49 tests, clicked through locally. Not tested with links copied from Google Maps itself. Short links are refused with instructions.
- Pins are not clustered.
