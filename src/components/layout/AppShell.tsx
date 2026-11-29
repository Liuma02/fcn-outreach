import {
  Bell, CalendarDays, ChevronDown, ClipboardCheck, FileText, HandHeart, LayoutDashboard, LogOut, MapPin, Menu, Moon,
  PieChart, Settings, Sun, Users, Wallet, X,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { ROLE_LABEL, type Capability } from '../../auth/permissions'
import { useSettings } from '../../hooks/useSettings'
import { useTheme } from '../../hooks/useTheme'
import { fmtDateTime } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { cx } from '../ui'

interface NavItem { to: string; label: string; icon: ReactNode; cap?: Capability; anyCap?: Capability[] }

const NAV: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: <LayoutDashboard className="size-4" /> },
  { to: '/donations', label: 'Donations', icon: <HandHeart className="size-4" /> },
  { to: '/finance', label: 'Finance', icon: <Wallet className="size-4" />, cap: 'finance.view_detail' },
  { to: '/meetings', label: 'Meetings', icon: <CalendarDays className="size-4" /> },
  { to: '/outreach', label: 'Outreach', icon: <Users className="size-4" /> },
  { to: '/documents', label: 'Documents', icon: <FileText className="size-4" /> },
  { to: '/directory', label: 'Directory', icon: <MapPin className="size-4" /> },
  { to: '/reports', label: 'Reports', icon: <PieChart className="size-4" /> },
  { to: '/approvals', label: 'Approvals', icon: <ClipboardCheck className="size-4" />, anyCap: ['donation.review', 'donation.verify_financial', 'outreach.review'] },
]

interface Notif { id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string; user_id: string | null }

function Notifications() {
  const { session } = useAuth()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<Notif[]>([])
  const nav = useNavigate()

  useEffect(() => {
    if (!session) return
    const load = () => supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(20)
      .then(({ data }) => setItems((data as Notif[]) ?? []))
    void load()
    const ch = supabase.channel('notif-' + session.user.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, () => void load())
      .subscribe()
    return () => { void supabase.removeChannel(ch) }
  }, [session])

  const unread = items.filter((n) => !n.read_at).length
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="relative rounded-full p-2 hover:bg-navy-900/5 dark:hover:bg-white/10" aria-label="Notifications">
        <Bell className="size-[18px]" />
        {unread > 0 && <span className="absolute top-1 right-1 size-2 rounded-full bg-accent" />}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 glass-strong rounded-2xl p-2 z-50 max-h-96 overflow-y-auto">
          <p className="px-2 py-1 text-xs font-semibold text-navy-500">Notifications</p>
          {items.length === 0 && <p className="px-2 py-4 text-sm text-navy-500">Nothing new.</p>}
          {items.map((n) => (
            <button key={n.id} className="w-full text-left rounded-xl px-2 py-2 hover:bg-navy-900/5 dark:hover:bg-white/10"
              onClick={async () => {
                if (n.user_id && !n.read_at) await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id)
                setOpen(false)
                if (n.link) nav(n.link)
              }}>
              <p className={cx('text-sm', !n.read_at && 'font-medium')}>{n.title}</p>
              {n.body && <p className="text-xs text-navy-500 dark:text-navy-300">{n.body}</p>}
              <p className="text-[10px] text-navy-400 mt-0.5">{fmtDateTime(n.created_at)}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function UserMenu() {
  const { profile, roles, signOut, can } = useAuth()
  const { resolved, setUserTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const nav = useNavigate()
  const initials = (profile?.full_name || profile?.email || '?').split(/\s+/).map((s) => s[0]).slice(0, 2).join('').toUpperCase()
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-full pl-1 pr-2 py-1 hover:bg-navy-900/5 dark:hover:bg-white/10">
        <span className="size-8 rounded-full bg-accent text-accent-fg grid place-items-center text-xs font-semibold">{initials}</span>
        <ChevronDown className="size-3.5 hidden sm:block" />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 glass-strong rounded-2xl p-2 z-50" onMouseLeave={() => setOpen(false)}>
          <div className="px-2 py-2">
            <p className="text-sm font-medium truncate">{profile?.full_name || profile?.email}</p>
            <p className="text-xs text-navy-500 dark:text-navy-300">{roles.map((r) => ROLE_LABEL[r]).join(', ') || 'No role assigned'}</p>
            {profile?.account_type === 'shared' && <p className="text-[11px] mt-1 text-amber-700 dark:text-amber-300">Shared committee login</p>}
          </div>
          <button className="w-full flex items-center gap-2 rounded-xl px-2 py-2 text-sm hover:bg-navy-900/5 dark:hover:bg-white/10"
            onClick={() => void setUserTheme(resolved === 'dark' ? 'light' : 'dark')}>
            {resolved === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />} {resolved === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
          <button className="w-full flex items-center gap-2 rounded-xl px-2 py-2 text-sm hover:bg-navy-900/5 dark:hover:bg-white/10"
            onClick={() => { setOpen(false); nav(can('settings.admin') ? '/settings' : '/settings/appearance') }}>
            <Settings className="size-4" /> {can('settings.admin') ? 'Settings' : 'My preferences'}
          </button>
          <button className="w-full flex items-center gap-2 rounded-xl px-2 py-2 text-sm text-red-600 hover:bg-red-500/10" onClick={() => void signOut()}>
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}

export function AppShell() {
  const { can } = useAuth()
  const { general, logoUrl } = useSettings()
  const [mobileOpen, setMobileOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setMobileOpen(false), [loc.pathname])
  const items = NAV.filter((i) => (!i.cap || can(i.cap)) && (!i.anyCap || i.anyCap.some(can)))

  return (
    <div className="min-h-screen app-bg">
      {/* Floating translucent navigation bar */}
      <header className="sticky top-0 z-40 px-3 sm:px-5 pt-3 no-print">
        <nav className="glass-strong mx-auto max-w-7xl rounded-2xl sm:rounded-full px-3 sm:px-4 h-14 flex items-center gap-2 transition-all">
          <Link to="/dashboard" className="flex items-center gap-2 shrink-0 pr-2">
            {logoUrl
              ? <img src={logoUrl} alt="" className="size-8 rounded-full object-cover" />
              : <span className="size-8 rounded-full bg-navy-800 text-gold-400 grid place-items-center text-xs font-bold">FCN</span>}
            <span className="hidden md:block leading-tight">
              <span className="block text-[13px] font-semibold">{general.short_name}</span>
              <span className="block max-w-[11rem] truncate text-[10px] text-navy-500 dark:text-navy-300" title={general.church_name}>{general.church_name}</span>
            </span>
          </Link>
          <div className="hidden xl:flex items-center gap-0.5 flex-1 min-w-0 justify-center">
            {items.map((i) => (
              <NavLink key={i.to} to={i.to}
                className={({ isActive }) => cx('relative inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[13px] transition-all',
                  isActive ? 'bg-accent text-accent-fg shadow-sm' : 'text-navy-700 dark:text-navy-100 hover:bg-navy-900/5 dark:hover:bg-white/10')}>
                {i.icon}{i.label}
              </NavLink>
            ))}
          </div>
          <div className="flex-1 xl:hidden" />
          <Notifications />
          <UserMenu />
          <button className="xl:hidden rounded-full p-2 hover:bg-navy-900/5 dark:hover:bg-white/10" onClick={() => setMobileOpen((o) => !o)} aria-label="Menu">
            {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </nav>
        {mobileOpen && (
          <div className="xl:hidden glass-strong mx-auto max-w-7xl rounded-2xl mt-2 p-2 grid grid-cols-2 gap-1">
            {items.map((i) => (
              <NavLink key={i.to} to={i.to}
                className={({ isActive }) => cx('flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm',
                  isActive ? 'bg-accent text-accent-fg' : 'hover:bg-navy-900/5 dark:hover:bg-white/10')}>
                {i.icon}{i.label}
              </NavLink>
            ))}
          </div>
        )}
      </header>
      <Outlet />
    </div>
  )
}

/** Standard page container (pages other than the dashboard). */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <main className={cx('mx-auto max-w-7xl px-3 sm:px-5 py-6 sm:py-8', className)}>{children}</main>
}
