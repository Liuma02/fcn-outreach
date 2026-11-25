import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { Button, Card, CardHeader, cx, Notice, useToast } from '../../components/ui'
import { useSettings } from '../../hooks/useSettings'
import { ACCENT_PRESETS, useTheme, type ThemeMode } from '../../hooks/useTheme'

function ThemePicker({ value, onChange, allowInherit }: { value: ThemeMode | null; onChange: (v: ThemeMode | null) => void; allowInherit?: boolean }) {
  const opts: { v: ThemeMode | null; label: string; icon: React.ReactNode }[] = [
    ...(allowInherit ? [{ v: null, label: 'Church default', icon: <Check className="size-4" /> }] : []),
    { v: 'light', label: 'Light', icon: <Sun className="size-4" /> },
    { v: 'dark', label: 'Dark', icon: <Moon className="size-4" /> },
    { v: 'system', label: 'System', icon: <Monitor className="size-4" /> },
  ]
  return (
    <div className="flex flex-wrap gap-2">
      {opts.map((o) => (
        <button key={String(o.v)} onClick={() => onChange(o.v)} className={cx('flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm border transition', value === o.v ? 'border-accent bg-accent/10' : 'border-navy-900/10 dark:border-white/10 hover:border-accent/50')}>
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  )
}

function AccentPicker({ value, onChange, allowInherit }: { value: string | null; onChange: (v: string | null) => void; allowInherit?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {allowInherit && <button onClick={() => onChange(null)} className={cx('rounded-xl px-3 py-2 text-sm border', value === null ? 'border-accent bg-accent/10' : 'border-navy-900/10 dark:border-white/10')}>Church default</button>}
      {ACCENT_PRESETS.map((c) => (
        <button key={c} onClick={() => onChange(c)} aria-label={`Accent ${c}`} className={cx('size-9 rounded-full ring-offset-2 ring-offset-soft dark:ring-offset-navy-950 transition', value?.toLowerCase() === c.toLowerCase() && 'ring-2 ring-navy-800 dark:ring-white')} style={{ background: c }} />
      ))}
      <label className="flex items-center gap-2 text-xs text-navy-500 ml-2">Custom
        <input type="color" value={value ?? '#b8964e'} onChange={(e) => onChange(e.target.value)} className="size-9 rounded-lg border-0 bg-transparent cursor-pointer" />
      </label>
    </div>
  )
}

export default function AppearanceSettings() {
  const { can } = useAuth()
  const { appearance, save } = useSettings()
  const theme = useTheme()
  const toast = useToast()
  const [g, setG] = useState(appearance)
  useEffect(() => setG(appearance), [appearance])
  const persist = (p: Promise<void>) => p.then(() => toast('Preference saved'), (e) => toast(e.message, 'err'))

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="My display preferences" subtitle="Saved to your account and applied on every device. Does not change anyone else's view." />
        <div className="px-5 pb-5 space-y-5">
          <div><p className="text-xs font-medium text-navy-500 mb-2">Theme</p><ThemePicker allowInherit value={theme.userTheme} onChange={(v) => persist(theme.setUserTheme(v))} /></div>
          <div><p className="text-xs font-medium text-navy-500 mb-2">Accent colour (independent of light/dark)</p><AccentPicker allowInherit value={theme.userAccent} onChange={(v) => persist(theme.setUserAccent(v))} /></div>
          <p className="text-xs text-navy-500">Currently showing: {theme.resolved} mode, accent {theme.accent}.</p>
        </div>
      </Card>
      {can('settings.admin') ? (
        <Card>
          <CardHeader title="Church-wide defaults" subtitle="Used by everyone who has not chosen their own preference" />
          <div className="px-5 pb-5 space-y-5">
            <div><p className="text-xs font-medium text-navy-500 mb-2">Default theme</p><ThemePicker value={g.default_theme} onChange={(v) => setG({ ...g, default_theme: v ?? 'system' })} /></div>
            <div><p className="text-xs font-medium text-navy-500 mb-2">Default accent colour</p><AccentPicker value={g.accent_color} onChange={(v) => setG({ ...g, accent_color: v ?? '#B8964E' })} /></div>
            <div className="flex justify-end"><Button variant="primary" onClick={() => save('appearance', g).then(() => toast('Defaults published to all members'), (e) => toast(e.message, 'err'))}>Save defaults</Button></div>
          </div>
        </Card>
      ) : <Notice>Church-wide appearance defaults are managed by the Super Administrator.</Notice>}
    </div>
  )
}
