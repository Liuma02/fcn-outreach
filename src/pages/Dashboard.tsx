import {
  AlertCircle, ArrowDownRight, ArrowUpRight, CalendarDays, CalendarPlus, Camera, ClipboardCheck, FilePlus, FileText,
  HandHeart, PieChart, PlusCircle, Scale, Users, Wallet,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import type { Capability } from '../auth/permissions'
import { usePublishedWallpaper, WallpaperLayer } from '../components/DashboardWallpaper'
import { LivePhotoGallery } from '../components/LivePhotoGallery'
import { Card, CardHeader, cx, EmptyState, ErrorBox, Spinner, StatCard, StatusBadge, Tabs } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { useSettings } from '../hooks/useSettings'
import { fmtDate, fmtDateTime, fmtTime, money } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import type { DashboardStats, Donation, DocumentRow, Meeting, OutreachActivity } from '../types/db'

type Period = 'month' | 'quarter' | 'year'

export default function Dashboard() {
  const { profile, can, isShared } = useAuth()
  const { general } = useSettings()
  const wallpaper = usePublishedWallpaper()
  const [period, setPeriod] = useState<Period>('month')

  const stats = useAsync(async () => must(await supabase.rpc('dashboard_stats', { p_period: period })) as DashboardStats, [period])
  const recent = useAsync(async () => {
    const nowIso = new Date().toISOString()
    const [d, m, a, docs] = await Promise.all([
      supabase.from('donations').select('id, reference, title, kind, status, donor_name, donor_is_anonymous, amount, estimated_value, created_at').is('deleted_at', null).order('created_at', { ascending: false }).limit(5),
      supabase.from('meetings').select('*').is('deleted_at', null).in('status', ['scheduled', 'rescheduled']).gte('starts_at', nowIso).order('starts_at').limit(4),
      supabase.from('outreach_activities').select('id, name, activity_date, location, status').is('deleted_at', null).order('activity_date', { ascending: false }).limit(4),
      supabase.from('documents').select('id, title, file_name, created_at, status').is('deleted_at', null).eq('is_current', true).order('created_at', { ascending: false }).limit(4),
    ])
    return {
      donations: (d.data ?? []) as Donation[],
      meetings: (m.data ?? []) as Meeting[],
      activities: (a.data ?? []) as OutreachActivity[],
      documents: (docs.data ?? []) as DocumentRow[],
    }
  }, [])

  const s = stats.data
  const fin = s?.finance_period
  const all = s?.finance_all_time
  const today = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Windhoek' }).format(new Date())
  const firstName = isShared ? 'Committee' : (profile?.full_name || '').split(' ')[0] || 'there'
  const periodLabel = { month: 'this month', quarter: 'this quarter', year: 'this year' }[period]

  const actions: { to: string; label: string; icon: ReactNode; cap: Capability }[] = [
    { to: '/donations/new', label: 'Add donation', icon: <HandHeart className="size-4" />, cap: 'donation.submit' },
    { to: '/donations/new?photos=1', label: 'Upload photographs', icon: <Camera className="size-4" />, cap: 'donation.submit' },
    { to: '/finance?new=contribution', label: 'Record contribution', icon: <ArrowDownRight className="size-4" />, cap: 'finance.write' },
    { to: '/finance?new=expenditure', label: 'Record expenditure', icon: <ArrowUpRight className="size-4" />, cap: 'finance.write' },
    { to: '/meetings?new=1', label: 'Schedule meeting', icon: <CalendarPlus className="size-4" />, cap: 'meeting.manage' },
    { to: '/outreach/new', label: 'Add outreach activity', icon: <PlusCircle className="size-4" />, cap: 'outreach.submit' },
    { to: '/documents?upload=1', label: 'Upload document', icon: <FilePlus className="size-4" />, cap: 'document.upload' },
    { to: '/reports?new=1', label: 'Generate report', icon: <PieChart className="size-4" />, cap: 'report.generate' },
  ]
  const pendingTotal = (s?.pending_donations ?? 0) + (s?.pending_financial ?? 0) + (s?.pending_activities ?? 0) + (s?.pending_documents ?? 0)
  const canReview = can('donation.review') || can('donation.verify_financial') || can('outreach.review')

  return (
    <div className="relative min-h-[calc(100vh-4.5rem)] isolate">
      {wallpaper && <WallpaperLayer w={wallpaper} />}
      <main className="relative z-10 mx-auto max-w-7xl px-3 sm:px-5 py-6 sm:py-8 space-y-5">
        {/* Welcome */}
        <Card className="p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-accent">{general.church_name} · {general.repository_name}</p>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight mt-1">Welcome, {firstName}</h1>
              <p className="text-sm text-navy-500 dark:text-navy-300 mt-1">{today}. Here is the current state of the outreach programme.</p>
            </div>
            <Tabs value={period} onChange={setPeriod} tabs={[{ value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }, { value: 'year', label: 'Year' }]} />
          </div>
        </Card>

        <ErrorBox error={stats.error} />
        {stats.loading && !s ? <Spinner /> : s && (
          <>
            {/* Summary cards */}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
              {s.finance_visible && all ? (
                <>
                  <StatCard label="Total contributions" value={money(all.total_contributions)} icon={<ArrowDownRight className="size-4" />} tone="green" hint={`${money(fin?.total_contributions)} ${periodLabel}`} />
                  <StatCard label="Total expenditure" value={money(all.total_expenditure)} icon={<ArrowUpRight className="size-4" />} tone="gold" hint={`${money(fin?.total_expenditure)} ${periodLabel}`} />
                  <StatCard label="Available balance" value={money(all.balance)} icon={<Scale className="size-4" />} tone="navy" hint="Verified transactions only" />
                </>
              ) : (
                <Card className="col-span-2 md:col-span-3 p-5 text-sm text-navy-500 flex items-center gap-2"><Wallet className="size-4" />Financial figures are not shared with this account.</Card>
              )}
              <StatCard label="Total donations" value={s.donations_total} icon={<HandHeart className="size-4" />} tone="gold" hint={`Goods valued ~${money(s.donations_non_financial_value)}`} />
              <StatCard label="Pending submissions" value={pendingTotal} icon={<ClipboardCheck className="size-4" />} tone={pendingTotal ? 'red' : 'navy'} hint="Awaiting verification" />
              <StatCard label="Upcoming meetings" value={s.upcoming_meetings} icon={<CalendarDays className="size-4" />} tone="navy" />
            </div>

            <div className="grid lg:grid-cols-3 gap-5">
              {/* Live photo gallery */}
              <Card className="lg:col-span-2">
                <LivePhotoGallery />
              </Card>

              {/* Meetings */}
              <Card>
                <CardHeader title="Upcoming meetings" icon={<CalendarDays className="size-4" />} action={<Link to="/meetings" className="text-xs text-accent hover:underline">Calendar</Link>} />
                <div className="px-3 pb-4">
                  {recent.data?.meetings.length ? recent.data.meetings.map((m) => (
                    <Link key={m.id} to={`/meetings/${m.id}`} className="flex gap-3 rounded-xl px-2 py-2 hover:bg-navy-900/5 dark:hover:bg-white/5">
                      <div className="w-12 shrink-0 text-center rounded-xl bg-accent/10 py-1">
                        <p className="text-[10px] uppercase text-accent font-semibold">{fmtDate(m.starts_at, { month: 'short' })}</p>
                        <p className="text-lg font-semibold leading-none">{fmtDate(m.starts_at, { day: 'numeric' })}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{m.title}</p>
                        <p className="text-xs text-navy-500 dark:text-navy-300 truncate">{fmtTime(m.starts_at)} · {m.location || 'Location to be confirmed'}</p>
                        {m.status === 'rescheduled' && <StatusBadge status="rescheduled" className="mt-1" />}
                      </div>
                    </Link>
                  )) : <EmptyState title="No meetings scheduled" />}
                </div>
              </Card>
            </div>

            <div className="grid lg:grid-cols-3 gap-5">
              {/* Approval centre */}
              {canReview && (
                <Card>
                  <CardHeader title="Approval centre" icon={<AlertCircle className="size-4" />} action={<Link to="/approvals" className="text-xs text-accent hover:underline">Review</Link>} />
                  <div className="px-5 pb-5 space-y-2 text-sm">
                    {[
                      ['Donation submissions', s.pending_donations, can('donation.review') || can('donation.verify_financial')],
                      ['Financial verification', s.pending_financial ?? 0, can('finance.write')],
                      ['Outreach activities', s.pending_activities, can('outreach.review')],
                      ['Documents', s.pending_documents, can('document.manage')],
                    ].filter((r) => r[2]).map(([label, n]) => (
                      <Link key={String(label)} to="/approvals" className="flex items-center justify-between rounded-xl px-3 py-2 bg-navy-900/[0.03] dark:bg-white/5 hover:bg-navy-900/5">
                        <span>{label}</span>
                        <span className={cx('tabular-nums font-semibold', Number(n) > 0 && 'text-amber-700 dark:text-amber-300')}>{String(n)}</span>
                      </Link>
                    ))}
                  </div>
                </Card>
              )}

              {/* Recent donations */}
              <Card className={canReview ? '' : 'lg:col-span-2'}>
                <CardHeader title="Recent donations" icon={<HandHeart className="size-4" />} action={<Link to="/donations" className="text-xs text-accent hover:underline">All</Link>} />
                <div className="px-3 pb-4">
                  {recent.data?.donations.length ? recent.data.donations.map((d) => (
                    <Link key={d.id} to={`/donations/${d.id}`} className="flex items-center justify-between gap-2 rounded-xl px-2 py-2 hover:bg-navy-900/5 dark:hover:bg-white/5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{d.title}</p>
                        <p className="text-xs text-navy-500 dark:text-navy-300">{d.donor_is_anonymous ? 'Anonymous' : d.donor_name || '—'} · {fmtDateTime(d.created_at)}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm tabular-nums">{d.kind === 'financial' ? money(d.amount) : d.estimated_value ? `~${money(d.estimated_value)}` : 'Goods'}</p>
                        <StatusBadge status={d.status} />
                      </div>
                    </Link>
                  )) : <EmptyState title="No donations recorded yet" />}
                </div>
              </Card>

              {/* Quick actions */}
              <Card>
                <CardHeader title="Quick actions" />
                <div className="px-4 pb-5 grid grid-cols-2 gap-2">
                  {actions.filter((a) => can(a.cap)).map((a) => (
                    <Link key={a.to} to={a.to} className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm bg-navy-900/[0.03] dark:bg-white/5 hover:bg-accent hover:text-accent-fg transition-colors">
                      {a.icon}<span className="truncate">{a.label}</span>
                    </Link>
                  ))}
                </div>
              </Card>
            </div>

            <div className="grid lg:grid-cols-2 gap-5">
              <Card>
                <CardHeader title="Recent outreach activities" icon={<Users className="size-4" />} action={<Link to="/outreach" className="text-xs text-accent hover:underline">Timeline</Link>} />
                <div className="px-3 pb-4">
                  {recent.data?.activities.length ? recent.data.activities.map((a) => (
                    <Link key={a.id} to={`/outreach/${a.id}`} className="flex items-center justify-between gap-2 rounded-xl px-2 py-2 hover:bg-navy-900/5 dark:hover:bg-white/5">
                      <div className="min-w-0"><p className="text-sm font-medium truncate">{a.name}</p><p className="text-xs text-navy-500 dark:text-navy-300">{fmtDate(a.activity_date)} · {a.location || '—'}</p></div>
                      <StatusBadge status={a.status} />
                    </Link>
                  )) : <EmptyState title="No activities recorded yet" />}
                </div>
              </Card>
              <Card>
                <CardHeader title="Recent documents" icon={<FileText className="size-4" />} action={<Link to="/documents" className="text-xs text-accent hover:underline">Repository</Link>} />
                <div className="px-3 pb-4">
                  {recent.data?.documents.length ? recent.data.documents.map((d) => (
                    <Link key={d.id} to="/documents" className="flex items-center justify-between gap-2 rounded-xl px-2 py-2 hover:bg-navy-900/5 dark:hover:bg-white/5">
                      <div className="min-w-0"><p className="text-sm font-medium truncate">{d.title}</p><p className="text-xs text-navy-500 dark:text-navy-300">{fmtDateTime(d.created_at)}</p></div>
                      {d.status !== 'approved' && <StatusBadge status={d.status} />}
                    </Link>
                  )) : <EmptyState title="No documents uploaded yet" />}
                </div>
              </Card>
            </div>
          </>
        )}
      </main>
    </div>
  )
}
