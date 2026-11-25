import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { PendingFiles } from '../components/Media'
import { Button, Card, Checkbox, ErrorBox, Field, FilePicker, Input, Notice, PageHeader, Select, Spinner, Textarea, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { useSettings } from '../hooks/useSettings'
import { todayISO } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { donationCategories } from '../services/lookups'
import { buildPath, DOC_TYPES, IMAGE_TYPES, optimiseImage, uploadFile, validateFile } from '../storage/files'
import { PAYMENT_METHODS, type Donation } from '../types/db'

interface Item { item_name: string; quantity: string; unit: string; estimated_value: string }
const blankItem: Item = { item_name: '', quantity: '1', unit: '', estimated_value: '' }

export default function DonationForm() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const toast = useToast()
  const { session, isShared } = useAuth()
  const { limits } = useSettings()
  const cats = useAsync(donationCategories, [])
  const activities = useAsync(async () => must(await supabase.from('outreach_activities').select('id, name, activity_date').is('deleted_at', null).order('activity_date', { ascending: false }).limit(100)) as { id: string; name: string; activity_date: string }[], [])

  const [f, setF] = useState({
    kind: 'non_financial' as 'financial' | 'non_financial', title: '', description: '', donor_name: '', donor_organisation: '',
    donor_email: '', donor_phone: '', donor_is_anonymous: false, date_received: todayISO(), category_id: '', quantity: '', unit: '',
    estimated_value: '', amount: '', payment_method: 'cash', intended_purpose: '', notes: '', submitter_name: '', outreach_activity_id: '',
  })
  const [items, setItems] = useState<Item[]>([])
  const [photos, setPhotos] = useState<File[]>([])
  const [docs, setDocs] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(Boolean(id))
  const set = (k: keyof typeof f, v: any) => setF((p) => ({ ...p, [k]: v }))

  useEffect(() => {
    if (!id) return
    supabase.from('donations').select('*, donation_items(*)').eq('id', id).single().then(({ data, error }) => {
      setLoading(false)
      if (error || !data) return setError(error?.message ?? 'Not found')
      const d = data as Donation & { donation_items: any[] }
      setF({
        kind: d.kind, title: d.title, description: d.description ?? '', donor_name: d.donor_name ?? '', donor_organisation: d.donor_organisation ?? '',
        donor_email: d.donor_email ?? '', donor_phone: d.donor_phone ?? '', donor_is_anonymous: d.donor_is_anonymous, date_received: d.date_received ?? '',
        category_id: d.category_id ?? '', quantity: d.quantity?.toString() ?? '', unit: d.unit ?? '', estimated_value: d.estimated_value?.toString() ?? '',
        amount: d.amount?.toString() ?? '', payment_method: d.payment_method ?? 'cash', intended_purpose: d.intended_purpose ?? '', notes: d.notes ?? '',
        submitter_name: d.submitter_name ?? '', outreach_activity_id: d.outreach_activity_id ?? '',
      })
      setItems(d.donation_items.map((i) => ({ item_name: i.item_name, quantity: String(i.quantity), unit: i.unit ?? '', estimated_value: i.estimated_value?.toString() ?? '' })))
    })
  }, [id])

  function addFiles(list: File[], kind: 'photo' | 'doc') {
    const errs: string[] = []
    const ok = list.filter((file) => {
      const e = kind === 'photo' ? validateFile(file, IMAGE_TYPES, limits.photoMb) : validateFile(file, DOC_TYPES, limits.docMb)
      if (e) errs.push(e)
      return !e
    })
    if (errs.length) toast(errs.join('; '), 'err')
    if (kind === 'photo') setPhotos((p) => [...p, ...ok].slice(0, limits.photosPerRecord))
    else setDocs((p) => [...p, ...ok].slice(0, 10))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (f.kind === 'financial' && !(Number(f.amount) > 0)) return setError('Enter the amount received.')
    setBusy(true)
    try {
      const row = {
        kind: f.kind, title: f.title.trim(), description: f.description || null, donor_name: f.donor_name || null,
        donor_organisation: f.donor_organisation || null, donor_email: f.donor_email || null, donor_phone: f.donor_phone || null,
        donor_is_anonymous: f.donor_is_anonymous, date_received: f.date_received || null, category_id: f.category_id || null,
        quantity: f.quantity ? Number(f.quantity) : null, unit: f.unit || null, estimated_value: f.estimated_value ? Number(f.estimated_value) : null,
        amount: f.kind === 'financial' ? Number(f.amount) : null, payment_method: f.kind === 'financial' ? f.payment_method : null,
        intended_purpose: f.intended_purpose || null, notes: f.notes || null, submitter_name: f.submitter_name || null,
        outreach_activity_id: f.outreach_activity_id || null,
      }
      let donationId = id
      if (id) {
        must(await supabase.from('donations').update(row).eq('id', id).select('id').single())
        must(await supabase.from('donation_items').delete().eq('donation_id', id))
      } else {
        const created = must(await supabase.from('donations').insert({ ...row, submitted_by: session!.user.id, source: 'committee' }).select('id').single()) as { id: string }
        donationId = created.id
      }
      const itemRows = items.filter((i) => i.item_name.trim()).map((i) => ({
        donation_id: donationId, item_name: i.item_name.trim(), quantity: Number(i.quantity) || 1, unit: i.unit || null,
        estimated_value: i.estimated_value ? Number(i.estimated_value) : null,
      }))
      if (itemRows.length) must(await supabase.from('donation_items').insert(itemRows))

      for (const [i, raw] of photos.entries()) {
        const file = await optimiseImage(raw)
        const path = await uploadFile('donation-media', buildPath(donationId!, file), file)
        must(await supabase.from('donation_photos').insert({ donation_id: donationId, storage_path: path, bucket: 'donation-media', uploaded_by: session!.user.id, is_cover: !id && i === 0 }))
      }
      for (const file of docs) {
        const path = await uploadFile('donation-media', buildPath(`${donationId}/docs`, file), file)
        must(await supabase.from('donation_documents').insert({ donation_id: donationId, storage_path: path, file_name: file.name, mime_type: file.type, size_bytes: file.size, uploaded_by: session!.user.id }))
      }
      toast(id ? 'Donation updated' : 'Donation submitted for verification')
      nav(`/donations/${donationId}`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <Page><Spinner /></Page>
  return (
    <Page className="max-w-4xl">
      <PageHeader title={id ? 'Edit donation' : 'Add donation'} subtitle="New records enter the verification workflow as Pending." />
      <form onSubmit={submit} className="space-y-5">
        <Card className="p-5 space-y-4">
          <div className="flex gap-2">
            {(['non_financial', 'financial'] as const).map((k) => (
              <button type="button" key={k} disabled={Boolean(id)} onClick={() => set('kind', k)}
                className={`flex-1 rounded-xl px-4 py-3 text-sm font-medium border transition ${f.kind === k ? 'border-accent bg-accent/10' : 'border-navy-900/10 dark:border-white/10'}`}>
                {k === 'financial' ? 'Financial donation' : 'Non-financial donation'}
              </button>
            ))}
          </div>
          {f.kind === 'financial' && <Notice>A financial donation does not affect the balance until the Treasurer verifies it, which creates the ledger entry.</Notice>}
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Donation title" required className="sm:col-span-2"><Input required minLength={2} maxLength={200} value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
            <Field label="Category">
              <Select value={f.category_id} onChange={(e) => set('category_id', e.target.value)} placeholder="Select…"
                options={(cats.data ?? []).filter((c) => !c.kind || c.kind === f.kind).map((c) => ({ value: c.id, label: c.name }))} />
            </Field>
            <Field label="Date received"><Input type="date" value={f.date_received} max={todayISO()} onChange={(e) => set('date_received', e.target.value)} /></Field>
            {f.kind === 'financial' ? (
              <>
                <Field label="Amount (N$)" required><Input type="number" min="0.01" step="0.01" required value={f.amount} onChange={(e) => set('amount', e.target.value)} /></Field>
                <Field label="Payment method"><Select value={f.payment_method} onChange={(e) => set('payment_method', e.target.value)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: m.replace('_', ' ') }))} /></Field>
              </>
            ) : (
              <>
                <Field label="Quantity"><Input type="number" min="0" step="0.01" value={f.quantity} onChange={(e) => set('quantity', e.target.value)} /></Field>
                <Field label="Unit" hint="e.g. parcels, boxes, hours"><Input value={f.unit} onChange={(e) => set('unit', e.target.value)} /></Field>
                <Field label="Estimated value (N$)" hint="If known"><Input type="number" min="0" step="0.01" value={f.estimated_value} onChange={(e) => set('estimated_value', e.target.value)} /></Field>
              </>
            )}
            <Field label="Intended purpose"><Input value={f.intended_purpose} onChange={(e) => set('intended_purpose', e.target.value)} /></Field>
            <Field label="Linked outreach activity">
              <Select value={f.outreach_activity_id} onChange={(e) => set('outreach_activity_id', e.target.value)} placeholder="None"
                options={(activities.data ?? []).map((a) => ({ value: a.id, label: `${a.name} (${a.activity_date})` }))} />
            </Field>
            <Field label="Description" className="sm:col-span-2"><Textarea value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h2 className="font-semibold">Donor</h2>
          <Checkbox label="Donor wishes to remain anonymous" checked={f.donor_is_anonymous} onChange={(v) => set('donor_is_anonymous', v)} />
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Donor name"><Input value={f.donor_name} onChange={(e) => set('donor_name', e.target.value)} /></Field>
            <Field label="Organisation"><Input value={f.donor_organisation} onChange={(e) => set('donor_organisation', e.target.value)} /></Field>
            <Field label="Email" hint="Confidential — never shown publicly"><Input type="email" value={f.donor_email} onChange={(e) => set('donor_email', e.target.value)} /></Field>
            <Field label="Phone" hint="Confidential"><Input value={f.donor_phone} onChange={(e) => set('donor_phone', e.target.value)} /></Field>
          </div>
        </Card>

        {f.kind === 'non_financial' && (
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between"><h2 className="font-semibold">Itemised list <span className="text-xs font-normal text-navy-500">(optional)</span></h2>
              <Button type="button" size="sm" icon={<Plus className="size-3.5" />} onClick={() => setItems((i) => [...i, { ...blankItem }])}>Add item</Button></div>
            {items.map((it, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-end">
                <Field label="Item" className="col-span-5"><Input value={it.item_name} onChange={(e) => setItems((l) => l.map((x, j) => j === i ? { ...x, item_name: e.target.value } : x))} /></Field>
                <Field label="Qty" className="col-span-2"><Input type="number" min="0.01" step="0.01" value={it.quantity} onChange={(e) => setItems((l) => l.map((x, j) => j === i ? { ...x, quantity: e.target.value } : x))} /></Field>
                <Field label="Unit" className="col-span-2"><Input value={it.unit} onChange={(e) => setItems((l) => l.map((x, j) => j === i ? { ...x, unit: e.target.value } : x))} /></Field>
                <Field label="Value N$" className="col-span-2"><Input type="number" min="0" step="0.01" value={it.estimated_value} onChange={(e) => setItems((l) => l.map((x, j) => j === i ? { ...x, estimated_value: e.target.value } : x))} /></Field>
                <button type="button" className="col-span-1 p-2 text-red-600" aria-label="Remove item" onClick={() => setItems((l) => l.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
              </div>
            ))}
          </Card>
        )}

        <Card className="p-5 space-y-4">
          <h2 className="font-semibold">Photographs & documents</h2>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <FilePicker accept={IMAGE_TYPES.join(',')} multiple capture={sp.get('photos') === '1'} onFiles={(l) => addFiles(l, 'photo')} label="Add photographs" hint={`JPG, PNG or WEBP · up to ${limits.photoMb} MB each · large images are optimised`} />
              <PendingFiles files={photos} onRemove={(i) => setPhotos((p) => p.filter((_, j) => j !== i))} />
            </div>
            <div>
              <FilePicker accept={DOC_TYPES.join(',')} multiple onFiles={(l) => addFiles(l, 'doc')} label="Add supporting documents" hint={`PDF, Word, Excel, images · up to ${limits.docMb} MB`} />
              <PendingFiles files={docs} onRemove={(i) => setDocs((p) => p.filter((_, j) => j !== i))} />
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          {isShared && <Notice>You are using the shared committee login. You may add your name below; it is recorded as supplied and is not verified.</Notice>}
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Submitted by (optional)" hint="Free text; not an account identity"><Input value={f.submitter_name} onChange={(e) => set('submitter_name', e.target.value)} /></Field>
            <Field label="Additional notes"><Input value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
          <ErrorBox error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => nav(-1)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busy}>{id ? 'Save changes' : 'Submit donation'}</Button>
          </div>
        </Card>
      </form>
    </Page>
  )
}
