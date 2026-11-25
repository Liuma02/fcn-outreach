import { CheckCircle2, ClipboardCheck, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { Button, Card, CardHeader, EmptyState, PageHeader, ReasonDialog, Spinner, StatusBadge, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { fmtDate, fmtDateTime, money } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import type { Donation, DocumentRow, FinTransaction, OutreachActivity } from '../types/db'

export default function Approvals() {
  const { can } = useAuth()
  const toast = useToast()
  const [reject, setReject] = useState<{ table: 'outreach_activities' | 'documents'; id: string } | null>(null)

  const data = useAsync(async () => {
    const [don, fin, act, docs] = await Promise.all([
      supabase.from('donations').select('id, reference, title, kind, amount, estimated_value, donor_name, donor_is_anonymous, source, status, created_at').in('status', ['pending', 'under_review']).is('deleted_at', null).order('created_at'),
      can('finance.view_detail') ? supabase.from('financial_transactions').select('*').eq('status', 'pending').is('voided_at', null).order('created_at') : Promise.resolve({ data: [] }),
      can('outreach.review') ? supabase.from('outreach_activities').select('id, reference, name, activity_date, location, submitter_name, status, created_at').in('status', ['pending', 'under_review']).is('deleted_at', null).order('created_at') : Promise.resolve({ data: [] }),
      can('document.manage') ? supabase.from('documents').select('id, title, file_name, submitter_name, created_at, status').eq('status', 'pending').is('deleted_at', null).order('created_at') : Promise.resolve({ data: [] }),
    ])
    const donations = (don.data ?? []) as Donation[]
    return {
      nonFinancial: can('donation.review') ? donations.filter((d) => d.kind === 'non_financial') : [],
      financialDonations: can('donation.verify_financial') ? donations.filter((d) => d.kind === 'financial') : [],
      ledger: (fin.data ?? []) as FinTransaction[],
      activities: (act.data ?? []) as OutreachActivity[],
      documents: (docs.data ?? []) as DocumentRow[],
    }
  }, [])

  async function setStatus(table: 'outreach_activities' | 'documents', id: string, status: string, note?: string) {
    try {
      const patch: Record<string, unknown> = { status }
      if (table === 'outreach_activities') patch.review_note = note ?? null
      must(await supabase.from(table).update(patch).eq('id', id).select('id').single())
      toast(status === 'approved' ? 'Approved' : 'Rejected')
      await data.reload()
    } catch (e) { toast((e as Error).message, 'err') }
  }

  const d = data.data
  const authQueue = d?.ledger.filter((t) => t.requires_authorisation && !t.authorised_by) ?? []
  const verifyQueue = d?.ledger.filter((t) => !t.requires_authorisation || t.authorised_by) ?? []

  return (
    <Page>
      <PageHeader title="Approval centre" subtitle="Submissions awaiting verification. Every decision is recorded with who made it and when." />
      {data.loading ? <Spinner /> : d && (
        <div className="grid lg:grid-cols-2 gap-5">
          {can('donation.review') && (
            <Queue title="Non-financial donations" count={d.nonFinancial.length}>
              {d.nonFinancial.map((x) => (
                <Item key={x.id} to={`/donations/${x.id}`} title={x.title} sub={`${x.reference} · ${x.donor_is_anonymous ? 'Anonymous' : x.donor_name ?? '—'} · ${x.source === 'public_portal' ? 'Public portal' : 'Committee'} · ${fmtDateTime(x.created_at)}`}
                  right={<><span className="text-sm tabular-nums">{x.estimated_value ? `~${money(x.estimated_value)}` : ''}</span><StatusBadge status={x.status} /></>} />
              ))}
            </Queue>
          )}
          {can('donation.verify_financial') && (
            <Queue title="Financial donations to verify" count={d.financialDonations.length}>
              {d.financialDonations.map((x) => (
                <Item key={x.id} to={`/donations/${x.id}`} title={x.title} sub={`${x.reference} · ${x.donor_is_anonymous ? 'Anonymous' : x.donor_name ?? '—'} · ${fmtDateTime(x.created_at)}`}
                  right={<><span className="text-sm font-medium tabular-nums">{money(x.amount)}</span><StatusBadge status={x.status} /></>} />
              ))}
            </Queue>
          )}
          {can('finance.authorise') && (
            <Queue title="Expenditure awaiting authorisation" count={authQueue.length}>
              {authQueue.map((t) => <Item key={t.id} to={`/finance/${t.id}`} title={t.description} sub={`${t.reference} · ${t.counterparty ?? '—'} · ${fmtDate(t.transaction_date)}`} right={<span className="text-sm font-medium tabular-nums">{money(t.amount)}</span>} />)}
            </Queue>
          )}
          {can('finance.write') && (
            <Queue title="Ledger entries to verify" count={verifyQueue.length}>
              {verifyQueue.map((t) => <Item key={t.id} to={`/finance/${t.id}`} title={t.description} sub={`${t.reference} · ${t.entry_type} · ${fmtDate(t.transaction_date)}`} right={<span className="text-sm font-medium tabular-nums">{t.direction < 0 ? '−' : '+'}{money(t.amount)}</span>} />)}
            </Queue>
          )}
          {can('outreach.review') && (
            <Queue title="Outreach activities" count={d.activities.length}>
              {d.activities.map((a) => (
                <Item key={a.id} to={`/outreach/${a.id}`} title={a.name} sub={`${fmtDate(a.activity_date)} · ${a.location ?? '—'}${a.submitter_name ? ` · by ${a.submitter_name}` : ''}`}
                  right={<div className="flex gap-1">
                    <Button size="sm" variant="success" icon={<CheckCircle2 className="size-3.5" />} onClick={(e) => { e.preventDefault(); void setStatus('outreach_activities', a.id, 'approved', 'Approved') }}>Approve</Button>
                    <Button size="sm" variant="ghost" icon={<XCircle className="size-3.5" />} onClick={(e) => { e.preventDefault(); setReject({ table: 'outreach_activities', id: a.id }) }}>Reject</Button>
                  </div>} />
              ))}
            </Queue>
          )}
          {can('document.manage') && (
            <Queue title="Uploaded documents" count={d.documents.length}>
              {d.documents.map((x) => (
                <Item key={x.id} to="/documents?status=pending" title={x.title} sub={`${x.file_name} · ${fmtDateTime(x.created_at)}${x.submitter_name ? ` · by ${x.submitter_name}` : ''}`}
                  right={<div className="flex gap-1">
                    <Button size="sm" variant="success" onClick={(e) => { e.preventDefault(); void setStatus('documents', x.id, 'approved') }}>Approve</Button>
                    <Button size="sm" variant="ghost" onClick={(e) => { e.preventDefault(); setReject({ table: 'documents', id: x.id }) }}>Reject</Button>
                  </div>} />
              ))}
            </Queue>
          )}
        </div>
      )}
      <ReasonDialog open={Boolean(reject)} title="Reject submission" confirmLabel="Reject" danger onCancel={() => setReject(null)}
        onConfirm={async (reason) => { if (reject) await setStatus(reject.table, reject.id, 'rejected', reason); setReject(null) }} />
    </Page>
  )
}

function Queue({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} action={<span className="text-sm font-semibold tabular-nums">{count}</span>} icon={<ClipboardCheck className="size-4" />} />
      <div className="px-3 pb-4">{count ? children : <EmptyState title="Nothing waiting" />}</div>
    </Card>
  )
}
function Item({ to, title, sub, right }: { to: string; title: string; sub: string; right: React.ReactNode }) {
  return (
    <Link to={to} className="flex items-center justify-between gap-3 rounded-xl px-2 py-2 hover:bg-navy-900/5 dark:hover:bg-white/5">
      <div className="min-w-0"><p className="text-sm font-medium truncate">{title}</p><p className="text-xs text-navy-500 dark:text-navy-300 truncate">{sub}</p></div>
      <div className="flex items-center gap-2 shrink-0">{right}</div>
    </Link>
  )
}
