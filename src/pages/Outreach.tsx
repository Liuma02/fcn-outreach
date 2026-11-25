import { MapPin, Plus, Search, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { SignedImg } from '../components/Media'
import { Button, Card, EmptyState, ErrorBox, Input, PageHeader, Select, Spinner, StatusBadge } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { fmtDate } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import type { OutreachActivity } from '../types/db'

/** Photographic timeline of outreach activities, grouped by month. */
export default function Outreach() {
  const { can } = useAuth()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const list = useAsync(async () => {
    let query = supabase.from('outreach_activities').select('*, outreach_activity_photos(id, storage_path, is_cover, deleted_at)').is('deleted_at', null).order('activity_date', { ascending: false }).limit(300)
    if (status) query = query.eq('status', status)
    return must(await query) as OutreachActivity[]
  }, [status])

  const groups = useMemo(() => {
    const t = q.trim().toLowerCase()
    const out: { label: string; items: OutreachActivity[] }[] = []
    for (const a of list.data ?? []) {
      if (t && ![a.name, a.location, a.description, a.reference].some((v) => v?.toLowerCase().includes(t))) continue
      const label = fmtDate(a.activity_date, { month: 'long', year: 'numeric' })
      const g = out.at(-1)
      if (g?.label === label) g.items.push(a); else out.push({ label, items: [a] })
    }
    return out
  }, [list.data, q])

  return (
    <Page className="max-w-5xl">
      <PageHeader title="Outreach activities" subtitle="A record of the committee's work in the community"
        actions={can('outreach.submit') && <Link to="/outreach/new"><Button variant="primary" icon={<Plus className="size-4" />}>Add activity</Button></Link>} />
      <Card className="p-3 mb-6 flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-48"><Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-navy-400" />
          <Input className="pl-9" placeholder="Search activities…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search activities" /></div>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto" placeholder="All statuses" aria-label="Status"
          options={['pending', 'under_review', 'approved', 'rejected'].map((s) => ({ value: s, label: s.replace('_', ' ') }))} />
      </Card>
      <ErrorBox error={list.error} />
      {list.loading ? <Spinner /> : !groups.length ? <Card><EmptyState icon={<Users className="size-8" />} title="No activities recorded" /></Card> : (
        <div className="relative pl-6 sm:pl-8">
          <div className="absolute left-2 sm:left-3 top-2 bottom-2 w-px bg-accent/30" aria-hidden />
          {groups.map((g) => (
            <section key={g.label} className="mb-8">
              <h2 className="text-sm font-semibold text-accent mb-3 -ml-6 sm:-ml-8 pl-6 sm:pl-8 relative">
                <span className="absolute left-0.5 sm:left-1.5 top-1 size-3 rounded-full bg-accent ring-4 ring-soft dark:ring-navy-950" />{g.label}
              </h2>
              <div className="space-y-4">
                {g.items.map((a) => {
                  const photos = (a.outreach_activity_photos ?? []).filter((p) => !p.deleted_at)
                  const cover = photos.find((p) => p.is_cover) ?? photos[0]
                  return (
                    <Link key={a.id} to={`/outreach/${a.id}`} className="glass rounded-2xl overflow-hidden flex flex-col sm:flex-row group">
                      {cover && <div className="sm:w-56 aspect-[16/10] sm:aspect-auto shrink-0 overflow-hidden"><SignedImg bucket="outreach-media" path={cover.storage_path} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" /></div>}
                      <div className="p-4 flex-1 min-w-0">
                        <div className="flex justify-between gap-2"><h3 className="font-semibold">{a.name}</h3><StatusBadge status={a.status} /></div>
                        <p className="text-xs text-navy-500 dark:text-navy-300 mt-1 flex flex-wrap gap-x-3">
                          <span>{fmtDate(a.activity_date)}{a.end_date && a.end_date !== a.activity_date ? ` – ${fmtDate(a.end_date)}` : ''}</span>
                          {a.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{a.location}</span>}
                          {a.beneficiaries_count != null && <span>{a.beneficiaries_count} beneficiaries</span>}
                          <span>{photos.length} photo{photos.length === 1 ? '' : 's'}</span>
                        </p>
                        {a.description && <p className="text-sm mt-2 line-clamp-2">{a.description}</p>}
                        {a.outcomes && <p className="text-xs mt-2 text-navy-600 dark:text-navy-200 line-clamp-2"><b>Outcome:</b> {a.outcomes}</p>}
                      </div>
                    </Link>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </Page>
  )
}
