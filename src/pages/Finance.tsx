import { ArrowDownRight, ArrowUpRight, Plus, Scale, Search, SlidersHorizontal, Wallet } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { BreakdownBars, FinanceChart } from '../components/FinanceChart'
import { Page } from '../components/layout/AppShell'
import { PendingFiles } from '../components/Media'
import {
  Badge, Button, Card, CardHeader, cx, EmptyState, ErrorBox, Field, FilePicker, Input, Modal, Notice, PageHeader, Select, Spinner, StatCard, StatusBadge, Textarea, useToast,
} from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { useSettings } from '../hooks/useSettings'
import { fmtDate, money, monthRange, quarterRange, titleCase, todayISO } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { financialCategories } from '../services/lookups'
import { buildPath, RECEIPT_TYPES, uploadFile, validateFile } from '../storage/files'
import { PAYMENT_METHODS, type FinSummary, type FinTransaction } from '../types/db'

type PeriodType = 'month' | 'quarter' | 'year' | 'custom'

function periodRange(t: PeriodType, year: number, idx: number, from: string, to: string) {
  if (t === 'month') return monthRange(year, idx)
  if (t === 'quarter') return quarterRange(year, idx)
  if (t === 'year') return { start: `${year}-01-01`, end: `${year}-12-31` }
  return { start: from, end: to }
}

export function txStatus(t: FinTransaction): string {
  if (t.voided_at) return 'voided'
  if (t.reversed_by_id) return 'reversed'
  return t.status
}

export default function Finance() {
  const { can } = useAuth()
  const [sp, setSp] = useSearchParams()
  const now = new Date()
  const [ptype, setPtype] = useState<PeriodType>('month')
  const [year, setYear] = useState(Number(todayISO().slice(0, 4)))
  const [idx, setIdx] = useState(Number(todayISO().slice(5, 7)))
  const [from, setFrom] = useState(todayISO().slice(0, 8) + '01')
  const [to, setTo] = useState(todayISO())
  const [type, setType] = useState('')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [newKind, setNewKind] = useState<'contribution' | 'expenditure' | 'adjustment' | null>(null)
  const { start, end } = periodRange(ptype, year, idx, from, to)

  useEffect(() => {
    const n = sp.get('new')
    if (n === 'contribution' || n === 'expenditure') { setNewKind(n); sp.delete('new'); setSp(sp, { replace: true }) }
  }, [sp, setSp])

  const summary = useAsync(async () => must(await supabase.rpc('fin_summary', { p_start: start, p_end: end })) as FinSummary, [start, end])
  const ledger = useAsync(async () => {
    let query = supabase.from('financial_transactions').select('*, financial_categories(name)')
      .gte('transaction_date', start).lte('transaction_date', end).order('transaction_date', { ascending: false }).order('created_at', { ascending: false })
    if (type) query = query.eq('entry_type', type)
    if (status === 'voided') query = query.not('voided_at', 'is', null)
    else if (status) query = query.eq('status', status).is('voided_at', null)
    return must(await query) as FinTransaction[]
  }, [start, end, type, status])

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (ledger.data ?? []).filter((r) => !t || [r.reference, r.description, r.counterparty, r.bank_reference, r.receipt_number].some((v) => v?.toLowerCase().includes(t)))
  }, [ledger.data, q])

  const s = summary.data
  const years = Array.from({ length: 6 }, (_, i) => now.getFullYear() - i)

  return (
    <Page>
      <PageHeader title="Financial management" subtitle="Ledger of contributions, expenditure and audited adjustments (NAD)"
        actions={can('finance.write') && <>
          <Button variant="primary" icon={<ArrowDownRight className="size-4" />} onClick={() => setNewKind('contribution')}>Record contribution</Button>
          <Button icon={<ArrowUpRight className="size-4" />} onClick={() => setNewKind('expenditure')}>Record expenditure</Button>
          <Button variant="ghost" icon={<SlidersHorizontal className="size-4" />} onClick={() => setNewKind('adjustment')}>Adjustment</Button>
        </>} />

      <Card className="p-3 mb-5 flex flex-wrap gap-2 items-center">
        <Select value={ptype} onChange={(e) => { const v = e.target.value as PeriodType; setPtype(v); setIdx(v === 'quarter' ? Math.ceil(Number(todayISO().slice(5, 7)) / 3) : Number(todayISO().slice(5, 7))) }}
          className="w-auto" aria-label="Period type" options={[{ value: 'month', label: 'Monthly' }, { value: 'quarter', label: 'Quarterly' }, { value: 'year', label: 'Annual' }, { value: 'custom', label: 'Custom range' }]} />
        {ptype !== 'custom' && <Select value={String(year)} onChange={(e) => setYear(Number(e.target.value))} className="w-auto" aria-label="Year" options={years.map((y) => ({ value: String(y), label: String(y) }))} />}
        {ptype === 'month' && <Select value={String(idx)} onChange={(e) => setIdx(Number(e.target.value))} className="w-auto" aria-label="Month"
          options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: new Date(Date.UTC(2000, i, 1)).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' }) }))} />}
        {ptype === 'quarter' && <Select value={String(idx)} onChange={(e) => setIdx(Number(e.target.value))} className="w-auto" aria-label="Quarter" options={[1, 2, 3, 4].map((x) => ({ value: String(x), label: `Q${x}` }))} />}
        {ptype === 'custom' && <><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-auto" aria-label="From" /><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-auto" aria-label="To" /></>}
        <span className="text-xs text-navy-500 ml-auto">{fmtDate(start)} – {fmtDate(end)}</span>
      </Card>

      <ErrorBox error={summary.error} />
      {s && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
            <StatCard label="Opening balance" value={money(s.opening_balance)} icon={<Wallet className="size-4" />} />
            <StatCard label="Contributions" value={money(s.total_contributions)} icon={<ArrowDownRight className="size-4" />} tone="green" />
            <StatCard label="Expenditure" value={money(s.total_expenditure)} icon={<ArrowUpRight className="size-4" />} tone="gold" />
            <StatCard label="Adjustments & reversals" value={money(s.adjustments_net)} icon={<SlidersHorizontal className="size-4" />} />
            <StatCard label="Closing balance" value={money(s.closing_balance)} icon={<Scale className="size-4" />} tone="navy" hint={`${s.pending_count} pending entr${s.pending_count === 1 ? 'y' : 'ies'} excluded`} />
          </div>
          <div className="grid lg:grid-cols-3 gap-5 mb-5">
            <Card className="lg:col-span-1"><CardHeader title="Contributions by category" /><div className="px-5 pb-5"><BreakdownBars items={s.contribution_breakdown} color="income" /></div></Card>
            <Card className="lg:col-span-1"><CardHeader title="Expenditure by category" /><div className="px-5 pb-5"><BreakdownBars items={s.expenditure_breakdown} color="expenditure" /></div></Card>
            <Card className="lg:col-span-1"><CardHeader title="Monthly trend" subtitle="Verified only" />{s.monthly.length > 1 ? <FinanceChart data={s.monthly} height={180} /> : <p className="px-5 pb-5 text-sm text-navy-500">Select a quarter or year to see a trend.</p>}</Card>
          </div>
        </>
      )}

      <Card>
        <div className="p-3 flex flex-wrap gap-2 items-center border-b border-navy-900/5 dark:border-white/10">
          <div className="relative flex-1 min-w-48"><Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-navy-400" />
            <Input className="pl-9" placeholder="Search reference, description, counterparty, bank ref…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search ledger" /></div>
          <Select value={type} onChange={(e) => setType(e.target.value)} className="w-auto" placeholder="All types" aria-label="Entry type"
            options={['contribution', 'expenditure', 'reversal', 'adjustment'].map((x) => ({ value: x, label: titleCase(x) }))} />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto" placeholder="All statuses" aria-label="Status"
            options={['pending', 'verified', 'rejected', 'voided'].map((x) => ({ value: x, label: titleCase(x) }))} />
        </div>
        {ledger.loading ? <Spinner /> : !rows.length ? <EmptyState icon={<Wallet className="size-8" />} title="No transactions in this period" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-navy-500"><th className="px-4 py-3">Date</th><th>Reference</th><th>Description</th><th>Counterparty</th><th>Category</th><th className="text-right">Amount</th><th className="px-4">Status</th></tr></thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id} className={cx('border-t border-navy-900/5 dark:border-white/5 hover:bg-navy-900/[0.03] dark:hover:bg-white/5', (t.voided_at || t.status === 'rejected') && 'opacity-60')}>
                    <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(t.transaction_date)}</td>
                    <td className="font-mono text-xs whitespace-nowrap"><Link to={`/finance/${t.id}`} className="hover:underline">{t.reference}</Link></td>
                    <td className="max-w-xs truncate"><Link to={`/finance/${t.id}`} className="hover:underline">{t.description}</Link>
                      {t.requires_authorisation && !t.authorised_by && t.status === 'pending' && <Badge className="ml-2 bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200">Needs authorisation</Badge>}</td>
                    <td className="truncate max-w-[10rem]">{t.counterparty ?? '—'}</td>
                    <td>{t.financial_categories?.name ?? '—'}</td>
                    <td className={cx('text-right tabular-nums font-medium whitespace-nowrap', t.direction < 0 ? 'text-red-700 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300')}>
                      {t.direction < 0 ? '−' : '+'}{money(t.amount)}
                    </td>
                    <td className="px-4"><StatusBadge status={txStatus(t)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {newKind && <TransactionForm kind={newKind} onClose={() => setNewKind(null)} onSaved={() => { setNewKind(null); void ledger.reload(); void summary.reload() }} />}
    </Page>
  )
}

export function TransactionForm({ kind, onClose, onSaved }: { kind: 'contribution' | 'expenditure' | 'adjustment'; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const { get } = useSettings()
  const threshold = Number(get('finance.approval_rules')?.expenditure_authorisation_threshold ?? 0)
  const cats = useAsync(() => financialCategories(kind === 'contribution' ? 'income' : kind === 'expenditure' ? 'expense' : undefined), [kind])
  const [f, setF] = useState({ amount: '', transaction_date: todayISO(), category_id: '', description: '', counterparty: '', payment_method: kind === 'expenditure' ? 'eft' : 'cash', bank_reference: '', receipt_number: '', authorised_by_name: '', notes: '', direction: '1' })
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      const row = must(await supabase.from('financial_transactions').insert({
        entry_type: kind, direction: kind === 'contribution' ? 1 : kind === 'expenditure' ? -1 : Number(f.direction),
        amount: Number(f.amount), transaction_date: f.transaction_date, category_id: f.category_id || null, description: f.description.trim(),
        counterparty: f.counterparty || null, payment_method: f.payment_method, bank_reference: f.bank_reference.trim() || null,
        receipt_number: f.receipt_number || null, authorised_by_name: f.authorised_by_name || null, notes: f.notes || null,
      }).select('id, reference').single()) as { id: string; reference: string }
      for (const file of files) {
        const path = await uploadFile('financial-receipts', buildPath(row.id, file), file)
        must(await supabase.from('financial_receipts').insert({ transaction_id: row.id, storage_path: path, file_name: file.name, mime_type: file.type, size_bytes: file.size, receipt_kind: kind === 'expenditure' ? 'invoice' : 'proof_of_payment' }))
      }
      toast(`${row.reference} recorded as pending`)
      onSaved()
      nav(`/finance/${row.id}`)
    } catch (e2) { setErr((e2 as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal open wide onClose={onClose} title={`Record ${kind}`}>
      <form onSubmit={submit} className="space-y-4">
        <Notice>New entries are saved as <b>Pending</b> and do not affect the balance until verified.</Notice>
        <div className="grid sm:grid-cols-2 gap-4">
          {kind === 'adjustment' && (
            <Field label="Direction" className="sm:col-span-2"><Select value={f.direction} onChange={(e) => set('direction', e.target.value)} options={[{ value: '1', label: 'Increase balance (e.g. interest received)' }, { value: '-1', label: 'Decrease balance (e.g. bank charges)' }]} /></Field>
          )}
          <Field label="Amount (N$)" required hint={kind === 'expenditure' && threshold > 0 ? `Above ${money(threshold)} requires Chairperson authorisation` : undefined}>
            <Input type="number" required min="0.01" step="0.01" value={f.amount} onChange={(e) => set('amount', e.target.value)} />
          </Field>
          <Field label={kind === 'expenditure' ? 'Payment date' : 'Date received'} required><Input type="date" required value={f.transaction_date} onChange={(e) => set('transaction_date', e.target.value)} /></Field>
          <Field label="Description" required className="sm:col-span-2"><Input required value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
          <Field label={kind === 'expenditure' ? 'Recipient / supplier' : 'Donor / source'}><Input value={f.counterparty} onChange={(e) => set('counterparty', e.target.value)} /></Field>
          <Field label="Category"><Select value={f.category_id} onChange={(e) => set('category_id', e.target.value)} placeholder="Select…" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Payment method"><Select value={f.payment_method} onChange={(e) => set('payment_method', e.target.value)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: titleCase(m) }))} /></Field>
          <Field label="Bank reference" hint="Duplicate references are rejected"><Input value={f.bank_reference} onChange={(e) => set('bank_reference', e.target.value)} /></Field>
          <Field label={kind === 'expenditure' ? 'Invoice / receipt number' : 'Receipt number issued'}><Input value={f.receipt_number} onChange={(e) => set('receipt_number', e.target.value)} /></Field>
          {kind === 'expenditure' && <Field label="Authorised by (signatory)" hint="As written on the payment voucher"><Input value={f.authorised_by_name} onChange={(e) => set('authorised_by_name', e.target.value)} /></Field>}
          <Field label="Notes" className="sm:col-span-2"><Textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={2} /></Field>
        </div>
        <FilePicker accept={RECEIPT_TYPES.join(',')} multiple label="Attach receipt / invoice / proof of payment" hint="PDF or image · up to 10 MB"
          onFiles={(l) => { const errs = l.map((x) => validateFile(x, RECEIPT_TYPES, 10)).filter(Boolean); if (errs.length) toast(errs.join('; '), 'err'); setFiles((p) => [...p, ...l.filter((x) => !validateFile(x, RECEIPT_TYPES, 10))]) }} />
        <PendingFiles files={files} onRemove={(i) => setFiles((p) => p.filter((_, j) => j !== i))} />
        <ErrorBox error={err} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy} icon={<Plus className="size-4" />}>Save as pending</Button></div>
      </form>
    </Modal>
  )
}
