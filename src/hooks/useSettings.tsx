import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { supabase, supabaseConfigured } from '../lib/supabase'
import type { AppearanceSettings, GeneralSettings } from '../types/db'

type SettingsMap = Record<string, any>

const DEFAULT_GENERAL: GeneralSettings = {
  church_name: 'First Church of our Lord Jesus Christ Namibia', repository_name: 'Outreach Repository', short_name: 'FCN Outreach',
  currency: 'NAD', currency_symbol: 'N$', timezone: 'Africa/Windhoek', contact_email: '', contact_phone: '', address: '', logo_path: null,
}
const DEFAULT_APPEARANCE: AppearanceSettings = { default_theme: 'system', accent_color: '#B8964E', nav_style: 'floating', glass_intensity: 'medium' }

interface SettingsState {
  loaded: boolean
  all: SettingsMap
  general: GeneralSettings
  appearance: AppearanceSettings
  get: <T = any>(key: string) => T | undefined
  save: (key: string, value: unknown) => Promise<void>
  reload: () => Promise<void>
  logoUrl: string | null
  limits: { photoMb: number; docMb: number; photosPerRecord: number }
}

const Ctx = createContext<SettingsState | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const [all, setAll] = useState<SettingsMap>({})
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async () => {
    if (!supabaseConfigured) { setLoaded(true); return }
    // RLS returns public keys to visitors, everything non-secret to members.
    const { data } = await supabase.from('system_settings').select('key, value')
    const map: SettingsMap = {}
    for (const r of data ?? []) map[r.key] = r.value
    setAll(map)
    setLoaded(true)
  }, [])

  useEffect(() => { void reload() }, [reload, session?.user.id])

  const value = useMemo<SettingsState>(() => {
    const general = { ...DEFAULT_GENERAL, ...(all.general ?? {}) }
    const logoUrl = general.logo_path ? supabase.storage.from('branding').getPublicUrl(general.logo_path).data.publicUrl : null
    return {
      loaded,
      all,
      general,
      appearance: { ...DEFAULT_APPEARANCE, ...(all.appearance ?? {}) },
      get: (k) => all[k],
      save: async (key, v) => {
        const { error } = await supabase.from('system_settings').update({ value: v, updated_by: session?.user.id }).eq('key', key).select('key').single()
        if (error) throw new Error(error.message)
        await reload()
      },
      reload,
      logoUrl,
      limits: {
        photoMb: Math.min(10, Number(all.repository?.max_photo_mb ?? 10)),
        docMb: Math.min(25, Number(all.repository?.max_document_mb ?? 25)),
        photosPerRecord: Number(all.repository?.max_photos_per_record ?? 12),
      },
    }
  }, [all, loaded, reload, session?.user.id])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSettings() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useSettings must be used inside SettingsProvider')
  return v
}
