# Deploying to Hostinger

The website is a **static single-page app**: HTML, JS and CSS files. All server logic lives in Supabase (database, auth, storage, Edge Functions). It therefore works on **any** Hostinger plan with a public web root. Shared Web Hosting, Cloud and Business all qualify, and **no Node.js process is required** on Hostinger.

## 1. Build

On your computer, in the project folder, with `.env.local` filled in (see ENVIRONMENT_SETUP.md):

```powershell
npm ci
```
```powershell
npm run build
```

This creates the `dist/` folder. The Supabase URL and public key are baked into the build, so rebuild whenever they change.

## 2. Files to upload

Upload the **contents** of `dist/`, not the folder itself, into your domain's web root (usually `public_html/`):

```
public_html/
  .htaccess        ← SPA routing + HTTPS redirect + security headers (hidden file!)
  index.html
  favicon.svg
  assets/…         ← all JS/CSS bundles
```

Upload with **hPanel → Files → File Manager → Upload**, or by FTP/SFTP (hPanel → Files → FTP Accounts). Make sure `.htaccess` is included: File Manager hides dotfiles unless "Show hidden files" is enabled. When re-deploying, delete the old `assets/` folder first.

Do **not** upload `.env.local`, `src/`, `supabase/` or `node_modules/`.

## 3. Environment variables

Hostinger never needs them. They are compiled into the build in step 1. Secrets for email, SMS, WhatsApp and payments live in **Supabase Edge Function secrets**, never on Hostinger.

## 4. SPA routing

The included `.htaccess` sends every path that isn't a real file to `index.html`, so links such as `/donations/…` or `/reset-password` work after a refresh. Hostinger serves sites with LiteSpeed, which honours Apache `.htaccess` rules. If refreshing a deep link gives a 404, the `.htaccess` file is missing.

## 5. Connect the domain

- **Domain registered at Hostinger:** hPanel → Websites → *Add website* or *Domains*, then point it at the hosting plan.
- **Domain registered elsewhere:** at your registrar, either set the nameservers to Hostinger's (`ns1.dns-parking.com`, `ns2.dns-parking.com`), or create an `A` record pointing to the IP shown in hPanel → Hosting → Details.
- **Subdomain** (e.g. `outreach.yourchurch.org`): hPanel → Domains → Subdomains → create it. Upload the files into the subdomain's folder.

DNS changes can take up to 24 hours.

## 6. HTTPS

hPanel → Security → **SSL** → install the free Let's Encrypt certificate for the domain (and `www.` if used). The `.htaccess` already redirects HTTP to HTTPS.

## 7. Point Supabase at the live domain

In Supabase → Authentication → **URL Configuration**:
- **Site URL:** `https://your-domain`
- **Redirect URLs:** add `https://your-domain/reset-password`

Optionally set the Edge Function secret `ALLOWED_ORIGIN=https://your-domain`.

## 8. Verify connectivity

1. Open `https://your-domain/donate`. The church name and welcome text load from the database. If you see "Supabase is not configured", the build was made without `.env.local`.
2. Open `https://your-domain/dashboard` while signed out. You should be redirected to `/login`.
3. Sign in as the Super Administrator. The dashboard should load without errors.
4. Refresh on `https://your-domain/settings/appearance`. It must not show a 404.
5. In the browser's developer tools (F12 → Network), requests go to `jebwnletmmkuzjkbwtoa.supabase.co` over HTTPS, and nothing is blocked.
