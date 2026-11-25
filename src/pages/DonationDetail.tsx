import { ArrowLeft, CheckCircle2, Eye, Pencil, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { FileList, PhotoGallery } from '../components/Media'
import { Button, Card, CardHeader, ErrorBox, Field, Modal, ReasonDialog, Select, Spinner, StatusBadge, Input, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { fmtDate, fmtDateTime, money, titleCase } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { financialCategories, profileNames } from '../services/lookups'
import type { Bucket } from '../storage/files'
import { PAYMENT_METHODS, type Donation, type FileRow, type Photo } from '../types/db'

interface Full extends Donation {
  donation_items: { id: string; item_name: string; quantity: number; unit: string | null; estimated_value: number | null }[]
  donation_documents: FileRow[]
  donation_verifications: { id: string; from_status: string | null; to_status: string; note: string | null; acted_by: string | null; created_at: string }[]
  outreach_activities: { id: string; name: string } | null
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="grid grid-cols-3 gap-2 py-1.5 text-sm"><dt className="text-navy-500 dark:text-navy-300">{k}</dt><dd className="col-span-2">{v ?? '—'}</dd></div>
}

export default function DonationDetail() {
  const { id } = useParams()
  const { can, session } = useAuth()
  const toast = useToast()
  const [reject, setReject] = useState(false)
  const [verifyFin, setVerifyFin] = useState(false)

  const d = useAsync(async () => {
    const row = must(await supabase.from('donations')
      .select('*, donation_categories(name), donation_items(*), donation_photos(*), donation_documents(*), donation_verifications(*), outreach_activities(id, name)')
      .eq('id', id!).single()) as Full
    const names = await profileNames([row.submitted_by, row.reviewed_by, ...row.donation_verifications.map((v) => v.acted_by)])
    return { row, names }
  }, [id])

  async function setStatus(status: string, note?: string) {
    try {
      must(await supabase.from('donations').update({ status, review_note: note ?? null }).eq('id', id!).select('id').single())
      toast(`Marked ${titleCase(status)}`)
      await d.reload()
    } catch (e) { toast((e as Error).message, 'err') }
  }

  if (d.loading) return <Page><Spinner /></Page>
  if (d.error || !d.data) return <Page><ErrorBox error={d.error ?? 'Not found'} /></Page>
  const r = d.data.row
  const names = d.data.names
  const photos = r.donation_photos!.filter((p: Photo) => !p.deleted_at).map((p) => ({ ...p, bucket: (p.bucket ?? 'donation-media') as Bucket }))
  const canReview = r.kind === 'financial' ? can('donation.verify_financial') : can('donation.review')
  const open = r.status === 'pending' || r.status === 'under_review'
  const canEdit = (r.status === 'pending' && r.submitted_by === session?.user.id) || (can('donation.review') && r.status !== 'approved')

  return (
    <Page className="max-w-5xl">
      <Link to="/donations" className="inline-flex items-center gap-1 text-sm text-navy-500 hover:underline mb-4"><ArrowLeft className="size-4" />Donations</Link>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-5">
        <div>
          <p className="font-mono text-xs text-navy-500">{r.reference}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{r.title}</h1>
          <div className="flex items-center gap-2 mt-1"><StatusBadge status={r.status} /><span className="text-sm text-navy-500">{r.kind === 'financial' ? 'Financial donation' : 'Non-financial donation'} · {titleCase(r.source)}</span></div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && <Link to={`/donations/${r.id}/edit`}><Button icon={<Pencil className="size-4" />}>Edit</Button></Link>}
          {canReview && open && (
            <>
              {r.status === 'pending' && <Button icon={<Eye className="size-4" />} onClick={() => setStatus('under_review')}>Mark under review</Button>}
              {r.kind === 'financial'
                ? <Button variant="success" icon={<CheckCircle2 className="size-4" />} onClick={() => setVerifyFin(true)}>Verify & record in ledger</Button>
                : <Button variant="success" icon={<CheckCircle2 className="size-4" />} onClick={() => setStatus('approved', 'Approved')}>Approve</Button>}
              <Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setReject(true)}>Reject</Button>
            </>
          )}
        </div>
      </div>

      {r.kind === 'financial' && open && (
        <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          {canReview
            ? 'Not yet counted in the financial totals. Verify it to record it in the ledger.'
            : 'Not yet counted in the financial totals. It is added once the Treasurer verifies it and records it in the ledger.'}
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <Card><CardHeader title="Photographs" subtitle={`${photos.length} attached`} /><div className="px-5 pb-5"><PhotoGallery photos={photos} /></div></Card>
          <Card>
            <CardHeader title="Details" />
            <dl className="px-5 pb-5 divide-y divide-navy-900/5 dark:divide-white/5">
              <Row k="Category" v={r.donation_categories?.name} />
              <Row k="Date received" v={fmtDate(r.date_received)} />
              {r.kind === 'financial' ? <>
                <Row k="Amount" v={<span className="font-semibold tabular-nums">{money(r.amount)}</span>} />
                <Row k="Payment method" v={r.payment_method && titleCase(r.payment_method)} />
              </> : <>
                <Row k="Quantity" v={r.quantity ? `${r.quantity} ${r.unit ?? ''}` : null} />
                <Row k="Estimated value" v={r.estimated_value ? money(r.estimated_value) : null} />
              </>}
              <Row k="Intended purpose" v={r.intended_purpose} />
              <Row k="Outreach activity" v={r.outreach_activities ? <Link className="underline" to={`/outreach/${r.outreach_activities.id}`}>{r.outreach_activities.name}</Link> : null} />
              <Row k="Description" v={r.description && <span className="whitespace-pre-wrap">{r.description}</span>} />
              <Row k="Delivery" v={r.delivery_arrangement} />
              <Row k="Notes" v={r.notes} />
            </dl>
            {r.donation_items.length > 0 && (
              <div className="px-5 pb-5">
                <p className="text-xs font-medium text-navy-500 mb-2">Itemised list</p>
                <table className="w-full text-sm"><tbody>
                  {r.donation_items.map((i) => (
                    <tr key={i.id} className="border-t border-navy-900/5 dark:border-white/5"><td className="py-1.5">{i.item_name}</td><td className="text-right">{i.quantity} {i.unit}</td><td className="text-right tabular-nums">{i.estimated_value ? money(i.estimated_value) : '—'}</td></tr>
                  ))}
                </tbody></table>
              </div>
            )}
          </Card>
          <Card><CardHeader title="Supporting documents" /><div className="px-5 pb-4"><FileList files={r.donation_documents.filter((x) => !x.deleted_at)} bucket="donation-media" /></div></Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Donor" />
            <dl className="px-5 pb-5">
              {r.donor_is_anonymous && <p className="text-sm mb-2 text-amber-700 dark:text-amber-300">Donor requested anonymity</p>}
              <Row k="Name" v={r.donor_name} />
              <Row k="Organisation" v={r.donor_organisation} />
              <Row k="Email" v={r.donor_email} />
              <Row k="Phone" v={r.donor_phone} />
            </dl>
          </Card>
          <Card>
            <CardHeader title="Submission" />
            <dl className="px-5 pb-5">
              <Row k="Submitted" v={fmtDateTime(r.created_at)} />
              <Row k="Account" v={r.submitted_by ? names[r.submitted_by] : r.source === 'public_portal' ? 'Public portal' : null} />
              <Row k="Name given" v={r.submitter_name} />
            </dl>
          </Card>
          <Card>
            <CardHeader title="Verification history" />
            <ol className="px-5 pb-5 space-y-3">
              {[...r.donation_verifications].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((v) => (
                <li key={v.id} className="text-sm border-l-2 border-accent/40 pl-3">
                  <div className="flex items-center gap-2"><StatusBadge status={v.to_status} /><span className="text-xs text-navy-500">{fmtDateTime(v.created_at)}</span></div>
                  <p className="text-xs mt-1 text-navy-600 dark:text-navy-200">{v.acted_by ? names[v.acted_by] : 'Public submission'}{v.note ? ` — ${v.note}` : ''}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <ReasonDialog open={reject} title="Reject donation" label="Reason for rejection" confirmLabel="Reject" danger onCancel={() => setReject(false)}
        onConfirm={async (reason) => { await setStatus('rejected', reason); setReject(false) }} />
      {verifyFin && <VerifyFinancialDialog donation={r} onClose={() => setVerifyFin(false)} onDone={() => { setVerifyFin(false); void d.reload() }} />}
    </Page>
  )
}

function VerifyFinancialDialog({ donation, onClose, onDone }: { donation: Donation; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const cats = useAsync(() => financialCategories('income'), [])
  const [cat, setCat] = useState('')
  const [method, setMethod] = useState(PAYMENT_METHODS.includes(donation.payment_method as any) ? donation.payment_method! : 'bank_transfer')
  const [ref, setRef] = useState('')
  const [date, setDate] = useState(donation.date_received ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal open onClose={onClose} title="Verify financial donation" footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="success" loading={busy} onClick={async () => {
        setBusy(true); setErr(null)
        try {
          must(await supabase.rpc('fin_verify_donation', { p_donation_id: donation.id, p_category_id: cat || null, p_payment_method: method, p_bank_reference: ref || null, p_date: date || null, p_note: null }))
          toast('Verified — ledger contribution recorded'); onDone()
        } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
      }}>Verify {money(donation.amount)}</Button>
    </>}>
      <div className="space-y-3">
        <p className="text-sm">Confirm that <b>{money(donation.amount)}</b> has actually been received. This creates one verified contribution in the ledger and cannot be silently undone (only reversed with a reason).</p>
        <Field label="Income category"><Select value={cat} onChange={(e) => setCat(e.target.value)} placeholder="Uncategorised" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label="Payment method"><Select value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: titleCase(m) }))} /></Field>
        <Field label="Bank / transaction reference" hint="Prevents the same deposit being recorded twice"><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
        <Field label="Date received"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <ErrorBox error={err} />
      </div>
    </Modal>
  )
}
