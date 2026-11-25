import { KeyRound, Pencil, Plus, UserPlus, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { ROLE_LABEL, type AppRole } from '../../auth/permissions'
import { Badge, Button, Card, CardHeader, Checkbox, EmptyState, ErrorBox, Field, Input, Modal, Notice, Select, Spinner, StatusBadge, Textarea, useToast } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { fmtDate } from '../../lib/format'
import { must, supabase } from '../../lib/supabase'
import type { CommitteeMember, Profile } from '../../types/db'

const ROLES: AppRole[] = ['super_admin', 'chairperson', 'treasurer', 'committee']
type Channel = 'email' | 'sms' | 'whatsapp'

async function adminCall(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body })
  if (error) {
    let msg = error.message
    try { const ctx = await (error as any).context?.json?.(); if (ctx?.error) msg = ctx.error } catch { /* ignore */ }
    if (/Failed to send|not found|404/i.test(msg)) msg = 'The admin-users Edge Function is not deployed yet. See ENVIRONMENT_SETUP.md → Edge Functions.'
    throw new Error(msg)
  }
  return data
}

export default function MemberSettings() {
  const { can, session } = useAuth()
  const toast = useToast()
  const admin = can('settings.admin')
  const [editMember, setEditMember] = useState<CommitteeMember | 'new' | null>(null)
  const [newAccount, setNewAccount] = useState(false)
  const [pwFor, setPwFor] = useState<Profile | null>(null)

  const members = useAsync(async () => {
    const [m, p] = await Promise.all([
      supabase.from('committee_members').select('*').is('deleted_at', null).order('full_name'),
      supabase.from('notification_preferences').select('*'),
    ])
    return { list: (m.data ?? []) as CommitteeMember[], prefs: (p.data ?? []) as { id: string; committee_member_id: string; channel: Channel; enabled: boolean }[] }
  }, [])
  const accounts = useAsync(async () => {
    if (!admin) return []
    const [p, r] = await Promise.all([supabase.from('profiles').select('*').order('created_at'), supabase.from('user_roles').select('*')])
    const roles = (r.data ?? []) as { id: string; user_id: string; role: AppRole }[]
    return ((p.data ?? []) as Profile[]).map((x) => ({ ...x, roles: roles.filter((y) => y.user_id === x.id) }))
  }, [admin])

  async function toggleRole(userId: string, role: AppRole, on: boolean) {
    try {
      if (on) must(await supabase.from('user_roles').insert({ user_id: userId, role, granted_by: session!.user.id }))
      else must(await supabase.from('user_roles').delete().eq('user_id', userId).eq('role', role))
      await accounts.reload()
    } catch (e) { toast((e as Error).message, 'err') }
  }
  async function setStatus(p: Profile, status: string) {
    try { must(await supabase.from('profiles').update({ status }).eq('id', p.id).select('id').single()); toast(`Account ${status}`); await accounts.reload() }
    catch (e) { toast((e as Error).message, 'err') }
  }
  async function setPref(memberId: string, channel: Channel, enabled: boolean) {
    const r = await supabase.from('notification_preferences').upsert({ committee_member_id: memberId, channel, enabled }, { onConflict: 'committee_member_id,channel' })
    if (r.error) toast(r.error.message, 'err'); else await members.reload()
  }
  const prefOn = (id: string, c: Channel) => members.data?.prefs.find((p) => p.committee_member_id === id && p.channel === c)?.enabled ?? (c === 'email')

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Committee roster" subtitle="People on the Outreach Advisory Committee — used for attendance, participants and reminders" icon={<Users className="size-4" />}
          action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditMember('new')}>Add member</Button>} />
        <div className="px-5 pb-5 overflow-x-auto">
          {members.loading ? <Spinner /> : !members.data?.list.length ? <EmptyState title="No members added" /> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-navy-500"><th className="py-2">Name</th><th>Position</th><th>Contact</th><th className="text-center">Email</th><th className="text-center">SMS</th><th className="text-center">WhatsApp</th><th /></tr></thead>
              <tbody>
                {members.data.list.map((m) => (
                  <tr key={m.id} className="border-t border-navy-900/5 dark:border-white/5">
                    <td className="py-2">{m.full_name}{!m.is_active && <Badge className="ml-2">Inactive</Badge>}</td>
                    <td>{m.position ?? '—'}</td>
                    <td className="text-xs">{m.email}<br />{m.phone}</td>
                    {(['email', 'sms', 'whatsapp'] as Channel[]).map((c) => (
                      <td key={c} className="text-center"><input type="checkbox" aria-label={`${c} reminders for ${m.full_name}`} checked={prefOn(m.id, c)} onChange={(e) => void setPref(m.id, c, e.target.checked)} /></td>
                    ))}
                    <td className="text-right"><button aria-label={`Edit ${m.full_name}`} onClick={() => setEditMember(m)} className="p-1.5"><Pencil className="size-4" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {admin && (
        <Card>
          <CardHeader title="Login accounts & roles" subtitle="Individual accounts for the Super Administrator, Chairperson and Treasurer; one shared committee login" icon={<KeyRound className="size-4" />}
            action={<Button size="sm" variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setNewAccount(true)}>Create account</Button>} />
          <div className="px-5 pb-5 space-y-3">
            <Notice>A shared login cannot identify which committee member performed an action. Submissions record the shared account, the time and any name typed in — nothing is attributed to an individual.</Notice>
            {accounts.loading ? <Spinner /> : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-navy-500"><th className="py-2">Account</th><th>Type</th>{ROLES.map((r) => <th key={r} className="text-center">{ROLE_LABEL[r].split(' ').pop()}</th>)}<th>Status</th><th /></tr></thead>
                <tbody>
                  {(accounts.data ?? []).map((a) => (
                    <tr key={a.id} className="border-t border-navy-900/5 dark:border-white/5">
                      <td className="py-2"><p>{a.full_name || '—'}</p><p className="text-xs text-navy-500">{a.email} · since {fmtDate(a.created_at)}</p></td>
                      <td>{a.account_type === 'shared' ? <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200">Shared</Badge> : 'Individual'}</td>
                      {ROLES.map((r) => (
                        <td key={r} className="text-center"><input type="checkbox" aria-label={`${ROLE_LABEL[r]} for ${a.email}`} checked={a.roles.some((x) => x.role === r)}
                          disabled={a.id === session?.user.id && r === 'super_admin'} onChange={(e) => void toggleRole(a.id, r, e.target.checked)} /></td>
                      ))}
                      <td><StatusBadge status={a.status === 'active' ? 'approved' : 'rejected'} className="capitalize" /> <span className="text-xs">{a.status}</span></td>
                      <td className="text-right whitespace-nowrap">
                        <Button size="sm" variant="ghost" onClick={() => setPwFor(a)}>Set password</Button>
                        {a.id !== session?.user.id && (a.status === 'active'
                          ? <Button size="sm" variant="ghost" className="text-red-600" onClick={() => void setStatus(a, 'suspended')}>Suspend</Button>
                          : <Button size="sm" variant="ghost" onClick={() => void setStatus(a, 'active')}>Activate</Button>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </div>
        </Card>
      )}

      {editMember && <MemberDialog member={editMember === 'new' ? null : editMember} onClose={() => setEditMember(null)} onDone={() => { setEditMember(null); void members.reload() }} />}
      {newAccount && <AccountDialog onClose={() => setNewAccount(false)} onDone={() => { setNewAccount(false); void accounts.reload() }} />}
      {pwFor && <PasswordDialog profile={pwFor} onClose={() => setPwFor(null)} />}
    </div>
  )
}

function MemberDialog({ member, onClose, onDone }: { member: CommitteeMember | null; onClose: () => void; onDone: () => void }) {
  const { session } = useAuth()
  const [f, setF] = useState({ full_name: member?.full_name ?? '', position: member?.position ?? '', email: member?.email ?? '', phone: member?.phone ?? '', whatsapp: member?.whatsapp ?? '', joined_on: member?.joined_on ?? '', notes: member?.notes ?? '', is_active: member?.is_active ?? true })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: any) => setF((p) => ({ ...p, [k]: v }))
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    const phoneOk = (s: string) => !s || /^\+?[0-9 ]{7,16}$/.test(s)
    if (!phoneOk(f.phone) || !phoneOk(f.whatsapp)) { setBusy(false); return setErr('Phone numbers should be in international format, e.g. +264 81 123 4567') }
    const row = { ...f, position: f.position || null, email: f.email || null, phone: f.phone.replace(/\s/g, '') || null, whatsapp: f.whatsapp.replace(/\s/g, '') || null, joined_on: f.joined_on || null, notes: f.notes || null }
    try {
      if (member) must(await supabase.from('committee_members').update(row).eq('id', member.id).select('id').single())
      else must(await supabase.from('committee_members').insert({ ...row, created_by: session!.user.id }).select('id').single())
      onDone()
    } catch (e2) { setErr((e2 as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={member ? 'Edit member' : 'Add committee member'}>
      <form onSubmit={submit} className="grid sm:grid-cols-2 gap-3">
        <Field label="Full name" required className="sm:col-span-2"><Input required value={f.full_name} onChange={(e) => set('full_name', e.target.value)} /></Field>
        <Field label="Position"><Input value={f.position} onChange={(e) => set('position', e.target.value)} placeholder="e.g. Secretary" /></Field>
        <Field label="Joined"><Input type="date" value={f.joined_on} onChange={(e) => set('joined_on', e.target.value)} /></Field>
        <Field label="Email"><Input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Mobile (SMS)"><Input value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+264…" /></Field>
        <Field label="WhatsApp number"><Input value={f.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} placeholder="+264…" /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        <div className="sm:col-span-2"><Checkbox label="Active member" checked={f.is_active} onChange={(v) => set('is_active', v)} /></div>
        <div className="sm:col-span-2"><ErrorBox error={err} /></div>
        <div className="sm:col-span-2 flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Save</Button></div>
      </form>
    </Modal>
  )
}

function AccountDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ email: '', full_name: '', role: 'committee' as AppRole, account_type: 'individual', password: '', mode: 'password' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))
  return (
    <Modal open onClose={onClose} title="Create account">
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setErr(null)
        if (f.mode === 'password' && f.password.length < 10) return setErr('Use a password of at least 10 characters.')
        setBusy(true)
        try {
          await adminCall({ action: f.mode === 'invite' ? 'invite' : 'create', email: f.email.trim(), full_name: f.full_name, role: f.role, account_type: f.account_type, password: f.mode === 'password' ? f.password : undefined, redirect_to: `${window.location.origin}/reset-password` })
          toast(f.mode === 'invite' ? 'Invitation email sent' : 'Account created'); onDone()
        } catch (e2) { setErr((e2 as Error).message) } finally { setBusy(false) }
      }}>
        <Field label="Email" required><Input type="email" required value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Display name"><Input value={f.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder={f.account_type === 'shared' ? 'Outreach Committee' : ''} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Role"><Select value={f.role} onChange={(e) => set('role', e.target.value)} options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} /></Field>
          <Field label="Account type"><Select value={f.account_type} onChange={(e) => set('account_type', e.target.value)} options={[{ value: 'individual', label: 'Individual' }, { value: 'shared', label: 'Shared committee login' }]} /></Field>
        </div>
        <Field label="How to set the password"><Select value={f.mode} onChange={(e) => set('mode', e.target.value)} options={[{ value: 'password', label: 'Set it now' }, { value: 'invite', label: 'Email an invitation link' }]} /></Field>
        {f.mode === 'password' && <Field label="Initial password" hint="At least 10 characters. Share it securely, not by group chat."><Input type="password" autoComplete="new-password" value={f.password} onChange={(e) => set('password', e.target.value)} /></Field>}
        <ErrorBox error={err} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Create</Button></div>
      </form>
    </Modal>
  )
}

function PasswordDialog({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const toast = useToast()
  const [pw, setPw] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Modal open onClose={onClose} title={`Set password — ${profile.email}`}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setErr(null)
        if (pw.length < 10) return setErr('Use at least 10 characters.')
        setBusy(true)
        try { await adminCall({ action: 'set_password', user_id: profile.id, password: pw }); toast('Password updated'); onClose() }
        catch (e2) { setErr((e2 as Error).message) } finally { setBusy(false) }
      }}>
        {profile.account_type === 'shared' && <Notice>Devices already signed in to the shared login stay signed in until their idle timeout. New sign-ins need the new password — tell members in person.</Notice>}
        <Field label="New password"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Update password</Button></div>
      </form>
    </Modal>
  )
}
