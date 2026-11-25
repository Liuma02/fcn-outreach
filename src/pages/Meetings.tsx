import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Plus } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { Button, Card, CardHeader, Checkbox, cx, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Tabs, Textarea, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { fmtDate, fmtTime, isoToWindhoek, todayISO, toISODate, windhoekToISO } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import type { Meeting } from '../types/db'

const DAY = 86_400_000
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** ISO date string helpers (calendar math done on UTC dates, labels in Windhoek). */
function addDays(iso: string, n: number) { return new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10) }
function mondayOf(iso: string) { const d = new Date(iso + 'T00:00:00Z'); return addDays(iso, -((d.getUTCDay() + 6) % 7)) }

export default function Meetings() {
  const { can } = useAuth()
  const [sp, setSp] = useSearchParams()
  const [view, setView] = useState<'month' | 'week'>('month')
  const [anchor, setAnchor] = useState(todayISO())
  const [editing, setEditing] = useState<Meeting | 'new' | null>(null)

  useEffect(() => { if (sp.get('new') && can('meeting.manage')) { setEditing('new'); sp.delete('new'); setSp(sp, { replace: true }) } }, [sp, setSp, can])

  const range = useMemo(() => {
    if (view === 'week') { const s = mondayOf(anchor); return { start: s, end: addDays(s, 6) } }
    const first = anchor.slice(0, 8) + '01'
    const s = mondayOf(first)
    return { start: s, end: addDays(s, 41) }
  }, [view, anchor])

  const meetings = useAsync(async () => must(await supabase.from('meetings').select('*').is('deleted_at', null)
    .gte('starts_at', windhoekToISO(range.start, '00:00')).lte('starts_at', windhoekToISO(range.end, '23:59')).order('starts_at')) as Meeting[], [range.start, range.end])
  const upcoming = useAsync(async () => must(await supabase.from('meetings').select('*').is('deleted_at', null).in('status', ['scheduled', 'rescheduled'])
    .gte('starts_at', new Date().toISOString()).order('starts_at').limit(8)) as Meeting[], [])

  const byDay = useMemo(() => {
    const m: Record<string, Meeting[]> = {}
    for (const x of meetings.data ?? []) (m[toISODate(new Date(x.starts_at))] ??= []).push(x)
    return m
  }, [meetings.data])

  const days = Array.from({ length: view === 'week' ? 7 : 42 }, (_, i) => addDays(range.start, i))
  const monthLabel = fmtDate(anchor, { month: 'long', year: 'numeric' })
  const move = (dir: number) => setAnchor(view === 'week' ? addDays(anchor, dir * 7) : (() => {
    const [y, m] = anchor.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + dir, 1)); return d.toISOString().slice(0, 10)
  })())

  return (
    <Page>
      <PageHeader title="Meetings" subtitle="Committee calendar, agendas, attendance and minutes"
        actions={can('meeting.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Schedule meeting</Button>} />
      <div className="grid lg:grid-cols-4 gap-5">
        <Card className="lg:col-span-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" onClick={() => move(-1)} aria-label="Previous"><ChevronLeft className="size-4" /></Button>
              <Button size="sm" variant="ghost" onClick={() => setAnchor(todayISO())}>Today</Button>
              <Button size="sm" variant="ghost" onClick={() => move(1)} aria-label="Next"><ChevronRight className="size-4" /></Button>
              <h2 className="font-semibold ml-2">{view === 'week' ? `${fmtDate(range.start)} – ${fmtDate(range.end)}` : monthLabel}</h2>
            </div>
            <Tabs value={view} onChange={setView} tabs={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }]} />
          </div>
          {meetings.loading ? <Spinner /> : (
            <div className="grid grid-cols-7 gap-px rounded-xl overflow-hidden bg-navy-900/10 dark:bg-white/10">
              {WEEKDAYS.map((w) => <div key={w} className="bg-white/70 dark:bg-navy-900/70 text-[11px] font-medium text-navy-500 px-2 py-1.5">{w}</div>)}
              {days.map((d) => {
                const inMonth = view === 'week' || d.slice(0, 7) === anchor.slice(0, 7)
                const isToday = d === todayISO()
                return (
                  <div key={d} className={cx('bg-white/60 dark:bg-navy-900/50 p-1.5', view === 'week' ? 'min-h-48' : 'min-h-20 sm:min-h-24', !inMonth && 'opacity-50')}>
                    <p className={cx('text-xs mb-1 w-6 h-6 grid place-items-center rounded-full', isToday && 'bg-accent text-accent-fg font-semibold')}>{Number(d.slice(8))}</p>
                    <div className="space-y-1">
                      {(byDay[d] ?? []).map((m) => (
                        <Link key={m.id} to={`/meetings/${m.id}`} title={m.title}
                          className={cx('block rounded-md px-1.5 py-0.5 text-[11px] truncate', m.status === 'cancelled' ? 'bg-red-500/10 text-red-700 line-through dark:text-red-300' : 'bg-accent/15 hover:bg-accent/25')}>
                          {fmtTime(m.starts_at)} {m.title}
                        </Link>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
        <Card>
          <CardHeader title="Upcoming" icon={<CalendarDays className="size-4" />} />
          <div className="px-3 pb-4">
            {upcoming.data?.length ? upcoming.data.map((m) => (
              <Link key={m.id} to={`/meetings/${m.id}`} className="block rounded-xl px-2 py-2 hover:bg-navy-900/5 dark:hover:bg-white/5">
                <p className="text-sm font-medium">{m.title}</p>
                <p className="text-xs text-navy-500 dark:text-navy-300">{fmtDate(m.starts_at, { weekday: 'short', day: 'numeric', month: 'short' })} · {fmtTime(m.starts_at)}</p>
                {m.location && <p className="text-xs text-navy-500 flex items-center gap-1"><MapPin className="size-3" />{m.location}</p>}
                {m.status === 'rescheduled' && <StatusBadge status="rescheduled" className="mt-1" />}
              </Link>
            )) : <EmptyState title="Nothing scheduled" />}
          </div>
        </Card>
      </div>
      {editing && <MeetingForm meeting={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void meetings.reload(); void upcoming.reload() }} />}
    </Page>
  )
}

export function MeetingForm({ meeting, onClose, onSaved }: { meeting: Meeting | null; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const start = meeting ? isoToWindhoek(meeting.starts_at) : { date: todayISO(), time: '18:00' }
  const end = meeting?.ends_at ? isoToWindhoek(meeting.ends_at) : { date: start.date, time: '19:30' }
  const [f, setF] = useState({ title: meeting?.title ?? '', meeting_type: meeting?.meeting_type ?? 'committee', description: meeting?.description ?? '', location: meeting?.location ?? '',
    online_link: meeting?.online_link ?? '', date: start.date, time: start.time, end_time: end.time, reminders_enabled: meeting?.reminders_enabled ?? true })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: any) => setF((p) => ({ ...p, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      const row = {
        title: f.title.trim(), meeting_type: f.meeting_type, description: f.description || null, location: f.location || null, online_link: f.online_link || null,
        starts_at: windhoekToISO(f.date, f.time), ends_at: f.end_time ? windhoekToISO(f.date, f.end_time) : null, reminders_enabled: f.reminders_enabled,
      }
      const saved = meeting
        ? must(await supabase.from('meetings').update(row).eq('id', meeting.id).select('id').single()) as { id: string }
        : must(await supabase.from('meetings').insert(row).select('id').single()) as { id: string }
      toast(meeting ? 'Meeting updated' : 'Meeting scheduled')
      onSaved(saved.id)
      if (!meeting) nav(`/meetings/${saved.id}`)
    } catch (e2) { setErr((e2 as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal open wide onClose={onClose} title={meeting ? 'Edit / reschedule meeting' : 'Schedule meeting'}>
      <form onSubmit={submit} className="grid sm:grid-cols-2 gap-4">
        <Field label="Title" required className="sm:col-span-2"><Input required value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="Type"><Select value={f.meeting_type} onChange={(e) => set('meeting_type', e.target.value)} options={['committee', 'special', 'planning', 'outreach', 'other'].map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) }))} /></Field>
        <Field label="Date" required><Input type="date" required value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
        <Field label="Start time (Windhoek)" required><Input type="time" required value={f.time} onChange={(e) => set('time', e.target.value)} /></Field>
        <Field label="End time"><Input type="time" value={f.end_time} onChange={(e) => set('end_time', e.target.value)} /></Field>
        <Field label="Location"><Input value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="e.g. Church hall" /></Field>
        <Field label="Online link"><Input type="url" value={f.online_link} onChange={(e) => set('online_link', e.target.value)} placeholder="https://…" /></Field>
        <Field label="Description" className="sm:col-span-2"><Textarea value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
        <div className="sm:col-span-2"><Checkbox label="Send reminders according to the configured schedule" checked={f.reminders_enabled} onChange={(v) => set('reminders_enabled', v)} /></div>
        {meeting && f.date + f.time !== start.date + start.time && <p className="sm:col-span-2 text-xs text-amber-700 dark:text-amber-300">Changing the date or time marks this meeting as rescheduled and keeps the original time on record.</p>}
        <div className="sm:col-span-2"><ErrorBox error={err} /></div>
        <div className="sm:col-span-2 flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Save</Button></div>
      </form>
    </Modal>
  )
}
