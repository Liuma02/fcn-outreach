import { Bell, Building2, FolderCog, ImageIcon, KeyRound, LogIn, Palette, ShieldCheck, Users, Wallet } from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import type { Capability } from '../../auth/permissions'
import { Page } from '../../components/layout/AppShell'
import { Button, Card, CardHeader, cx, ErrorBox, Field, FilePicker, Input, Notice, PageHeader, Spinner, Textarea, useToast } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { useSettings } from '../../hooks/useSettings'
import { fmtDateTime } from '../../lib/format'
import { must, supabase } from '../../lib/supabase'
import { profileNames } from '../../services/lookups'
import { IMAGE_TYPES, uploadFile, validateFile } from '../../storage/files'
import AppearanceSettings from './Appearance'
import CatalogSettings from './Catalogs'
import MemberSettings from './Members'
import NotificationSettings from './Notifications'
import LoginWallpaperSettings from './LoginWallpapers'
import WallpaperSettings from './Wallpaper'

const TABS: { to: string; label: string; icon: ReactNode; cap?: Capability; any?: Capability[] }[] = [
  { to: 'general', label: 'General', icon: <Building2 className="size-4" />, cap: 'settings.admin' },
  { to: 'appearance', label: 'Appearance', icon: <Palette className="size-4" /> },
  { to: 'wallpaper', label: 'Dashboard wallpaper', icon: <ImageIcon className="size-4" />, cap: 'wallpaper.manage' },
  { to: 'login-wallpapers', label: 'Login wallpapers', icon: <LogIn className="size-4" />, cap: 'wallpaper.manage' },
  { to: 'members', label: 'Members & access', icon: <Users className="size-4" />, cap: 'members.manage' },
  { to: 'notifications', label: 'Notifications', icon: <Bell className="size-4" />, cap: 'settings.admin' },
  { to: 'finance', label: 'Financial', icon: <Wallet className="size-4" />, any: ['settings.admin', 'finance.write'] },
  { to: 'repository', label: 'Repository', icon: <FolderCog className="size-4" />, any: ['settings.admin', 'document.manage'] },
  { to: 'security', label: 'Security', icon: <ShieldCheck className="size-4" /> },
]

export default function Settings() {
  const { can } = useAuth()
  const tabs = TABS.filter((t) => (!t.cap || can(t.cap)) && (!t.any || t.any.some(can)))
  const allowed = (to: string) => tabs.some((t) => t.to === to)
  return (
    <Page>
      <PageHeader title="Settings" subtitle={can('settings.admin') ? 'System administration' : 'Your preferences'} />
      <div className="grid lg:grid-cols-[220px_1fr] gap-5">
        <Card className="p-2 h-fit lg:sticky lg:top-24">
          <nav className="flex lg:flex-col gap-1 overflow-x-auto">
            {tabs.map((t) => (
              <NavLink key={t.to} to={`/settings/${t.to}`} className={({ isActive }) => cx('flex items-center gap-2 rounded-xl px-3 py-2 text-sm whitespace-nowrap', isActive ? 'bg-accent text-accent-fg' : 'hover:bg-navy-900/5 dark:hover:bg-white/10')}>
                {t.icon}{t.label}
              </NavLink>
            ))}
          </nav>
        </Card>
        <div className="min-w-0">
          <Routes>
            <Route index element={<Navigate to={tabs[0]?.to ?? 'appearance'} replace />} />
            {allowed('general') && <Route path="general" element={<GeneralSettings />} />}
            <Route path="appearance" element={<AppearanceSettings />} />
            {allowed('wallpaper') && <Route path="wallpaper" element={<WallpaperSettings />} />}
            {allowed('login-wallpapers') && <Route path="login-wallpapers" element={<LoginWallpaperSettings />} />}
            {allowed('members') && <Route path="members" element={<MemberSettings />} />}
            {allowed('notifications') && <Route path="notifications" element={<NotificationSettings />} />}
            {allowed('finance') && <Route path="finance" element={<CatalogSettings kind="finance" />} />}
            {allowed('repository') && <Route path="repository" element={<CatalogSettings kind="repository" />} />}
            <Route path="security" element={<SecuritySettings />} />
            <Route path="*" element={<Navigate to="/settings" replace />} />
          </Routes>
        </div>
      </div>
    </Page>
  )
}

function GeneralSettings() {
  const { general, save, all, logoUrl } = useSettings()
  const toast = useToast()
  const [f, setF] = useState(general)
  const [portal, setPortal] = useState<any>(all['portal.config'] ?? {})
  const [busy, setBusy] = useState(false)
  useEffect(() => setF(general), [general])
  useEffect(() => setPortal(all['portal.config'] ?? {}), [all])
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))
  const bank = portal.bank_details ?? {}

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true)
    try { await save('general', f); await save('portal.config', portal); toast('Settings saved') } catch (err) { toast((err as Error).message, 'err') } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="space-y-5">
      <Card>
        <CardHeader title="Church identity" />
        <div className="px-5 pb-5 grid sm:grid-cols-2 gap-4">
          <Field label="Church name"><Input value={f.church_name} onChange={(e) => set('church_name', e.target.value)} /></Field>
          <Field label="Repository name"><Input value={f.repository_name} onChange={(e) => set('repository_name', e.target.value)} /></Field>
          <Field label="Short name"><Input value={f.short_name} onChange={(e) => set('short_name', e.target.value)} /></Field>
          <Field label="Currency" hint="The ledger is fixed to NAD"><Input value={`${f.currency} (${f.currency_symbol})`} disabled /></Field>
          <Field label="Timezone"><Input value={f.timezone} disabled /></Field>
          <Field label="Contact email"><Input type="email" value={f.contact_email} onChange={(e) => set('contact_email', e.target.value)} /></Field>
          <Field label="Contact phone"><Input value={f.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} /></Field>
          <Field label="Address" className="sm:col-span-2"><Textarea rows={2} value={f.address} onChange={(e) => set('address', e.target.value)} /></Field>
          <div className="sm:col-span-2 flex items-center gap-4">
            {logoUrl ? <img src={logoUrl} alt="Church logo" className="size-16 rounded-full object-cover" /> : <div className="size-16 rounded-full bg-navy-800 text-gold-400 grid place-items-center text-xs font-bold">FCN</div>}
            <div className="flex-1"><FilePicker accept={IMAGE_TYPES.join(',')} label="Upload logo" hint="Square PNG/JPG/WEBP · up to 2 MB" onFiles={async (l) => {
              const file = l[0]; if (!file) return
              const v = validateFile(file, IMAGE_TYPES, 2); if (v) return toast(v, 'err')
              try { const path = await uploadFile('branding', `logo-${Date.now()}.${file.name.split('.').pop()}`, file); const next = { ...f, logo_path: path }; setF(next); await save('general', next); toast('Logo updated') }
              catch (err) { toast((err as Error).message, 'err') }
            }} /></div>
          </div>
        </div>
      </Card>
      <Card>
        <CardHeader title="Public donation portal" subtitle="Shown publicly at /donate — do not enter anything confidential" />
        <div className="px-5 pb-5 grid sm:grid-cols-2 gap-4">
          <label className="sm:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={portal.enabled !== false} onChange={(e) => setPortal({ ...portal, enabled: e.target.checked })} />Portal open for submissions</label>
          <Field label="Welcome text" className="sm:col-span-2"><Textarea rows={2} value={portal.intro ?? ''} onChange={(e) => setPortal({ ...portal, intro: e.target.value })} /></Field>
          {(['account_name', 'bank', 'branch_code', 'account_number'] as const).map((k) => (
            <Field key={k} label={`Bank: ${k.replace('_', ' ')}`}><Input value={bank[k] ?? ''} onChange={(e) => setPortal({ ...portal, bank_details: { ...bank, [k]: e.target.value } })} /></Field>
          ))}
          <Field label="Goods drop-off instructions" className="sm:col-span-2"><Textarea rows={2} value={portal.dropoff_instructions ?? ''} onChange={(e) => setPortal({ ...portal, dropoff_instructions: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Notice>Online card / mobile payments: no payment provider is configured, so the portal offers bank transfer (EFT) and cash only. See ENVIRONMENT_SETUP.md to connect a Namibian gateway; payments are only marked successful after server-side confirmation.</Notice></div>
        </div>
      </Card>
      <div className="flex justify-end"><Button type="submit" variant="primary" loading={busy}>Save settings</Button></div>
    </form>
  )
}

function SecuritySettings() {
  const { can, isShared, session } = useAuth()
  const { get, save } = useSettings()
  const toast = useToast()
  const sec = get('security') ?? { session_timeout_minutes: 60, shared_session_timeout_minutes: 30 }
  const [timeouts, setTimeouts] = useState(sec)
  useEffect(() => setTimeouts(get('security') ?? sec), [get('security')]) // eslint-disable-line react-hooks/exhaustive-deps
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const logs = useAsync(async () => {
    if (!can('activity.view')) return null
    const rows = must(await supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100)) as any[]
    const audit = must(await supabase.from('donation_verifications').select('id, to_status, note, acted_by, created_at, donation_id').order('created_at', { ascending: false }).limit(50)) as any[]
    const names = await profileNames([...rows.map((r) => r.actor_id), ...audit.map((a) => a.acted_by)])
    return { rows, audit, names }
  }, [])

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Your password" icon={<KeyRound className="size-4" />} />
        <div className="px-5 pb-5">
          {isShared ? <Notice>The shared committee password is managed by the Super Administrator under Members & access.</Notice> : (
            <form className="grid sm:grid-cols-3 gap-3 items-end" onSubmit={async (e) => {
              e.preventDefault(); setErr(null)
              if (pw.length < 10) return setErr('Use at least 10 characters.')
              if (pw !== pw2) return setErr('Passwords do not match.')
              const { error } = await supabase.auth.updateUser({ password: pw })
              if (error) return setErr(error.message)
              setPw(''); setPw2(''); toast('Password changed')
            }}>
              <Field label="New password"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
              <Field label="Confirm"><Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
              <Button type="submit" variant="primary">Change password</Button>
              <div className="sm:col-span-3"><ErrorBox error={err} /></div>
            </form>
          )}
          <p className="text-xs text-navy-500 mt-3">Signed in as {session?.user.email}. Last sign-in {fmtDateTime(session?.user.last_sign_in_at)}.</p>
          <Button className="mt-3" size="sm" onClick={async () => { await supabase.auth.signOut({ scope: 'global' }); }}>Sign out on all devices</Button>
        </div>
      </Card>
      {can('settings.admin') && (
        <Card>
          <CardHeader title="Session management" subtitle="Inactive sessions are signed out automatically" />
          <div className="px-5 pb-5 grid sm:grid-cols-3 gap-3 items-end">
            <Field label="Individual accounts (minutes)"><Input type="number" min={5} max={720} value={timeouts.session_timeout_minutes} onChange={(e) => setTimeouts({ ...timeouts, session_timeout_minutes: Number(e.target.value) })} /></Field>
            <Field label="Shared committee login (minutes)"><Input type="number" min={5} max={240} value={timeouts.shared_session_timeout_minutes} onChange={(e) => setTimeouts({ ...timeouts, shared_session_timeout_minutes: Number(e.target.value) })} /></Field>
            <Button variant="primary" onClick={() => save('security', timeouts).then(() => toast('Saved'), (e) => toast(e.message, 'err'))}>Save</Button>
          </div>
        </Card>
      )}
      {can('activity.view') && (
        <Card>
          <CardHeader title="Review & activity log" subtitle="Recent approval decisions and logged actions" />
          <div className="px-5 pb-5 overflow-x-auto">
            {logs.loading ? <Spinner /> : (
              <table className="w-full text-sm"><thead><tr className="text-left text-xs text-navy-500"><th className="py-1">When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead>
                <tbody>
                  {[...(logs.data?.audit ?? []).map((a: any) => ({ when: a.created_at, who: a.acted_by, action: `donation → ${a.to_status}`, detail: a.note })),
                    ...(logs.data?.rows ?? []).map((r: any) => ({ when: r.created_at, who: r.actor_id, action: r.action, detail: r.actor_label ?? '' }))]
                    .sort((a, b) => b.when.localeCompare(a.when)).slice(0, 100).map((x, i) => (
                      <tr key={i} className="border-t border-navy-900/5 dark:border-white/5"><td className="py-1.5 whitespace-nowrap">{fmtDateTime(x.when)}</td><td>{x.who ? logs.data?.names[x.who] : 'Public portal'}</td><td>{x.action}</td><td className="text-xs text-navy-500">{x.detail}</td></tr>
                    ))}
                </tbody></table>
            )}
            <p className="text-xs text-navy-500 mt-3">Financial changes have their own tamper-proof audit trail on each ledger entry. Sign-in history is available in the Supabase dashboard (Authentication → Logs).</p>
          </div>
        </Card>
      )}
    </div>
  )
}
