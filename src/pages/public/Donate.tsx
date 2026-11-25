import { CheckCircle2, Copy, HandHeart, Landmark, Package } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { PendingFiles } from '../../components/Media'
import { Button, Card, Checkbox, ErrorBox, Field, FilePicker, Input, Notice, Select, Tabs, Textarea, useToast } from '../../components/ui'
import { money } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { IMAGE_TYPES, optimiseImage, validateFile } from '../../storage/files'

interface PortalConfig {
  general?: { church_name: string; repository_name: string; contact_email?: string; contact_phone?: string; logo_path?: string | null }
  'portal.config'?: { enabled?: boolean; gateway_enabled?: boolean; gateway_provider?: string | null; intro?: string; dropoff_instructions?: string
    bank_details?: { account_name?: string; bank?: string; branch_code?: string; account_number?: string; reference_hint?: string } }
}

export default function Donate() {
  const [cfg, setCfg] = useState<PortalConfig | null>(null)
  const [kind, setKind] = useState<'financial' | 'non_financial'>('financial')
  const [done, setDone] = useState<{ reference: string; kind: string; amount?: number; method?: string } | null>(null)

  useEffect(() => {
    supabase.rpc('public_portal_config').then(({ data }) => setCfg((data as PortalConfig) ?? {}))
  }, [])

  const church = cfg?.general?.church_name ?? 'First Church of our Lord Jesus Christ Namibia'
  const portal = cfg?.['portal.config'] ?? {}
  const logo = cfg?.general?.logo_path ? supabase.storage.from('branding').getPublicUrl(cfg.general.logo_path).data.publicUrl : null

  return (
    <div className="min-h-screen app-bg">
      <header className="px-4 pt-4"><div className="glass-strong mx-auto max-w-3xl rounded-full h-14 px-4 flex items-center gap-3">
        {logo ? <img src={logo} alt="" className="size-8 rounded-full object-cover" /> : <span className="size-8 rounded-full bg-navy-800 text-gold-400 grid place-items-center text-xs font-bold">FCN</span>}
        <span className="font-semibold text-sm">{church}</span>
        <Link to="/donate/status" className="ml-auto text-xs text-navy-500 hover:underline">Check a submission</Link>
      </div></header>
      <main className="mx-auto max-w-3xl px-4 py-8 space-y-5">
        <div className="text-center">
          <HandHeart className="size-10 mx-auto text-accent" />
          <h1 className="text-3xl font-semibold tracking-tight mt-2">Support our outreach</h1>
          <p className="text-sm text-navy-500 dark:text-navy-300 mt-2 max-w-xl mx-auto">{portal.intro ?? 'Thank you for supporting the outreach ministry.'}</p>
        </div>
        {cfg && portal.enabled === false ? <Card className="p-6"><Notice>The donation portal is currently closed. Please contact the church office.</Notice></Card>
          : done ? <Confirmation done={done} portal={portal} /> : (
            <>
              <div className="flex justify-center"><Tabs value={kind} onChange={setKind} tabs={[{ value: 'financial', label: 'Give money', icon: <Landmark className="size-4" /> }, { value: 'non_financial', label: 'Donate goods or services', icon: <Package className="size-4" /> }]} /></div>
              <Card strong className="p-5 sm:p-6">{kind === 'financial' ? <FinancialForm portal={portal} onDone={setDone} /> : <GoodsForm portal={portal} onDone={setDone} />}</Card>
            </>
          )}
        <p className="text-center text-xs text-navy-400">Your contact details are used only to acknowledge your gift and are never published. Committee members <Link to="/login" className="underline">sign in here</Link>.</p>
      </main>
    </div>
  )
}

function DonorFields({ f, set }: { f: any; set: (k: string, v: any) => void }) {
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      <Field label="Your name" required={!f.donor_is_anonymous}><Input autoComplete="name" value={f.donor_name} onChange={(e) => set('donor_name', e.target.value)} /></Field>
      <Field label="Organisation (optional)"><Input autoComplete="organization" value={f.donor_organisation} onChange={(e) => set('donor_organisation', e.target.value)} /></Field>
      <Field label="Email"><Input type="email" autoComplete="email" value={f.donor_email} onChange={(e) => set('donor_email', e.target.value)} /></Field>
      <Field label="Phone" hint="Email or phone required"><Input type="tel" autoComplete="tel" value={f.donor_phone} onChange={(e) => set('donor_phone', e.target.value)} /></Field>
      <div className="sm:col-span-2"><Checkbox label="Please list my donation anonymously" checked={f.donor_is_anonymous} onChange={(v) => set('donor_is_anonymous', v)} /></div>
      {/* honeypot: hidden from people, filled by bots */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => set('website', e.target.value)} className="hidden" aria-hidden />
    </div>
  )
}

const blank = { donor_name: '', donor_organisation: '', donor_email: '', donor_phone: '', donor_is_anonymous: false, website: '' }

function FinancialForm({ portal, onDone }: { portal: NonNullable<PortalConfig['portal.config']>; onDone: (d: any) => void }) {
  const [f, setF] = useState({ ...blank, amount: '', payment_method: 'bank_transfer', message: '', intended_purpose: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: string, v: any) => setF((p) => ({ ...p, [k]: v }))
  const methods = [{ value: 'bank_transfer', label: 'Bank transfer / EFT' }, { value: 'cash', label: 'Cash at the church office' },
    ...(portal.gateway_enabled ? [{ value: 'online_gateway', label: 'Pay online now' }] : [])]

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null)
    if (!f.donor_email && !f.donor_phone) return setErr('Please give an email address or phone number.')
    setBusy(true)
    try {
      const { data, error } = await supabase.rpc('public_submit_donation', { p: { ...f, kind: 'financial', amount: Number(f.amount), title: 'Financial contribution' } })
      if (error) throw new Error(error.message)
      const res = data as { reference: string }
      if (f.payment_method === 'online_gateway') {
        const pay = await supabase.functions.invoke('payment-initiate', { body: { reference: res.reference, return_url: `${window.location.origin}/donate/status?ref=${res.reference}` } })
        if (pay.error || !pay.data?.checkout_url) throw new Error('Your pledge was recorded (' + res.reference + ') but online payment could not be started. Please use bank transfer.')
        window.location.href = pay.data.checkout_url
        return
      }
      onDone({ reference: res.reference, kind: 'financial', amount: Number(f.amount), method: f.payment_method })
    } catch (e2) { setErr((e2 as Error).message) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Amount (N$)" required><Input type="number" inputMode="decimal" min="1" max="1000000" step="0.01" required value={f.amount} onChange={(e) => set('amount', e.target.value)} /></Field>
        <Field label="How you will pay"><Select value={f.payment_method} onChange={(e) => set('payment_method', e.target.value)} options={methods} /></Field>
      </div>
      {!portal.gateway_enabled && <Notice>Online card payment is not available yet. After submitting you will receive a reference number to use with your bank transfer.</Notice>}
      <DonorFields f={f} set={set} />
      <Field label="Purpose (optional)"><Input value={f.intended_purpose} onChange={(e) => set('intended_purpose', e.target.value)} placeholder="e.g. Winter food drive" /></Field>
      <Field label="Message (optional)"><Textarea rows={2} maxLength={2000} value={f.message} onChange={(e) => set('message', e.target.value)} /></Field>
      <ErrorBox error={err} />
      <Button type="submit" variant="primary" className="w-full" loading={busy}>Submit {f.amount ? money(Number(f.amount)) : 'contribution'}</Button>
      <p className="text-xs text-navy-500 text-center">Your contribution is confirmed only once the Treasurer has verified that the funds were received.</p>
    </form>
  )
}

function GoodsForm({ portal, onDone }: { portal: NonNullable<PortalConfig['portal.config']>; onDone: (d: any) => void }) {
  const toast = useToast()
  const [f, setF] = useState({ ...blank, title: '', description: '', quantity: '', unit: '', estimated_value: '', delivery_arrangement: '' })
  const [photos, setPhotos] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: string, v: any) => setF((p) => ({ ...p, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null)
    if (!f.donor_email && !f.donor_phone) return setErr('Please give an email address or phone number.')
    setBusy(true)
    try {
      const { data, error } = await supabase.rpc('public_submit_donation', { p: { ...f, kind: 'non_financial' } })
      if (error) throw new Error(error.message)
      const res = data as { reference: string; upload_token: string }
      let failed = 0
      for (const raw of photos) {
        try {
          const file = await optimiseImage(raw, 1920, 0.85)
          const path = `${res.upload_token}/${crypto.randomUUID().slice(0, 8)}.${file.type === 'image/webp' ? 'webp' : file.type === 'image/png' ? 'png' : 'jpg'}`
          const up = await supabase.storage.from('public-submissions').upload(path, file, { contentType: file.type })
          if (up.error) throw up.error
          const reg = await supabase.rpc('public_register_photo', { p_token: res.upload_token, p_path: path })
          if (reg.error) throw reg.error
        } catch { failed++ }
      }
      if (failed) toast(`${failed} photo(s) could not be uploaded; your donation was still recorded.`, 'err')
      onDone({ reference: res.reference, kind: 'non_financial' })
    } catch (e2) { setErr((e2 as Error).message) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="What are you donating?" required className="sm:col-span-2"><Input required minLength={2} maxLength={200} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. 20 food parcels" /></Field>
        <Field label="Description" className="sm:col-span-2"><Textarea rows={3} maxLength={4000} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
        <Field label="Quantity"><Input type="number" min="0" step="0.01" value={f.quantity} onChange={(e) => set('quantity', e.target.value)} /></Field>
        <Field label="Unit"><Input value={f.unit} onChange={(e) => set('unit', e.target.value)} placeholder="boxes, bags, hours…" /></Field>
        <Field label="Estimated value N$ (optional)"><Input type="number" min="0" step="0.01" value={f.estimated_value} onChange={(e) => set('estimated_value', e.target.value)} /></Field>
        <Field label="Preferred delivery arrangement" className="sm:col-span-2" hint={portal.dropoff_instructions || undefined}><Textarea rows={2} maxLength={1000} value={f.delivery_arrangement} onChange={(e) => set('delivery_arrangement', e.target.value)} placeholder="I can drop off on Saturday morning / please collect from…" /></Field>
      </div>
      <div>
        <FilePicker accept={IMAGE_TYPES.join(',')} multiple label="Add photographs (optional)" hint="Up to 6 photos, 5 MB each" onFiles={(l) => {
          const errs = l.map((x) => validateFile(x, IMAGE_TYPES, 5)).filter(Boolean)
          if (errs.length) toast(errs.join('; '), 'err')
          setPhotos((p) => [...p, ...l.filter((x) => !validateFile(x, IMAGE_TYPES, 5))].slice(0, 6))
        }} />
        <PendingFiles files={photos} onRemove={(i) => setPhotos((p) => p.filter((_, j) => j !== i))} />
      </div>
      <DonorFields f={f} set={set} />
      <ErrorBox error={err} />
      <Button type="submit" variant="primary" className="w-full" loading={busy}>Submit donation</Button>
    </form>
  )
}

function Confirmation({ done, portal }: { done: { reference: string; kind: string; amount?: number; method?: string }; portal: NonNullable<PortalConfig['portal.config']> }) {
  const toast = useToast()
  const b = portal.bank_details ?? {}
  const hasBank = Boolean(b.account_number)
  return (
    <Card strong className="p-6 text-center space-y-4">
      <CheckCircle2 className="size-12 mx-auto text-emerald-600" />
      <h2 className="text-xl font-semibold">Thank you — your submission was received</h2>
      <div>
        <p className="text-xs text-navy-500">Your reference number</p>
        <button className="inline-flex items-center gap-2 font-mono text-2xl font-semibold mt-1" onClick={() => { void navigator.clipboard?.writeText(done.reference); toast('Reference copied') }}>{done.reference}<Copy className="size-4" /></button>
      </div>
      {done.kind === 'financial' && done.method === 'bank_transfer' && (
        <div className="text-left rounded-2xl border border-navy-900/10 dark:border-white/10 p-4 text-sm">
          <p className="font-medium mb-2">Please transfer {done.amount ? money(done.amount) : 'your contribution'} to:</p>
          {hasBank ? (
            <dl className="grid grid-cols-2 gap-1">
              <dt className="text-navy-500">Account name</dt><dd>{b.account_name}</dd>
              <dt className="text-navy-500">Bank</dt><dd>{b.bank}</dd>
              <dt className="text-navy-500">Branch code</dt><dd>{b.branch_code}</dd>
              <dt className="text-navy-500">Account number</dt><dd className="font-mono">{b.account_number}</dd>
              <dt className="text-navy-500">Payment reference</dt><dd className="font-mono font-semibold">{done.reference}</dd>
            </dl>
          ) : <p>The church's banking details will be sent to you by the Treasurer. Please quote <b>{done.reference}</b>.</p>}
        </div>
      )}
      {done.kind === 'financial' && done.method === 'cash' && <p className="text-sm">Please bring your contribution to the church office and quote <b>{done.reference}</b>. You will receive a receipt.</p>}
      {done.kind === 'non_financial' && <p className="text-sm">The Outreach Committee will contact you about delivery.{portal.dropoff_instructions ? ` ${portal.dropoff_instructions}` : ''}</p>}
      <p className="text-xs text-navy-500">Keep this reference. You can check the status of your submission at any time.</p>
      <Link to={`/donate/status?ref=${done.reference}`}><Button>Check status</Button></Link>
    </Card>
  )
}
