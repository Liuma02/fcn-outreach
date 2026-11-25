import { ArrowLeft, Archive, Download, Printer, RefreshCw, Send } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { BreakdownBars, FinanceChart } from '../components/FinanceChart'
import { Page } from '../components/layout/AppShell'
import { SignedImg } from '../components/Media'
import { Button, Card, ErrorBox, Field, Spinner, StatusBadge, Textarea, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { useSettings } from '../hooks/useSettings'
import { fmtDate, fmtDateTime, money, titleCase } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { buildReportPdf } from '../reports/pdf'
import type { Bucket } from '../storage/files'
import type { ReportArchive, ReportData, ReportNarrative } from '../types/db'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="break-inside-avoid-page">
      <h2 className="text-lg font-semibold text-navy-800 dark:text-navy-50 border-b-2 border-accent/60 inline-block pb-0.5 mb-3">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  )
}
function KV({ rows }: { rows: [string, string][] }) {
  return <table className="w-full text-sm tabular-nums"><tbody>{rows.map(([k, v], i) => <tr key={k} className={i === rows.length - 1 ? 'font-semibold border-t border-navy-900/20 dark:border-white/20' : ''}><td className="py-1">{k}</td><td className="text-right">{v}</td></tr>)}</tbody></table>
}

export default function ReportView() {
  const { id } = useParams()
  const { can } = useAuth()
  const { general } = useSettings()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const r = useAsync(async () => must(await supabase.from('report_archives').select('*').eq('id', id!).single()) as ReportArchive, [id])
  const [narr, setNarr] = useState<ReportNarrative | null>(null)

  if (r.loading) return <Page><Spinner /></Page>
  if (r.error || !r.data) return <Page><ErrorBox error={r.error ?? 'Not found'} /></Page>
  const rep = r.data
  const s: ReportData = rep.snapshot
  const n = narr ?? rep.narrative ?? {}
  const editable = can('report.generate') && rep.status === 'draft'
  const meta = { churchName: general.church_name, repositoryName: general.repository_name }

  async function act(label: string, fn: () => Promise<void>) {
    setBusy(label)
    try { await fn() } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(null) }
  }
  const saveNarrative = () => act('save', async () => { must(await supabase.from('report_archives').update({ narrative: n }).eq('id', rep.id).select('id').single()); toast('Summary saved'); await r.reload(); setNarr(null) })
  const regenerate = () => act('regen', async () => {
    const snap = must(await supabase.rpc('report_data', { p_start: rep.period_start, p_end: rep.period_end, p_scope: rep.scope }))
    must(await supabase.from('report_archives').update({ snapshot: snap, generated_at: new Date().toISOString() }).eq('id', rep.id).select('id').single())
    toast('Refreshed with the latest verified data'); await r.reload()
  })
  const pdf = () => act('pdf', async () => { const d = await buildReportPdf({ ...rep, narrative: n }, meta); d.save(`${rep.title.replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_')}.pdf`) })
  const publish = () => act('publish', async () => {
    const d = await buildReportPdf({ ...rep, narrative: n, status: 'published' }, meta)
    const path = `${rep.period_start.slice(0, 4)}/${rep.id}.pdf`
    const up = await supabase.storage.from('reports').upload(path, d.output('blob'), { contentType: 'application/pdf', upsert: false })
    if (up.error && !/exists/i.test(up.error.message)) throw new Error(up.error.message)
    must(await supabase.from('report_archives').update({ narrative: n, status: 'published', pdf_path: path }).eq('id', rep.id).select('id').single())
    toast('Report published and archived'); await r.reload()
  })
  const archive = () => act('archive', async () => { must(await supabase.from('report_archives').update({ status: 'archived' }).eq('id', rep.id).select('id').single()); await r.reload() })
  const downloadArchived = () => act('dl', async () => {
    const { data, error } = await supabase.storage.from('reports').createSignedUrl(rep.pdf_path!, 600, { download: `${rep.title}.pdf` })
    if (error) throw new Error(error.message)
    window.location.href = data.signedUrl
  })

  return (
    <Page className="max-w-5xl">
      <div className="no-print flex flex-wrap items-center justify-between gap-2 mb-4">
        <Link to="/reports" className="inline-flex items-center gap-1 text-sm text-navy-500 hover:underline"><ArrowLeft className="size-4" />Reports</Link>
        <div className="flex flex-wrap gap-2">
          {editable && <Button icon={<RefreshCw className="size-4" />} loading={busy === 'regen'} onClick={regenerate}>Refresh data</Button>}
          <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>Print</Button>
          {rep.pdf_path ? <Button icon={<Download className="size-4" />} loading={busy === 'dl'} onClick={downloadArchived}>Download archived PDF</Button>
            : <Button icon={<Download className="size-4" />} loading={busy === 'pdf'} onClick={pdf}>Download PDF</Button>}
          {editable && <Button variant="primary" icon={<Send className="size-4" />} loading={busy === 'publish'} onClick={publish}>Publish</Button>}
          {can('report.generate') && rep.status === 'published' && <Button variant="ghost" icon={<Archive className="size-4" />} loading={busy === 'archive'} onClick={archive}>Archive</Button>}
        </div>
      </div>

      <Card strong className="p-6 sm:p-10 space-y-8 print:p-0">
        <header className="border-b border-navy-900/10 dark:border-white/10 pb-5">
          <p className="text-xs uppercase tracking-wider text-accent font-semibold">{general.church_name} · {general.repository_name}</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight mt-1">{rep.title}</h1>
          <p className="text-sm text-navy-500 dark:text-navy-300 mt-1">Reporting period {fmtDate(rep.period_start)} – {fmtDate(rep.period_end)} · Generated {fmtDateTime(rep.generated_at)}</p>
          <div className="mt-2 flex items-center gap-2"><StatusBadge status={rep.status} /><span className="text-xs text-navy-500">{titleCase(rep.scope)} · figures in NAD from verified records only</span></div>
        </header>

        {(editable || n.highlights) && (
          <Section title="Monthly highlights">
            {editable ? <Textarea rows={3} value={n.highlights ?? ''} onChange={(e) => setNarr({ ...n, highlights: e.target.value })} aria-label="Highlights" placeholder="Key achievements this period…" /> : <p className="text-sm whitespace-pre-wrap">{n.highlights}</p>}
          </Section>
        )}

        {s.financial && (
          <Section title="A. Financial report">
            <div className="grid md:grid-cols-2 gap-6">
              <KV rows={[['Opening balance', money(s.financial.opening_balance)], ['Contributions received', money(s.financial.total_contributions)], ['Expenditure', `−${money(s.financial.total_expenditure)}`], ['Adjustments & reversals', money(s.financial.adjustments_net)], ['Closing balance', money(s.financial.closing_balance)]]} />
              <div className="space-y-4">
                <div><p className="text-xs font-medium text-navy-500 mb-1">Contribution breakdown</p><BreakdownBars items={s.financial.contribution_breakdown} color="income" /></div>
                <div><p className="text-xs font-medium text-navy-500 mb-1">Expenditure breakdown</p><BreakdownBars items={s.financial.expenditure_breakdown} color="expenditure" /></div>
              </div>
            </div>
            {s.financial.monthly.length > 1 && <div className="no-print"><FinanceChart data={s.financial.monthly} height={200} /></div>}
            {!!s.adjustments?.length && (
              <table className="w-full text-sm"><thead><tr className="text-left text-xs text-navy-500"><th>Reference</th><th>Date</th><th>Adjustment</th><th className="text-right">Amount</th></tr></thead>
                <tbody>{s.adjustments.map((a) => <tr key={a.reference} className="border-t border-navy-900/5 dark:border-white/5"><td className="py-1 font-mono text-xs">{a.reference}</td><td>{fmtDate(a.date)}</td><td>{a.description}</td><td className="text-right tabular-nums">{money(a.amount)}</td></tr>)}</tbody></table>
            )}
          </Section>
        )}

        {s.donations && (
          <Section title="B. Donations report">
            <p className="text-sm">Financial donations: <b>{s.donations.financial_count}</b> ({money(s.donations.financial_total)}). Non-financial donations: <b>{s.donations.non_financial_count}</b> (estimated {money(s.donations.non_financial_estimated_value)}).</p>
            {s.donations.items.length > 0 && (
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-navy-500"><th>Date</th><th>Donation</th><th>Donor</th><th>Quantity</th><th className="text-right">Value</th></tr></thead>
                <tbody>{s.donations.items.map((i) => <tr key={i.reference} className="border-t border-navy-900/5 dark:border-white/5"><td className="py-1 whitespace-nowrap">{fmtDate(i.date)}</td><td>{i.title}</td><td>{i.donor}</td><td>{i.quantity ? `${i.quantity} ${i.unit ?? ''}` : '—'}</td><td className="text-right tabular-nums">{i.kind === 'financial' ? money(i.amount) : i.estimated_value ? `~${money(i.estimated_value)}` : '—'}</td></tr>)}</tbody></table></div>
            )}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {s.donations.items.filter((i) => i.cover_photo).slice(0, 12).map((i) => <SignedImg key={i.reference} bucket={i.cover_photo!.bucket as Bucket} path={i.cover_photo!.path} className="aspect-square w-full object-cover rounded-lg" alt={i.title} />)}
            </div>
          </Section>
        )}

        {s.outreach && (
          <Section title="C. Outreach activities">
            {!s.outreach.length && <p className="text-sm text-navy-500">No approved activities in this period.</p>}
            {s.outreach.map((a) => (
              <div key={a.reference} className="flex gap-3">
                {a.cover_photo && <SignedImg bucket="outreach-media" path={a.cover_photo} className="size-20 rounded-lg object-cover shrink-0" />}
                <div className="text-sm"><p className="font-medium">{a.name}</p><p className="text-xs text-navy-500">{fmtDate(a.date)} · {a.location ?? '—'} · {a.participants} participants{a.beneficiaries != null ? ` · ${a.beneficiaries} beneficiaries` : ''}</p>{a.outcomes && <p className="mt-1">{a.outcomes}</p>}</div>
              </div>
            ))}
          </Section>
        )}

        {s.meetings && (
          <Section title="D. Meetings">
            <p className="text-sm">Scheduled <b>{s.meetings.scheduled}</b> · held <b>{s.meetings.held}</b> · cancelled <b>{s.meetings.cancelled}</b></p>
            {s.meetings.items.map((m) => (
              <div key={m.starts_at + m.title} className="text-sm border-l-2 border-accent/40 pl-3">
                <p className="font-medium">{m.title} <span className="text-xs text-navy-500 font-normal">{fmtDateTime(m.starts_at)} · {titleCase(m.status)} · {m.present} present, {m.apologies} apologies</span></p>
                {m.resolutions && <p className="mt-0.5 whitespace-pre-wrap">Resolutions: {m.resolutions}</p>}
              </div>
            ))}
          </Section>
        )}

        <Section title="E. General summary">
          {s.outstanding && <p className="text-sm">At generation, <b>{s.outstanding.pending_donations}</b> donation submission(s), <b>{s.outstanding.pending_financial}</b> financial entr(y/ies) and <b>{s.outstanding.pending_activities}</b> activity record(s) were awaiting verification and are excluded.</p>}
          {(['developments', 'outstanding', 'recommendations'] as const).map((k) => (editable || n[k]) && (
            <Field key={k} label={k === 'developments' ? 'Important developments' : k === 'outstanding' ? 'Outstanding matters' : 'Recommendations'}>
              {editable ? <Textarea rows={3} value={n[k] ?? ''} onChange={(e) => setNarr({ ...n, [k]: e.target.value })} /> : <p className="text-sm whitespace-pre-wrap">{n[k]}</p>}
            </Field>
          ))}
          {editable && narr && <div className="no-print flex justify-end"><Button variant="primary" loading={busy === 'save'} onClick={saveNarrative}>Save summary</Button></div>}
        </Section>
      </Card>
    </Page>
  )
}
