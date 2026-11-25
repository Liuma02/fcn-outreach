import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { useSettings } from './useSettings'

export type ThemeMode = 'light' | 'dark' | 'system'

interface ThemeState {
  /** user's own choice, null = follow the administrator's default */
  userTheme: ThemeMode | null
  userAccent: string | null
  effectiveTheme: ThemeMode
  resolved: 'light' | 'dark'
  accent: string
  setUserTheme: (t: ThemeMode | null) => Promise<void>
  setUserAccent: (c: string | null) => Promise<void>
}

const Ctx = createContext<ThemeState | null>(null)
const LS_KEY = 'fcn.prefs'

export const ACCENT_PRESETS = ['#B8964E', '#2F4D85', '#3E7C6B', '#8A4B6E', '#B5643C', '#5A6372']

function readableOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#0b1529' : '#ffffff'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const { appearance } = useSettings()
  const cached = (() => { try { return JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') } catch { return {} } })()
  const [userTheme, setTheme] = useState<ThemeMode | null>(cached.theme ?? null)
  const [userAccent, setAccent] = useState<string | null>(cached.accent ?? null)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const h = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', h)
    return () => mq.removeEventListener('change', h)
  }, [])

  // Load the signed-in user's saved preferences (persisted across devices).
  useEffect(() => {
    if (!session) return
    supabase.from('user_preferences').select('theme, accent_color').eq('user_id', session.user.id).maybeSingle().then(({ data }) => {
      if (data) {
        setTheme((data.theme as ThemeMode) ?? null)
        setAccent(data.accent_color ?? null)
      }
    })
  }, [session])

  const effectiveTheme: ThemeMode = userTheme ?? appearance.default_theme ?? 'system'
  const resolved: 'light' | 'dark' = effectiveTheme === 'system' ? (systemDark ? 'dark' : 'light') : effectiveTheme
  const accent = userAccent ?? appearance.accent_color ?? '#B8964E'

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', resolved === 'dark')
    root.style.setProperty('--accent', accent)
    root.style.setProperty('--accent-fg', readableOn(accent))
    localStorage.setItem(LS_KEY, JSON.stringify({ theme: userTheme, accent: userAccent }))
  }, [resolved, accent, userTheme, userAccent])

  const persist = useCallback(async (patch: { theme?: ThemeMode | null; accent_color?: string | null }) => {
    if (!session) return
    const { error } = await supabase.from('user_preferences').upsert({ user_id: session.user.id, ...patch })
    if (error) throw new Error(error.message)
  }, [session])

  const value = useMemo<ThemeState>(() => ({
    userTheme, userAccent, effectiveTheme, resolved, accent,
    setUserTheme: async (t) => { setTheme(t); await persist({ theme: t }) },
    setUserAccent: async (c) => { setAccent(c); await persist({ accent_color: c }) },
  }), [userTheme, userAccent, effectiveTheme, resolved, accent, persist])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useTheme() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useTheme must be used inside ThemeProvider')
  return v
}
