import { ArrowLeft, CalendarClock, CheckCircle2, ExternalLink, MapPin, Pencil, Plus, Trash2, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { FileList } from '../components/Media'
import { Button, Card, CardHeader, Checkbox, ErrorBox, FilePicker, Input, ReasonDialog, Select, Spinner, StatusBadge, Textarea, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { fmtDate, fmtDateTime, fmtTime, titleCase } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { committeeMembers } from '../services/lookups'
import { buildPath, DOC_TYPES, uploadFile, validateFile } from '../storage/files'
import type { FileRow, Meeting } from '../types/db'
import { MeetingForm } from './Meetings'

interface Agenda { id: string; position: number; item: string; presenter: string | null; duration_min: number | null }
interface Attendance { id: string; committee_member_id: string | null; guest_name: string | null; status: string; note: string | null }
interface Minutes { id: string; content: string; resolutions: string | null; action_items: string | null; is_approved: boolean; approved_at: string | null }

export default function MeetingDetail() {
  const { id } = useParams()
  const { can } = useAuth()
  const toast = useToast()
  const manage = can('meeting.manage')
  const [edit, setEdit] = useState(false)
  const [cancel, setCancel] = useState(false)

  const d = useAsync(async () => {
    const [m, ag, at, mi, files, deliveries] = await Promise.all([
      supabase.from('meetings').select('*').eq('id', id!).single(),
      supabase.from('meeting_agendas').select('*').eq('meeting_id', id!).order('position'),
      supabase.from('meeting_attendance').select('*').eq('meeting_id', id!),
      supabase.from('meeting_minutes').select('*').eq('meeting_id', id!).maybeSingle(),
      supabase.from('meeting_attachments').select('*').eq('meeting_id', id!).is('deleted_at', null).order('created_at'),
      manage ? supabase.from('notification_delivery_logs').select('channel, status, reminder_offset_days, recipient, created_at, error').eq('meeting_id', id!).order('created_at', { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
    ])
    if (m.error) throw new Error(m.error.message)
    return { m: m.data as Meeting, agenda: (ag.data ?? []) as Agenda[], attendance: (at.data ?? []) as Attendance[], minutes: mi.data as Minutes | null, files: (files.data ?? []) as FileRow[], deliveries: (deliveries.data ?? []) as any[] }
  }, [id])
  const members = useAsync(committeeMembers, [])

  async function run(p: PromiseLike<{ error: unknown }>, msg: string) {
    const r = await p
    if (r.error) { toast((r.error as Error).message, 'err'); return }
    toast(msg)
    await d.reload()
  }

  if (d.loading) return <Page><Spinner /></Page>
  if (d.error || !d.data) return <Page><ErrorBox error={d.error ?? 'Not found'} /></Page>
  const { m, agenda, attendance, minutes, files, deliveries } = d.data
  const open = m.status === 'scheduled' || m.status === 'rescheduled'

  return (
    <Page className="max-w-5xl">
      <Link to="/meetings" className="inline-flex items-center gap-1 text-sm text-navy-500 hover:underline mb-4"><ArrowLeft className="size-4" />Calendar</Link>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{m.title}</h1>
          <p className="text-sm text-navy-500 dark:text-navy-300 mt-1 flex flex-wrap gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1"><CalendarClock className="size-4" />{fmtDate(m.starts_at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, {fmtTime(m.starts_at)}{m.ends_at && `–${fmtTime(m.ends_at)}`}</span>
            {m.location && <span className="inline-flex items-center gap-1"><MapPin className="size-4" />{m.location}</span>}
            {m.online_link && <a href={m.online_link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline"><ExternalLink className="size-4" />Online link</a>}
          </p>
          <div className="flex items-center gap-2 mt-2"><StatusBadge status={m.status} /><span className="text-xs text-navy-500">{titleCase(m.meeting_type)}</span>
            {m.original_starts_at && <span className="text-xs text-navy-500">Originally {fmtDateTime(m.original_starts_at)}</span>}</div>
          {m.cancel_reason && <p className="text-sm text-red-700 dark:text-red-300 mt-2">Cancelled: {m.cancel_reason}</p>}
        </div>
        {manage && (
          <div className="flex flex-wrap gap-2">
            {open && <Button icon={<Pencil className="size-4" />} onClick={() => setEdit(true)}>Edit / reschedule</Button>}
            {open && <Button variant="success" icon={<CheckCircle2 className="size-4" />} onClick={() => run(supabase.from('meetings').update({ status: 'held' }).eq('id', m.id), 'Marked as held')}>Mark held</Button>}
            {open && <Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setCancel(true)}>Cancel</Button>}
          </div>
        )}
      </div>
      {m.description && <Card className="p-5 mb-5"><p className="text-sm whitespace-pre-wrap">{m.description}</p></Card>}

      <div className="grid lg:grid-cols-2 gap-5">
        <AgendaCard meetingId={m.id} items={agenda} manage={manage} onChange={d.reload} />
        <AttendanceCard meetingId={m.id} rows={attendance} members={members.data ?? []} manage={manage} onChange={d.reload} />
        <MinutesCard meetingId={m.id} minutes={minutes} manage={manage} onChange={d.reload} />
        <Card>
          <CardHeader title="Attachments" />
          <div className="px-5 pb-5 space-y-3">
            <FileList files={files} bucket="meeting-files" />
            {manage && <FilePicker accept={DOC_TYPES.join(',')} multiple label="Attach files" hint="PDF, Word, images · up to 25 MB" onFiles={async (list) => {
              try {
                for (const file of list) {
                  const e = validateFile(file, DOC_TYPES, 25); if (e) throw new Error(e)
                  const path = await uploadFile('meeting-files', buildPath(m.id, file), file)
                  must(await supabase.from('meeting_attachments').insert({ meeting_id: m.id, storage_path: path, file_name: file.name, mime_type: file.type, size_bytes: file.size }))
                }
                toast('Uploaded'); await d.reload()
              } catch (err) { toast((err as Error).message, 'err') }
            }} />}
          </div>
        </Card>
        {manage && (
          <Card className="lg:col-span-2">
            <CardHeader title="Reminder delivery log" subtitle="Email / SMS / WhatsApp reminders sent for this meeting" />
            <div className="px-5 pb-5 overflow-x-auto">
              {deliveries.length ? (
                <table className="w-full text-sm"><thead><tr className="text-left text-xs text-navy-500"><th className="py-1">When</th><th>Channel</th><th>Days before</th><th>Recipient</th><th>Status</th></tr></thead>
                  <tbody>{deliveries.map((x, i) => <tr key={i} className="border-t border-navy-900/5 dark:border-white/5"><td className="py-1.5">{fmtDateTime(x.created_at)}</td><td>{x.channel}</td><td>{x.reminder_offset_days}</td><td>{x.recipient}</td><td title={x.error ?? ''}>{titleCase(x.status)}</td></tr>)}</tbody></table>
              ) : <p className="text-sm text-navy-500">No reminders have been sent yet. Reminders run only for channels configured under Settings → Notifications.</p>}
            </div>
          </Card>
        )}
      </div>

      {edit && <MeetingForm meeting={m} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); void d.reload() }} />}
      <ReasonDialog open={cancel} title="Cancel meeting" label="Reason for cancellation" confirmLabel="Cancel meeting" danger onCancel={() => setCancel(false)}
        onConfirm={async (reason) => { await run(supabase.from('meetings').update({ status: 'cancelled', cancel_reason: reason }).eq('id', m.id), 'Meeting cancelled'); setCancel(false) }} />
    </Page>
  )
}

function AgendaCard({ meetingId, items, manage, onChange }: { meetingId: string; items: Agenda[]; manage: boolean; onChange: () => Promise<void> }) {
  const toast = useToast()
  const [item, setItem] = useState('')
  const [presenter, setPresenter] = useState('')
  return (
    <Card>
      <CardHeader title="Agenda" />
      <div className="px-5 pb-5">
        {items.length ? <ol className="space-y-2 list-decimal pl-5">{items.map((a) => (
          <li key={a.id} className="text-sm"><div className="flex justify-between gap-2"><span>{a.item}{a.presenter && <span className="text-navy-500"> — {a.presenter}</span>}</span>
            {manage && <button aria-label="Remove agenda item" className="text-red-600" onClick={async () => { const r = await supabase.from('meeting_agendas').delete().eq('id', a.id); if (r.error) toast(r.error.message, 'err'); await onChange() }}><Trash2 className="size-3.5" /></button>}</div></li>
        ))}</ol> : <p className="text-sm text-navy-500">No agenda items yet.</p>}
        {manage && (
          <form className="flex gap-2 mt-3" onSubmit={async (e) => {
            e.preventDefault(); if (!item.trim()) return
            const r = await supabase.from('meeting_agendas').insert({ meeting_id: meetingId, item: item.trim(), presenter: presenter || null, position: items.length + 1 })
            if (r.error) toast(r.error.message, 'err'); else { setItem(''); setPresenter(''); await onChange() }
          }}>
            <Input placeholder="Agenda item" value={item} onChange={(e) => setItem(e.target.value)} aria-label="Agenda item" />
            <Input placeholder="Presenter" value={presenter} onChange={(e) => setPresenter(e.target.value)} className="w-36" aria-label="Presenter" />
            <Button type="submit" icon={<Plus className="size-4" />}>Add</Button>
          </form>
        )}
      </div>
    </Card>
  )
}

function AttendanceCard({ meetingId, rows, members, manage, onChange }: { meetingId: string; rows: Attendance[]; members: { id: string; full_name: string; position: string | null }[]; manage: boolean; onChange: () => Promise<void> }) {
  const toast = useToast()
  const [guest, setGuest] = useState('')
  const byMember = Object.fromEntries(rows.filter((r) => r.committee_member_id).map((r) => [r.committee_member_id!, r]))
  async function mark(memberId: string, status: string) {
    const existing = byMember[memberId]
    const r = existing
      ? await supabase.from('meeting_attendance').update({ status }).eq('id', existing.id)
      : await supabase.from('meeting_attendance').insert({ meeting_id: meetingId, committee_member_id: memberId, status })
    if (r.error) toast(r.error.message, 'err')
    await onChange()
  }
  const present = rows.filter((r) => r.status === 'present' || r.status === 'late').length
  return (
    <Card>
      <CardHeader title="Attendance" subtitle={`${present} present · ${rows.filter((r) => r.status === 'apologies').length} apologies`} />
      <div className="px-5 pb-5 space-y-1.5">
        {!members.length && <p className="text-sm text-navy-500">Add committee members under Settings → Members to track attendance.</p>}
        {members.map((mem) => (
          <div key={mem.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate">{mem.full_name}{mem.position && <span className="text-xs text-navy-500"> · {mem.position}</span>}</span>
            {manage ? (
              <Select value={byMember[mem.id]?.status ?? ''} onChange={(e) => e.target.value && void mark(mem.id, e.target.value)} placeholder="—" className="w-32 py-1"
                aria-label={`Attendance for ${mem.full_name}`} options={['present', 'late', 'apologies', 'absent'].map((s) => ({ value: s, label: titleCase(s) }))} />
            ) : <span className="text-xs">{byMember[mem.id] ? titleCase(byMember[mem.id].status) : '—'}</span>}
          </div>
        ))}
        {rows.filter((r) => r.guest_name).map((g) => <p key={g.id} className="text-sm">{g.guest_name} <span className="text-xs text-navy-500">(guest, {g.status})</span></p>)}
        {manage && (
          <form className="flex gap-2 pt-2" onSubmit={async (e) => {
            e.preventDefault(); if (!guest.trim()) return
            const r = await supabase.from('meeting_attendance').insert({ meeting_id: meetingId, guest_name: guest.trim(), status: 'present' })
            if (r.error) toast(r.error.message, 'err'); else { setGuest(''); await onChange() }
          }}><Input placeholder="Add guest attendee" value={guest} onChange={(e) => setGuest(e.target.value)} aria-label="Guest name" /><Button type="submit">Add</Button></form>
        )}
      </div>
    </Card>
  )
}

function MinutesCard({ meetingId, minutes, manage, onChange }: { meetingId: string; minutes: Minutes | null; manage: boolean; onChange: () => Promise<void> }) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [content, setContent] = useState(minutes?.content ?? '')
  const [resolutions, setResolutions] = useState(minutes?.resolutions ?? '')
  const [actions, setActions] = useState(minutes?.action_items ?? '')
  const [approved, setApproved] = useState(minutes?.is_approved ?? false)
  const [busy, setBusy] = useState(false)
  return (
    <Card>
      <CardHeader title="Minutes & resolutions" subtitle={minutes ? (minutes.is_approved ? `Approved ${fmtDate(minutes.approved_at)}` : 'Draft — visible to leadership only') : undefined}
        action={manage && !editing && <Button size="sm" onClick={() => setEditing(true)}>{minutes ? 'Edit' : 'Record minutes'}</Button>} />
      <div className="px-5 pb-5 space-y-3">
        {editing ? (
          <>
            <Textarea rows={8} placeholder="Minutes" value={content} onChange={(e) => setContent(e.target.value)} aria-label="Minutes" />
            <Textarea rows={3} placeholder="Resolutions" value={resolutions} onChange={(e) => setResolutions(e.target.value)} aria-label="Resolutions" />
            <Textarea rows={3} placeholder="Action items" value={actions} onChange={(e) => setActions(e.target.value)} aria-label="Action items" />
            <Checkbox label="Minutes approved (publish to all committee members)" checked={approved} onChange={setApproved} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} disabled={!content.trim()} onClick={async () => {
                setBusy(true)
                const row = { meeting_id: meetingId, content, resolutions: resolutions || null, action_items: actions || null, is_approved: approved, approved_at: approved ? (minutes?.approved_at ?? new Date().toISOString()) : null }
                const r = minutes ? await supabase.from('meeting_minutes').update(row).eq('id', minutes.id) : await supabase.from('meeting_minutes').insert(row)
                setBusy(false)
                if (r.error) return toast(r.error.message, 'err')
                toast('Minutes saved'); setEditing(false); await onChange()
              }}>Save</Button>
            </div>
          </>
        ) : minutes ? (
          <>
            <p className="text-sm whitespace-pre-wrap">{minutes.content}</p>
            {minutes.resolutions && <div><p className="text-xs font-medium text-navy-500">Resolutions</p><p className="text-sm whitespace-pre-wrap">{minutes.resolutions}</p></div>}
            {minutes.action_items && <div><p className="text-xs font-medium text-navy-500">Action items</p><p className="text-sm whitespace-pre-wrap">{minutes.action_items}</p></div>}
          </>
        ) : <p className="text-sm text-navy-500">No minutes recorded{manage ? '' : ' or not yet approved'}.</p>}
      </div>
    </Card>
  )
}
