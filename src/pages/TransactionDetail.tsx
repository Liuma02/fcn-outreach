import { ArrowLeft, Ban, CheckCircle2, History, Pencil, RotateCcw, ShieldCheck, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { FileList } from '../components/Media'
import { Button, Card, CardHeader, Checkbox, ErrorBox, Field, FilePicker, Input, Modal, Notice, ReasonDialog, Select, Spinner, StatusBadge, Textarea, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { fmtDate, fmtDateTime, money, titleCase } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { financialCategories, profileNames } from '../services/lookups'
import { buildPath, RECEIPT_TYPES, uploadFile, validateFile } from '../storage/files'
import { PAYMENT_METHODS, type FileRow, type FinAuditLog, type FinTransaction } from '../types/db'
import { txStatus } from './Finance'

const HIDDEN_AUDIT = new Set(['updated_at', 'created_at', 'id'])

export default function TransactionDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { can } = useAuth()
  const toast = useToast()
  const [dialog, setDialog] = useState<null | 'reject' | 'void' | 'reverse' | 'edit' | 'verify' | 'authorise'>(null)

  const d = useAsync(async () => {
    const t = must(await supabase.from('financial_transactions').select('*, financial_categories(name)').eq('id', id!).single()) as FinTransaction
    const [receipts, related, adj, audit] = await Promise.all([
      supabase.from('financial_receipts').select('*').eq('transaction_id', t.id).is('deleted_at', null).order('created_at'),
      supabase.from('financial_transactions').select('id, reference, entry_type, status, amount, direction, transaction_date').or(`related_transaction_id.eq.${t.id},id.eq.${t.related_transaction_id ?? '00000000-0000-0000-0000-000000000000'}`),
      supabase.from('financial_adjustments').select('*').or(`original_transaction_id.eq.${t.id},reversal_transaction_id.eq.${t.id},replacement_transaction_id.eq.${t.id}`),
      can('finance.audit') ? supabase.from('financial_audit_logs').select('*').eq('transaction_id', t.id).order('created_at') : Promise.resolve({ data: [] }),
    ])
    const auditRows = (audit.data ?? []) as FinAuditLog[]
    const names = await profileNames([t.recorded_by, t.verified_by, t.authorised_by, ...auditRows.map((a) => a.actor_id)])
    return { t, receipts: (receipts.data ?? []) as FileRow[], related: (related.data ?? []) as FinTransaction[], adj: adj.data ?? [], audit: auditRows, names }
  }, [id])

  async function rpc(fn: string, args: Record<string, unknown>, msg: string) {
    must(await supabase.rpc(fn, args))
    toast(msg)
    setDialog(null)
    await d.reload()
  }

  if (d.loading) return <Page><Spinner /></Page>
  if (d.error || !d.data) return <Page><ErrorBox error={d.error ?? 'Not found'} /></Page>
  const { t, receipts, related, adj, audit, names } = d.data
  const pending = t.status === 'pending' && !t.voided_at
  const needsAuth = t.requires_authorisation && !t.authorised_by
  const st = txStatus(t)

  return (
    <Page className="max-w-5xl">
      <Link to="/finance" className="inline-flex items-center gap-1 text-sm text-navy-500 hover:underline mb-4"><ArrowLeft className="size-4" />Ledger</Link>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-5">
        <div>
          <p className="font-mono text-xs text-navy-500">{t.reference}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{t.description}</h1>
          <div className="flex items-center gap-2 mt-1"><StatusBadge status={st} /><span className="text-sm text-navy-500">{titleCase(t.entry_type)}</span></div>
        </div>
        <p className={`text-3xl font-semibold tabular-nums ${t.direction < 0 ? 'text-red-700 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300'}`}>{t.direction < 0 ? '−' : '+'}{money(t.amount)}</p>
      </div>

      <div className="flex flex-wrap gap-2 mb-5">
        {pending && can('finance.write') && <>
          <Button icon={<Pencil className="size-4" />} onClick={() => setDialog('edit')}>Edit</Button>
          <Button variant="success" icon={<CheckCircle2 className="size-4" />} disabled={needsAuth} title={needsAuth ? 'Requires Chairperson authorisation first' : undefined} onClick={() => setDialog('verify')}>Verify</Button>
          <Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setDialog('reject')}>Reject</Button>
          <Button variant="ghost" icon={<Ban className="size-4" />} onClick={() => setDialog('void')}>Void (entered in error)</Button>
        </>}
        {pending && needsAuth && can('finance.authorise') && <Button variant="primary" icon={<ShieldCheck className="size-4" />} onClick={() => setDialog('authorise')}>Authorise expenditure</Button>}
        {t.status === 'verified' && !t.reversed_by_id && t.entry_type !== 'reversal' && can('finance.write') &&
          <Button icon={<RotateCcw className="size-4" />} onClick={() => setDialog('reverse')}>Reverse / correct</Button>}
      </div>
      {needsAuth && pending && <div className="mb-5"><Notice tone="warn">This expenditure exceeds the approval threshold. It must be authorised by the Chairperson before the Treasurer can verify it.</Notice></div>}
      {t.status === 'verified' && <div className="mb-5"><Notice>Verified transactions are locked. Corrections are made through an audited reversal, which keeps this original record intact.</Notice></div>}

      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <Card>
            <CardHeader title="Transaction" />
            <dl className="px-5 pb-5 grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
              {[
                ['Date', fmtDate(t.transaction_date)], ['Category', t.financial_categories?.name], ['Counterparty', t.counterparty],
                ['Payment method', titleCase(t.payment_method)], ['Bank reference', t.bank_reference], ['Receipt / invoice no.', t.receipt_number],
                ['Signatory', t.authorised_by_name], ['Notes', t.notes],
                ['Recorded by', t.recorded_by && names[t.recorded_by]], ['Recorded at', fmtDateTime(t.created_at)],
                ['Authorised by', t.authorised_by && `${names[t.authorised_by]} · ${fmtDateTime(t.authorised_at)}`],
                [t.status === 'rejected' ? 'Rejected by' : 'Verified by', t.verified_by && `${names[t.verified_by]} · ${fmtDateTime(t.verified_at)}`],
                ['Rejection reason', t.rejection_reason], ['Voided', t.voided_at && fmtDateTime(t.voided_at)],
              ].map(([k, v]) => <div key={k as string}><dt className="text-xs text-navy-500">{k}</dt><dd>{v || '—'}</dd></div>)}
              {t.donation_id && <div><dt className="text-xs text-navy-500">Source donation</dt><dd><Link className="underline" to={`/donations/${t.donation_id}`}>Open donation</Link></dd></div>}
            </dl>
          </Card>

          <Card>
            <CardHeader title="Receipts & invoices" action={can('finance.write') && <ReceiptUpload txId={t.id} onDone={d.reload} />} />
            <div className="px-5 pb-4"><FileList files={receipts} bucket="financial-receipts" /></div>
          </Card>

          {can('finance.audit') && (
            <Card>
              <CardHeader title="Audit trail" subtitle="Every change, who made it and why — cannot be edited" icon={<History className="size-4" />} />
              <ol className="px-5 pb-5 space-y-4">
                {audit.map((a) => (
                  <li key={a.id} className="text-sm border-l-2 border-accent/40 pl-3">
                    <p><span className="font-medium">{titleCase(a.action)}</span> · <span className="text-navy-500">{fmtDateTime(a.created_at)}</span> · {a.actor_id ? names[a.actor_id] : 'System'}</p>
                    {a.reason && <p className="text-xs mt-0.5">Reason: {a.reason}</p>}
                    {a.changed_fields && a.old_values && (
                      <table className="text-xs mt-1">
                        <tbody>
                          {a.changed_fields.filter((f) => !HIDDEN_AUDIT.has(f)).map((f) => (
                            <tr key={f}><td className="pr-3 text-navy-500">{f}</td><td className="pr-2 line-through text-red-700/80 dark:text-red-300/80">{String(a.old_values?.[f] ?? '∅')}</td><td className="text-emerald-700 dark:text-emerald-300">{String(a.new_values?.[f] ?? '∅')}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Linked entries" />
            <div className="px-5 pb-5 space-y-2">
              {related.filter((r) => r.id !== t.id).length === 0 && <p className="text-sm text-navy-500">None</p>}
              {related.filter((r) => r.id !== t.id).map((r) => (
                <Link key={r.id} to={`/finance/${r.id}`} className="flex justify-between items-center text-sm rounded-xl px-3 py-2 bg-navy-900/[0.03] dark:bg-white/5 hover:bg-navy-900/5">
                  <span><span className="font-mono text-xs">{r.reference}</span><br /><span className="text-xs text-navy-500">{titleCase(r.entry_type)}</span></span>
                  <span className="tabular-nums">{r.direction < 0 ? '−' : '+'}{money(r.amount)}</span>
                </Link>
              ))}
              {adj.map((a: any) => (
                <div key={a.id} className="text-xs rounded-xl px-3 py-2 border border-navy-900/10 dark:border-white/10">
                  <p className="font-medium">{a.reference} · {titleCase(a.adjustment_type)}</p>
                  <p className="text-navy-500">{a.reason}</p>
                  <p className="text-navy-400">{fmtDateTime(a.created_at)}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <ReasonDialog open={dialog === 'reject'} title="Reject transaction" label="Reason for rejection" confirmLabel="Reject" danger onCancel={() => setDialog(null)}
        onConfirm={(reason) => rpc('fin_reject', { p_id: t.id, p_reason: reason }, 'Transaction rejected')} />
      <ReasonDialog open={dialog === 'void'} title="Void pending entry" label="Why was this entered in error?" confirmLabel="Void" danger onCancel={() => setDialog(null)}
        onConfirm={(reason) => rpc('fin_void_pending', { p_id: t.id, p_reason: reason }, 'Entry voided')} />
      <ConfirmNote open={dialog === 'verify'} title="Verify transaction" confirm="Verify" onCancel={() => setDialog(null)}
        body={<>Confirm that <b>{money(t.amount)}</b> has been {t.direction > 0 ? 'received' : 'paid'}. Verified entries count towards the balance and become locked.</>}
        onConfirm={(note) => rpc('fin_verify', { p_id: t.id, p_note: note || null }, 'Transaction verified')} />
      <ConfirmNote open={dialog === 'authorise'} title="Authorise expenditure" confirm="Authorise" onCancel={() => setDialog(null)}
        body={<>You are authorising payment of <b>{money(t.amount)}</b> to {t.counterparty || 'the recipient'}.</>}
        onConfirm={(note) => rpc('fin_authorise', { p_id: t.id, p_note: note || null }, 'Expenditure authorised')} />
      {dialog === 'edit' && <EditPending t={t} onClose={() => setDialog(null)} onDone={async () => { setDialog(null); await d.reload() }} />}
      {dialog === 'reverse' && <ReverseDialog t={t} onClose={() => setDialog(null)} onDone={(replacementId) => { setDialog(null); if (replacementId) nav(`/finance/${replacementId}`); else void d.reload() }} />}
    </Page>
  )
}

function ConfirmNote({ open, title, body, confirm, onCancel, onConfirm }: { open: boolean; title: string; body: React.ReactNode; confirm: string; onCancel: () => void; onConfirm: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal open={open} onClose={onCancel} title={title} footer={<>
      <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button variant="success" loading={busy} onClick={async () => { setBusy(true); setErr(null); try { await onConfirm(note) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }}>{confirm}</Button>
    </>}>
      <div className="space-y-3"><p className="text-sm">{body}</p><Field label="Note (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field><ErrorBox error={err} /></div>
    </Modal>
  )
}

function ReceiptUpload({ txId, onDone }: { txId: string; onDone: () => Promise<void> }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>Upload</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Upload receipt or invoice">
        {busy ? <Spinner label="Uploading…" /> : (
          <FilePicker accept={RECEIPT_TYPES.join(',')} multiple label="Choose files" hint="PDF or image · up to 10 MB" onFiles={async (files) => {
            setBusy(true)
            try {
              for (const file of files) {
                const e = validateFile(file, RECEIPT_TYPES, 10)
                if (e) throw new Error(e)
                const path = await uploadFile('financial-receipts', buildPath(txId, file), file)
                must(await supabase.from('financial_receipts').insert({ transaction_id: txId, storage_path: path, file_name: file.name, mime_type: file.type, size_bytes: file.size }))
              }
              toast('Uploaded'); setOpen(false); await onDone()
            } catch (err) { toast((err as Error).message, 'err') } finally { setBusy(false) }
          }} />
        )}
      </Modal>
    </>
  )
}

function EditPending({ t, onClose, onDone }: { t: FinTransaction; onClose: () => void; onDone: () => Promise<void> }) {
  const cats = useAsync(() => financialCategories(t.entry_type === 'contribution' ? 'income' : t.entry_type === 'expenditure' ? 'expense' : undefined), [t.entry_type])
  const [f, setF] = useState({ amount: String(t.amount), transaction_date: t.transaction_date, category_id: t.category_id ?? '', description: t.description, counterparty: t.counterparty ?? '', payment_method: t.payment_method, bank_reference: t.bank_reference ?? '', receipt_number: t.receipt_number ?? '', authorised_by_name: t.authorised_by_name ?? '', notes: t.notes ?? '' })
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))
  return (
    <Modal open wide onClose={onClose} title={`Edit ${t.reference}`} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" loading={busy} disabled={reason.trim().length < 3} onClick={async () => {
        setBusy(true); setErr(null)
        const changes: Record<string, unknown> = {}
        const orig: Record<string, unknown> = { amount: String(t.amount), transaction_date: t.transaction_date, category_id: t.category_id ?? '', description: t.description, counterparty: t.counterparty ?? '', payment_method: t.payment_method, bank_reference: t.bank_reference ?? '', receipt_number: t.receipt_number ?? '', authorised_by_name: t.authorised_by_name ?? '', notes: t.notes ?? '' }
        for (const [k, v] of Object.entries(f)) if (v !== orig[k]) changes[k] = k === 'amount' ? Number(v) : v
        try {
          if (!Object.keys(changes).length) throw new Error('Nothing has changed.')
          must(await supabase.rpc('fin_update_pending', { p_id: t.id, p_changes: changes, p_reason: reason.trim() }))
          await onDone()
        } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
      }}>Save with reason</Button>
    </>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Amount (N$)"><Input type="number" min="0.01" step="0.01" value={f.amount} onChange={(e) => set('amount', e.target.value)} /></Field>
        <Field label="Date"><Input type="date" value={f.transaction_date} onChange={(e) => set('transaction_date', e.target.value)} /></Field>
        <Field label="Description" className="sm:col-span-2"><Input value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
        <Field label="Counterparty"><Input value={f.counterparty} onChange={(e) => set('counterparty', e.target.value)} /></Field>
        <Field label="Category"><Select value={f.category_id} onChange={(e) => set('category_id', e.target.value)} placeholder="None" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label="Payment method"><Select value={f.payment_method} onChange={(e) => set('payment_method', e.target.value as any)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: titleCase(m) }))} /></Field>
        <Field label="Bank reference"><Input value={f.bank_reference} onChange={(e) => set('bank_reference', e.target.value)} /></Field>
        <Field label="Receipt number"><Input value={f.receipt_number} onChange={(e) => set('receipt_number', e.target.value)} /></Field>
        <Field label="Signatory"><Input value={f.authorised_by_name} onChange={(e) => set('authorised_by_name', e.target.value)} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        <Field label="Reason for change" required className="sm:col-span-2" hint="Recorded permanently in the audit trail"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} /></Field>
        {t.entry_type === 'expenditure' && <p className="text-xs text-navy-500 sm:col-span-2">Changing the amount clears any earlier Chairperson authorisation.</p>}
        <div className="sm:col-span-2"><ErrorBox error={err} /></div>
      </div>
    </Modal>
  )
}

function ReverseDialog({ t, onClose, onDone }: { t: FinTransaction; onClose: () => void; onDone: (replacementId?: string) => void }) {
  const [reason, setReason] = useState('')
  const [correct, setCorrect] = useState(true)
  const [amount, setAmount] = useState(String(t.amount))
  const [date, setDate] = useState(t.transaction_date)
  const [desc, setDesc] = useState(t.description)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal open wide onClose={onClose} title={`Reverse ${t.reference}`} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="danger" loading={busy} disabled={reason.trim().length < 5} onClick={async () => {
        setBusy(true); setErr(null)
        try {
          const res = must(await supabase.rpc('fin_reverse', { p_id: t.id, p_reason: reason.trim(), p_replacement: correct ? { amount: Number(amount), transaction_date: date, description: desc } : null, p_reversal_date: null })) as { replacement_transaction_id: string | null }
          onDone(res?.replacement_transaction_id ?? undefined)
        } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
      }}>{correct ? 'Reverse and create correction' : 'Reverse'}</Button>
    </>}>
      <div className="space-y-3">
        <Notice>A reversal entry of <b>{t.direction > 0 ? '−' : '+'}{money(t.amount)}</b> is posted today and verified immediately. The original stays in the ledger, marked as reversed. Both are linked in the audit trail.</Notice>
        <Checkbox label="Also create a corrected replacement entry (saved as pending for verification)" checked={correct} onChange={setCorrect} />
        {correct && (
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Correct amount (N$)"><Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Description"><Input value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
          </div>
        )}
        <Field label="Reason" required hint="At least 5 characters; recorded permanently"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} /></Field>
        <ErrorBox error={err} />
      </div>
    </Modal>
  )
}
