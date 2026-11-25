import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { supabase, supabaseConfigured } from '../lib/supabase'
import type { Profile } from '../types/db'
import { capabilitiesFor, type AppRole, type Capability } from './permissions'

interface AuthState {
  loading: boolean
  session: Session | null
  profile: Profile | null
  roles: AppRole[]
  isShared: boolean
  can: (c: Capability) => boolean
  hasRole: (r: AppRole) => boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  refresh: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [roles, setRoles] = useState<AppRole[]>([])
  const [loading, setLoading] = useState(true)
  const [timeoutMin, setTimeoutMin] = useState<{ normal: number; shared: number }>({ normal: 60, shared: 30 })

  const loadUser = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null)
      setRoles([])
      return
    }
    const [p, r, sec] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('user_roles').select('role').eq('user_id', s.user.id),
      supabase.from('system_settings').select('value').eq('key', 'security').maybeSingle(),
    ])
    setProfile((p.data as Profile) ?? null)
    setRoles(((r.data ?? []) as { role: AppRole }[]).map((x) => x.role))
    const v = sec.data?.value as { session_timeout_minutes?: number; shared_session_timeout_minutes?: number } | undefined
    if (v) setTimeoutMin({ normal: v.session_timeout_minutes ?? 60, shared: v.shared_session_timeout_minutes ?? 30 })
  }, [])

  useEffect(() => {
    if (!supabaseConfigured) {
      setLoading(false)
      return
    }
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await loadUser(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      // defer DB calls out of the auth callback (supabase-js recommendation)
      setTimeout(() => void loadUser(s), 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadUser])

  // Idle-timeout sign-out (shorter for the shared committee account).
  const lastActive = useRef(Date.now())
  useEffect(() => {
    if (!session) return
    const bump = () => { lastActive.current = Date.now() }
    const events = ['mousemove', 'keydown', 'touchstart', 'scroll', 'click']
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }))
    const limit = (profile?.account_type === 'shared' ? timeoutMin.shared : timeoutMin.normal) * 60_000
    const t = window.setInterval(() => {
      if (limit > 0 && Date.now() - lastActive.current > limit) {
        void supabase.auth.signOut()
        sessionStorage.setItem('fcn.signout_reason', 'You were signed out after a period of inactivity.')
      }
    }, 30_000)
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump))
      window.clearInterval(t)
    }
  }, [session, profile?.account_type, timeoutMin])

  const value = useMemo<AuthState>(() => {
    const active = profile?.status === 'active'
    const caps = capabilitiesFor(active ? roles : [])
    return {
      loading,
      session,
      profile,
      roles: active ? roles : [],
      isShared: profile?.account_type === 'shared',
      can: (c) => caps.has(c),
      hasRole: (r) => active && roles.includes(r),
      signIn: async (email, password) => {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Incorrect email or password.' : error.message)
        lastActive.current = Date.now()
      },
      signOut: async () => {
        await supabase.auth.signOut()
      },
      refresh: () => loadUser(session),
    }
  }, [loading, session, profile, roles, loadUser])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth(): AuthState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth must be used inside AuthProvider')
  return v
}
