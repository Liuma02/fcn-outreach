# Environment setup

## 1. Frontend environment variables

Create `.env.local` in the project root. It is git-ignored. For this project it already exists:

```
VITE_SUPABASE_URL=https://jebwnletmmkuzjkbwtoa.supabase.co
VITE_SUPABASE_ANON_KEY=<publishable key: Supabase → Project Settings → API Keys>
```

Only **public** values go here, because everything prefixed `VITE_` is compiled into the website. The app refuses to start if a service-role key is put in this variable.

## 2. Local development

```powershell
npm install
```
```powershell
npm run dev
```
```powershell
npm test
```

`npm test` runs the unit tests and the database tests. The database tests apply every migration to an embedded Postgres (PGlite) and check RLS for each role.

## 3. First Super Administrator (one time)

1. In Supabase, go to **Authentication → Users → Add user**. Enter your email and a strong password, and tick "Auto confirm".
2. In **SQL Editor**, run (as the project owner):
   ```sql
   select public.admin_assign_role('you@example.com', 'super_admin');
   ```
3. Sign in to the app. Create the Chairperson, Treasurer and shared committee login under **Settings → Members & access → Create account**. That page uses the `admin-users` Edge Function.

## 4. Supabase Auth settings (dashboard)

- **Authentication → URL Configuration:** set the Site URL to your domain (e.g. `https://outreach.yourchurch.org`). Add `https://outreach.yourchurch.org/reset-password` to Redirect URLs.
- **Authentication → Providers → Email:** keep email sign-in enabled. Disable "Allow new users to sign up", so that only the Super Administrator creates accounts.
- **Authentication → Emails:** configure custom SMTP for reliable password-reset emails. Supabase's built-in sender is rate-limited.

## 5. Edge Functions

| Function | Status | JWT check | Purpose |
|---|---|---|---|
| `admin-users` | **Deployed** | Supabase JWT + Super Admin role | Create/invite accounts, set passwords |
| `meeting-reminders` | **Deployed** | Own check (admin JWT or `x-cron-secret`) | Status, test messages, scheduled reminders |
| `payment-initiate` | Source only | none (public) | Start a gateway payment. Returns 501 until configured |
| `payment-webhook` | Source only | Provider signature | The only place a payment can be confirmed |

To deploy from your machine: `npx supabase functions deploy <name> --project-ref jebwnletmmkuzjkbwtoa`.

### Secrets (Supabase → Edge Functions → Secrets)

| Secret | Needed for |
|---|---|
| `RESEND_API_KEY` | Email reminders. Also set a verified "From address" in Settings → Notifications |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | SMS reminders |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, optional `WHATSAPP_TEMPLATE_LANG` | WhatsApp reminders. Needs an approved template whose 5 body parameters are: member name, meeting title, date, time, location |
| `CRON_SECRET` | A long random string used by the scheduler below |
| `ALLOWED_ORIGIN` | Optional. Your site's origin, to restrict CORS |
| `PAYMENT_PROVIDER` + provider keys | Online payments (see §7) |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically. Never copy the service-role key anywhere else.

## 6. Scheduling meeting reminders

After setting `CRON_SECRET`, run this once in the SQL Editor. It needs the `pg_cron` and `pg_net` extensions; enable them under Database → Extensions:

```sql
select cron.schedule('fcn-meeting-reminders', '0 * * * *', $$
  select net.http_post(
    url := 'https://jebwnletmmkuzjkbwtoa.supabase.co/functions/v1/meeting-reminders',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret','<YOUR CRON_SECRET>'),
    body := '{"action":"run"}'::jsonb)
$$);
```

It runs every hour. The function sends only at the hour set in Settings → Notifications, and only for channels that are enabled **and** have credentials. Everything else is logged as `skipped_not_configured`. A unique index prevents duplicate sends.

## 7. Online payments (decision needed)

No Namibian payment gateway is configured, so the portal offers bank transfer and cash only, and nothing claims a payment succeeded. To add one:

1. Choose and contract a provider (e.g. your bank's e-commerce gateway, PayToday or DPO).
2. Implement its adapter in `supabase/functions/_shared/payments.ts`, using `createCheckout` and `verifyWebhook` with signature checking.
3. Set `PAYMENT_PROVIDER` and the provider's secrets, then deploy `payment-initiate` (no JWT) and `payment-webhook` (no JWT; verifies signatures).
4. Register the webhook URL `…/functions/v1/payment-webhook` with the provider.
5. Turn on `gateway_enabled` in the `portal.config` setting.

A confirmed gateway payment moves the donation to *Under review* and notifies the Treasurer. The Treasurer still verifies it into the ledger.
## Directory map

The map uses OpenStreetMap by default: no account or key, but the attribution must stay visible, and the public tile service has a usage policy (https://operations.osmfoundation.org/policies/tiles/) and no uptime guarantee. To switch provider, set `VITE_MAP_TILE_URL` and `VITE_MAP_ATTRIBUTION` and rebuild. Both are public in the browser, so use only keys meant for browsers.
