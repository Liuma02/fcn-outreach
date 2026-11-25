import { FileBarChart2, Plus } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Tabs } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { fmtDate, fmtDateTime, monthRange, quarterRange, titleCase, todayISO } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import type { ReportArchive, ReportData } from '../types/db'

const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2000, i, 1)).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' }))

export default function Reports() {
  const { can } = useAuth()
  const [sp, setSp] = useSearchParams()
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<'all' | 'monthly' | 'quarterly' | 'annual' | 'custom'>('all')
  useEffect(() => { if (sp.get('new') && can('report.generate')) { setOpen(true); sp.delete('new'); setSp(sp, { replace: true }) } }, [sp, setSp, can])

  const list = useAsync(async () => {
    let q = supabase.from('report_archives').select('id, title, period_type, scope, period_start, period_end, status, generated_at, published_at, pdf_path').order('period_start', { ascending: false }).order('generated_at', { ascending: false })
    if (filter !== 'all') q = q.eq('period_type', filter)
    return must(await q) as ReportArchive[]
  }, [filter])

  return (
    <Page>
      <PageHeader title="Reports" subtitle={can('report.generate') ? 'Generate monthly, quarterly, annual and category reports from verified records' : 'Published committee reports'}
        actions={can('report.generate') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Generate report</Button>} />
      <div className="mb-4"><Tabs value={filter} onChange={setFilter} tabs={[{ value: 'all', label: 'All' }, { value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'annual', label: 'Annual' }, { value: 'custom', label: 'Custom' }]} /></div>
      <ErrorBox error={list.error} />
      <Card>
        {list.loading ? <Spinner /> : !list.data?.length ? <EmptyState icon={<FileBarChart2 className="size-8" />} title="No reports yet" body={can('report.generate') ? 'Generate the first report. Drafts are only visible to leadership until published.' : 'Reports appear here once leadership publishes them.'} /> : (
          <ul className="divide-y divide-navy-900/5 dark:divide-white/5">
            {list.data.map((r) => (
              <li key={r.id}><Link to={`/reports/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-navy-900/[0.03] dark:hover:bg-white/5">
                <div><p className="font-medium">{r.title}</p><p className="text-xs text-navy-500">{titleCase(r.period_type)} · {titleCase(r.scope)} · {fmtDate(r.period_start)} – {fmtDate(r.period_end)}</p></div>
                <div className="flex items-center gap-3"><span className="text-xs text-navy-500">Generated {fmtDateTime(r.generated_at)}</span><StatusBadge status={r.status} /></div>
              </Link></li>
            ))}
          </ul>
        )}
      </Card>
      {open && <GenerateDialog onClose={() => setOpen(false)} />}
    </Page>
  )
}

function GenerateDialog({ onClose }: { onClose: () => void }) {
  const nav = useNavigate()
  const y0 = Number(todayISO().slice(0, 4)), m0 = Number(todayISO().slice(5, 7))
  const [type, setType] = useState<'monthly' | 'quarterly' | 'annual' | 'custom'>('monthly')
  const [scope, setScope] = useState('comprehensive')
  const [year, setYear] = useState(y0)
  const [month, setMonth] = useState(m0)
  const [quarter, setQuarter] = useState(Math.ceil(m0 / 3))
  const [from, setFrom] = useState(todayISO().slice(0, 8) + '01')
  const [to, setTo] = useState(todayISO())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const range = type === 'monthly' ? monthRange(year, month) : type === 'quarterly' ? quarterRange(year, quarter) : type === 'annual' ? { start: `${year}-01-01`, end: `${year}-12-31` } : { start: from, end: to }
  const periodName = type === 'monthly' ? `${MONTHS[month - 1]} ${year}` : type === 'quarterly' ? `Q${quarter} ${year}` : type === 'annual' ? `${year}` : `${fmtDate(from)} – ${fmtDate(to)}`
  const title = `${scope === 'comprehensive' ? '' : titleCase(scope) + ' '}${type === 'annual' ? 'Annual' : type === 'quarterly' ? 'Quarterly' : type === 'monthly' ? 'Monthly' : ''} Report — ${periodName}`.trim()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      const snapshot = must(await supabase.rpc('report_data', { p_start: range.start, p_end: range.end, p_scope: scope })) as ReportData
      const row = must(await supabase.from('report_archives').insert({ title, period_type: type, scope, period_start: range.start, period_end: range.end, snapshot, status: 'draft' }).select('id').single()) as { id: string }
      nav(`/reports/${row.id}`)
    } catch (e2) { setErr((e2 as Error).message) } finally { setBusy(false) }
  }

  const years = Array.from({ length: 6 }, (_, i) => y0 - i)
  return (
    <Modal open onClose={onClose} title="Generate report">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Period"><Select value={type} onChange={(e) => setType(e.target.value as any)} options={[{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'annual', label: 'Annual' }, { value: 'custom', label: 'Custom range' }]} /></Field>
          <Field label="Contents"><Select value={scope} onChange={(e) => setScope(e.target.value)} options={['comprehensive', 'financial', 'donations', 'outreach', 'meetings'].map((s) => ({ value: s, label: titleCase(s) }))} /></Field>
          {type !== 'custom' && <Field label="Year"><Select value={String(year)} onChange={(e) => setYear(Number(e.target.value))} options={years.map((y) => ({ value: String(y), label: String(y) }))} /></Field>}
          {type === 'monthly' && <Field label="Month"><Select value={String(month)} onChange={(e) => setMonth(Number(e.target.value))} options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} /></Field>}
          {type === 'quarterly' && <Field label="Quarter"><Select value={String(quarter)} onChange={(e) => setQuarter(Number(e.target.value))} options={[1, 2, 3, 4].map((q) => ({ value: String(q), label: `Q${q}` }))} /></Field>}
          {type === 'custom' && <><Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field></>}
        </div>
        <p className="text-sm text-navy-600 dark:text-navy-200"><b>{title}</b><br /><span className="text-xs">{fmtDate(range.start)} – {fmtDate(range.end)}. Uses verified and approved records only; the data is frozen into the report when generated.</span></p>
        <ErrorBox error={err} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Generate preview</Button></div>
      </form>
    </Modal>
  )
}
