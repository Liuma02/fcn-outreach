import { Grid3x3, HandHeart, List, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { SignedImg } from '../components/Media'
import { Button, Card, EmptyState, ErrorBox, Input, PageHeader, Select, Spinner, StatusBadge, Tabs } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { fmtDate, money } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { donationCategories } from '../services/lookups'
import type { Donation } from '../types/db'

export default function Donations() {
  const { can } = useAuth()
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('')
  const [cat, setCat] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const cats = useAsync(donationCategories, [])
  const list = useAsync(async () => {
    let query = supabase.from('donations')
      .select('*, donation_categories(name), donation_photos(id, storage_path, bucket, is_cover, deleted_at)')
      .is('deleted_at', null).order('date_received', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(300)
    if (kind) query = query.eq('kind', kind)
    if (status) query = query.eq('status', status)
    if (cat) query = query.eq('category_id', cat)
    if (from) query = query.gte('date_received', from)
    if (to) query = query.lte('date_received', to)
    return must(await query) as Donation[]
  }, [kind, status, cat, from, to])

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return list.data ?? []
    return (list.data ?? []).filter((d) => [d.title, d.reference, d.donor_name, d.donor_organisation, d.description].some((v) => v?.toLowerCase().includes(t)))
  }, [list.data, q])

  const cover = (d: Donation) => {
    const ps = (d.donation_photos ?? []).filter((p) => !p.deleted_at)
    return ps.find((p) => p.is_cover) ?? ps[0]
  }

  return (
    <Page>
      <PageHeader title="Donations" subtitle="Financial and non-financial contributions to the outreach programme"
        actions={can('donation.submit') && <Link to="/donations/new"><Button variant="primary" icon={<Plus className="size-4" />}>Add donation</Button></Link>} />

      <Card className="p-3 mb-5">
        <div className="grid grid-cols-2 md:grid-cols-7 gap-2 items-center">
          <div className="relative col-span-2">
            <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-navy-400" />
            <Input placeholder="Search title, donor, reference…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" aria-label="Search donations" />
          </div>
          <Select value={kind} onChange={(e) => setKind(e.target.value)} placeholder="All types" aria-label="Type"
            options={[{ value: 'financial', label: 'Financial' }, { value: 'non_financial', label: 'Non-financial' }]} />
          <Select value={cat} onChange={(e) => setCat(e.target.value)} placeholder="All categories" aria-label="Category"
            options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" aria-label="Status"
            options={['pending', 'under_review', 'approved', 'rejected'].map((s) => ({ value: s, label: s.replace('_', ' ') }))} />
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
        </div>
        <div className="flex justify-between items-center mt-3">
          <p className="text-xs text-navy-500">{filtered.length} record{filtered.length === 1 ? '' : 's'}</p>
          <Tabs value={view} onChange={setView} tabs={[{ value: 'grid', label: 'Grid', icon: <Grid3x3 className="size-3.5" /> }, { value: 'list', label: 'List', icon: <List className="size-3.5" /> }]} />
        </div>
      </Card>

      <ErrorBox error={list.error} />
      {list.loading ? <Spinner /> : !filtered.length ? (
        <Card><EmptyState icon={<HandHeart className="size-8" />} title="No donations match" body="Adjust the filters, or add the first donation record." /></Card>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {filtered.map((d) => {
            const c = cover(d)
            return (
              <Link key={d.id} to={`/donations/${d.id}`} className="glass rounded-2xl overflow-hidden group">
                <div className="aspect-[4/3] bg-navy-900/5 dark:bg-white/5 overflow-hidden">
                  {c ? <SignedImg bucket={(c.bucket ?? 'donation-media') as any} path={c.storage_path} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                    : <div className="w-full h-full grid place-items-center text-navy-300"><HandHeart className="size-8" /></div>}
                </div>
                <div className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-sm leading-tight line-clamp-2">{d.title}</p>
                    <StatusBadge status={d.status} />
                  </div>
                  <p className="text-xs text-navy-500 dark:text-navy-300 mt-1 truncate">{d.donor_is_anonymous ? 'Anonymous' : d.donor_organisation || d.donor_name || '—'}</p>
                  <div className="flex justify-between text-xs mt-2">
                    <span className="text-navy-400">{fmtDate(d.date_received)}</span>
                    <span className="font-medium tabular-nums">{d.kind === 'financial' ? money(d.amount) : d.quantity ? `${d.quantity} ${d.unit ?? ''}` : d.donation_categories?.name ?? ''}</span>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-navy-500 border-b border-navy-900/5 dark:border-white/10">
              <th className="px-4 py-3">Reference</th><th>Title</th><th>Donor</th><th>Category</th><th>Date</th><th className="text-right">Value</th><th className="px-4">Status</th>
            </tr></thead>
            <tbody>
              {filtered.map((d) => (
                <tr key={d.id} className="border-b border-navy-900/5 dark:border-white/5 hover:bg-navy-900/[0.03] dark:hover:bg-white/5">
                  <td className="px-4 py-2.5 font-mono text-xs"><Link to={`/donations/${d.id}`} className="hover:underline">{d.reference}</Link></td>
                  <td><Link to={`/donations/${d.id}`} className="hover:underline">{d.title}</Link></td>
                  <td>{d.donor_is_anonymous ? 'Anonymous' : d.donor_organisation || d.donor_name || '—'}</td>
                  <td>{d.donation_categories?.name ?? '—'}</td>
                  <td>{fmtDate(d.date_received)}</td>
                  <td className="text-right tabular-nums">{d.kind === 'financial' ? money(d.amount) : d.estimated_value ? `~${money(d.estimated_value)}` : '—'}</td>
                  <td className="px-4"><StatusBadge status={d.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </Page>
  )
}
