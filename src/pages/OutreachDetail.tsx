import { ArrowLeft, CheckCircle2, MapPin, Pencil, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { FileList, PhotoGallery } from '../components/Media'
import { Button, Card, CardHeader, ErrorBox, ReasonDialog, Spinner, StatusBadge, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { fmtDate, fmtDateTime, money, titleCase } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { profileNames } from '../services/lookups'
import type { DocumentRow, OutreachActivity } from '../types/db'

export default function OutreachDetail() {
  const { id } = useParams()
  const { can, session } = useAuth()
  const toast = useToast()
  const [reject, setReject] = useState(false)
  const d = useAsync(async () => {
    const a = must(await supabase.from('outreach_activities').select('*, outreach_activity_photos(*), outreach_participants(*, committee_members(full_name))').eq('id', id!).single()) as OutreachActivity & { outreach_participants: any[]; reviewed_by: string | null; reviewed_at: string | null }
    const [donations, docs] = await Promise.all([
      supabase.from('donations').select('id, reference, title, kind, amount, estimated_value, status').eq('outreach_activity_id', a.id).is('deleted_at', null),
      supabase.from('documents').select('*').eq('activity_id', a.id).is('deleted_at', null),
    ])
    const names = await profileNames([a.submitted_by, a.reviewed_by])
    return { a, donations: donations.data ?? [], docs: (docs.data ?? []) as DocumentRow[], names }
  }, [id])

  async function setStatus(status: string, note?: string) {
    try { must(await supabase.from('outreach_activities').update({ status, review_note: note ?? null }).eq('id', id!).select('id').single()); toast(titleCase(status)); await d.reload() }
    catch (e) { toast((e as Error).message, 'err') }
  }

  if (d.loading) return <Page><Spinner /></Page>
  if (d.error || !d.data) return <Page><ErrorBox error={d.error ?? 'Not found'} /></Page>
  const { a, donations, docs, names } = d.data
  const photos = (a.outreach_activity_photos ?? []).filter((p) => !p.deleted_at).map((p) => ({ ...p, bucket: 'outreach-media' as const }))
  const open = a.status === 'pending' || a.status === 'under_review'
  const canEdit = can('outreach.review') || (a.status === 'pending' && a.submitted_by === session?.user.id)

  return (
    <Page className="max-w-5xl">
      <Link to="/outreach" className="inline-flex items-center gap-1 text-sm text-navy-500 hover:underline mb-4"><ArrowLeft className="size-4" />Timeline</Link>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-5">
        <div>
          <p className="font-mono text-xs text-navy-500">{a.reference}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{a.name}</h1>
          <p className="text-sm text-navy-500 dark:text-navy-300 mt-1 flex gap-3 flex-wrap"><span>{fmtDate(a.activity_date)}{a.end_date ? ` – ${fmtDate(a.end_date)}` : ''}</span>{a.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{a.location}</span>}</p>
          <div className="mt-2 flex items-center gap-2"><StatusBadge status={a.status} />{a.review_note && <span className="text-xs text-navy-500">{a.review_note}</span>}</div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {canEdit && <Link to={`/outreach/${a.id}/edit`}><Button icon={<Pencil className="size-4" />}>Edit</Button></Link>}
          {can('outreach.review') && open && <>
            <Button variant="success" icon={<CheckCircle2 className="size-4" />} onClick={() => setStatus('approved', 'Approved')}>Approve</Button>
            <Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setReject(true)}>Reject</Button>
          </>}
        </div>
      </div>
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <Card><CardHeader title="Photographs" subtitle={`${photos.length} attached`} /><div className="px-5 pb-5"><PhotoGallery photos={photos} /></div></Card>
          <Card>
            <CardHeader title="Activity record" />
            <dl className="px-5 pb-5 space-y-3 text-sm">
              {[['Description', a.description], ['Outcomes', a.outcomes], ['Resources used', a.resources_used], ['Organising members', a.organising_members], ['Beneficiaries', a.beneficiaries_count], ['Notes', a.notes]]
                .map(([k, v]) => <div key={k as string}><dt className="text-xs text-navy-500">{k}</dt><dd className="whitespace-pre-wrap">{v ?? '—'}</dd></div>)}
            </dl>
          </Card>
          <Card><CardHeader title="Documents" /><div className="px-5 pb-4"><FileList files={docs} bucket="documents" /></div></Card>
        </div>
        <div className="space-y-5">
          <Card>
            <CardHeader title="Participants" subtitle={`${a.outreach_participants.length} recorded`} />
            <ul className="px-5 pb-5 space-y-1 text-sm">
              {a.outreach_participants.map((p) => <li key={p.id} className="flex justify-between"><span>{p.committee_members?.full_name ?? p.participant_name}</span><span className="text-xs text-navy-500">{titleCase(p.role)}</span></li>)}
              {!a.outreach_participants.length && <li className="text-navy-500">None recorded</li>}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Associated donations" />
            <div className="px-3 pb-4">
              {donations.length ? donations.map((x: any) => (
                <Link key={x.id} to={`/donations/${x.id}`} className="flex justify-between gap-2 text-sm rounded-xl px-2 py-2 hover:bg-navy-900/5">
                  <span className="truncate">{x.title}</span><span className="tabular-nums shrink-0">{x.kind === 'financial' ? money(x.amount) : x.estimated_value ? `~${money(x.estimated_value)}` : ''}</span>
                </Link>
              )) : <p className="text-sm text-navy-500 px-2">Link donations from the donation form.</p>}
            </div>
          </Card>
          <Card>
            <CardHeader title="Submission" />
            <dl className="px-5 pb-5 text-sm space-y-1">
              <div><dt className="text-xs text-navy-500">Submitted</dt><dd>{fmtDateTime(a.created_at)} · {a.submitted_by ? names[a.submitted_by] : '—'}</dd></div>
              {a.submitter_name && <div><dt className="text-xs text-navy-500">Name given</dt><dd>{a.submitter_name}</dd></div>}
              {a.reviewed_by && <div><dt className="text-xs text-navy-500">Reviewed</dt><dd>{names[a.reviewed_by]} · {fmtDateTime(a.reviewed_at)}</dd></div>}
            </dl>
          </Card>
        </div>
      </div>
      <ReasonDialog open={reject} title="Reject activity record" confirmLabel="Reject" danger onCancel={() => setReject(false)} onConfirm={async (r) => { await setStatus('rejected', r); setReject(false) }} />
    </Page>
  )
}
