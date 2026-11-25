import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { PendingFiles } from '../components/Media'
import { Button, Card, ErrorBox, Field, FilePicker, Input, Notice, PageHeader, Select, Spinner, Textarea, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { useSettings } from '../hooks/useSettings'
import { todayISO } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { committeeMembers } from '../services/lookups'
import { buildPath, IMAGE_TYPES, optimiseImage, uploadFile, validateFile } from '../storage/files'
import type { OutreachActivity } from '../types/db'

interface Participant { committee_member_id: string; participant_name: string; role: string }

export default function OutreachForm() {
  const { id } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const { session, isShared, can } = useAuth()
  const { limits } = useSettings()
  const members = useAsync(committeeMembers, [])
  const [f, setF] = useState({ name: '', description: '', activity_date: todayISO(), end_date: '', location: '', organising_members: '', resources_used: '', beneficiaries_count: '', outcomes: '', notes: '', submitter_name: '' })
  const [people, setPeople] = useState<Participant[]>([])
  const [photos, setPhotos] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(Boolean(id))
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))

  useEffect(() => {
    if (!id) return
    supabase.from('outreach_activities').select('*, outreach_participants(*)').eq('id', id).single().then(({ data, error }) => {
      setLoading(false)
      if (error || !data) return setError(error?.message ?? 'Not found')
      const a = data as OutreachActivity & { outreach_participants: any[] }
      setF({ name: a.name, description: a.description ?? '', activity_date: a.activity_date, end_date: a.end_date ?? '', location: a.location ?? '', organising_members: a.organising_members ?? '',
        resources_used: a.resources_used ?? '', beneficiaries_count: a.beneficiaries_count?.toString() ?? '', outcomes: a.outcomes ?? '', notes: a.notes ?? '', submitter_name: a.submitter_name ?? '' })
      setPeople(a.outreach_participants.map((p) => ({ committee_member_id: p.committee_member_id ?? '', participant_name: p.participant_name ?? '', role: p.role })))
    })
  }, [id])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const row = {
        name: f.name.trim(), description: f.description || null, activity_date: f.activity_date, end_date: f.end_date || null, location: f.location || null,
        organising_members: f.organising_members || null, resources_used: f.resources_used || null, beneficiaries_count: f.beneficiaries_count ? Number(f.beneficiaries_count) : null,
        outcomes: f.outcomes || null, notes: f.notes || null, submitter_name: f.submitter_name || null,
      }
      let activityId = id
      if (id) {
        must(await supabase.from('outreach_activities').update(row).eq('id', id).select('id').single())
        must(await supabase.from('outreach_participants').delete().eq('activity_id', id))
      } else {
        activityId = (must(await supabase.from('outreach_activities').insert({ ...row, submitted_by: session!.user.id, status: can('outreach.review') ? 'approved' : 'pending' }).select('id').single()) as { id: string }).id
      }
      const prows = people.filter((p) => p.committee_member_id || p.participant_name.trim()).map((p) => ({
        activity_id: activityId, committee_member_id: p.committee_member_id || null, participant_name: p.committee_member_id ? null : p.participant_name.trim(), role: p.role,
      }))
      if (prows.length) must(await supabase.from('outreach_participants').insert(prows))
      for (const [i, raw] of photos.entries()) {
        const file = await optimiseImage(raw)
        const path = await uploadFile('outreach-media', buildPath(activityId!, file), file)
        must(await supabase.from('outreach_activity_photos').insert({ activity_id: activityId, storage_path: path, uploaded_by: session!.user.id, is_cover: !id && i === 0 }))
      }
      toast(id ? 'Activity updated' : 'Activity recorded')
      nav(`/outreach/${activityId}`)
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  if (loading) return <Page><Spinner /></Page>
  return (
    <Page className="max-w-4xl">
      <PageHeader title={id ? 'Edit outreach activity' : 'Add outreach activity'} subtitle={can('outreach.review') ? undefined : 'Your record will be reviewed by the Chairperson before it is published.'} />
      <form onSubmit={submit} className="space-y-5">
        <Card className="p-5 grid sm:grid-cols-2 gap-4">
          <Field label="Activity name" required className="sm:col-span-2"><Input required value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="Date" required><Input type="date" required value={f.activity_date} onChange={(e) => set('activity_date', e.target.value)} /></Field>
          <Field label="End date" hint="For multi-day activities"><Input type="date" value={f.end_date} min={f.activity_date} onChange={(e) => set('end_date', e.target.value)} /></Field>
          <Field label="Location"><Input value={f.location} onChange={(e) => set('location', e.target.value)} /></Field>
          <Field label="Beneficiaries reached"><Input type="number" min="0" value={f.beneficiaries_count} onChange={(e) => set('beneficiaries_count', e.target.value)} /></Field>
          <Field label="Description" className="sm:col-span-2"><Textarea value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
          <Field label="Organising members"><Input value={f.organising_members} onChange={(e) => set('organising_members', e.target.value)} /></Field>
          <Field label="Resources used"><Input value={f.resources_used} onChange={(e) => set('resources_used', e.target.value)} /></Field>
          <Field label="Outcomes" className="sm:col-span-2"><Textarea value={f.outcomes} onChange={(e) => set('outcomes', e.target.value)} /></Field>
          <Field label="Additional notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        </Card>
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Participants</h2>
            <Button type="button" size="sm" icon={<Plus className="size-3.5" />} onClick={() => setPeople((p) => [...p, { committee_member_id: '', participant_name: '', role: 'participant' }])}>Add participant</Button></div>
          {people.map((p, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 items-end">
              <Field label="Committee member" className="col-span-4"><Select value={p.committee_member_id} onChange={(e) => setPeople((l) => l.map((x, j) => j === i ? { ...x, committee_member_id: e.target.value } : x))} placeholder="— not a member —" options={(members.data ?? []).map((m) => ({ value: m.id, label: m.full_name }))} /></Field>
              <Field label="Or name" className="col-span-4"><Input disabled={Boolean(p.committee_member_id)} value={p.participant_name} onChange={(e) => setPeople((l) => l.map((x, j) => j === i ? { ...x, participant_name: e.target.value } : x))} /></Field>
              <Field label="Role" className="col-span-3"><Select value={p.role} onChange={(e) => setPeople((l) => l.map((x, j) => j === i ? { ...x, role: e.target.value } : x))} options={['organiser', 'participant', 'volunteer', 'partner'].map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1) }))} /></Field>
              <button type="button" className="col-span-1 p-2 text-red-600" aria-label="Remove participant" onClick={() => setPeople((l) => l.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
            </div>
          ))}
        </Card>
        <Card className="p-5 space-y-3">
          <h2 className="font-semibold">Photographs</h2>
          <FilePicker accept={IMAGE_TYPES.join(',')} multiple label="Add photographs" hint={`JPG, PNG or WEBP · up to ${limits.photoMb} MB each`} onFiles={(l) => {
            const errs = l.map((x) => validateFile(x, IMAGE_TYPES, limits.photoMb)).filter(Boolean)
            if (errs.length) toast(errs.join('; '), 'err')
            setPhotos((p) => [...p, ...l.filter((x) => !validateFile(x, IMAGE_TYPES, limits.photoMb))].slice(0, limits.photosPerRecord))
          }} />
          <PendingFiles files={photos} onRemove={(i) => setPhotos((p) => p.filter((_, j) => j !== i))} />
        </Card>
        <Card className="p-5 space-y-3">
          {isShared && <Notice>Shared committee login: add your name if you wish. It is stored as supplied and not verified.</Notice>}
          <Field label="Submitted by (optional)"><Input value={f.submitter_name} onChange={(e) => set('submitter_name', e.target.value)} /></Field>
          <ErrorBox error={error} />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => nav(-1)}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Save activity</Button></div>
        </Card>
      </form>
    </Page>
  )
}
