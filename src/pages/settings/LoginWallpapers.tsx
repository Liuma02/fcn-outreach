import { ArrowDown, ArrowUp, Eye, EyeOff, LogIn, Monitor, Save, Smartphone, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { LoginBackdrop, toSlide } from '../../components/LoginBackdrop'
import { Badge, Button, Card, CardHeader, Checkbox, cx, EmptyState, ErrorBox, Field, FilePicker, Input, Notice, Spinner, Tabs, useToast } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { useSettings } from '../../hooks/useSettings'
import { bytes, fmtDateTime } from '../../lib/format'
import { must, supabase } from '../../lib/supabase'
import { imageSize, imageVariant, publicUrl, uploadFile } from '../../storage/files'
import type { LoginWallpaper } from '../../types/db'
import { Slider } from './Wallpaper'

const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_MB = 12
const KEY = 'login.wallpapers'

/** Mock of the sign-in screen over the rotating wallpapers. */
function LoginPreview({ rows, interval, device, theme }: { rows: LoginWallpaper[]; interval: number; device: 'desktop' | 'mobile'; theme: 'light' | 'dark' }) {
  const slides = useMemo(() => rows.map(toSlide).map((s) => (device === 'mobile' ? { ...s, url: s.mobileUrl ?? s.url, mobileUrl: null } : { ...s, mobileUrl: null })), [rows, device])
  return (
    <div className={cx('mx-auto rounded-2xl overflow-hidden border border-navy-900/10 dark:border-white/10 relative isolate grid place-items-center', theme === 'dark' ? 'bg-navy-950 dark' : 'bg-soft',
      device === 'desktop' ? 'aspect-video w-full' : 'w-[220px] aspect-[9/19]')}>
      <LoginBackdrop slides={slides} intervalSeconds={interval} fixed={false} forceTheme={theme} />
      <div className="relative z-10 w-1/2 min-w-[150px] max-w-[240px] space-y-2">
        <div className="glass rounded-xl h-10" />
        <div className="glass-strong rounded-xl p-3 space-y-1.5">
          <div className="h-2 w-1/2 rounded bg-navy-900/20 dark:bg-white/30" />
          <div className="h-4 rounded bg-white/70 dark:bg-white/10" />
          <div className="h-4 rounded bg-white/70 dark:bg-white/10" />
          <div className="h-4 rounded bg-accent" />
        </div>
      </div>
    </div>
  )
}

export default function LoginWallpaperSettings() {
  const toast = useToast()
  const settings = useSettings()
  const cfg = settings.get<{ interval_seconds?: number; enabled?: boolean }>(KEY)
  const [interval, setIntervalSec] = useState(8)
  const [enabled, setEnabled] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [edit, setEdit] = useState<LoginWallpaper | null>(null)
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop')
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => { setIntervalSec(Number(cfg?.interval_seconds ?? 8)); setEnabled(cfg?.enabled !== false) }, [cfg?.interval_seconds, cfg?.enabled])

  const list = useAsync(async () => must(await supabase.from('login_wallpapers').select('*').is('deleted_at', null).order('sort_order').order('created_at')) as LoginWallpaper[], [])
  const rows = list.data ?? []
  useEffect(() => {
    const sel = rows.find((r) => r.id === selectedId) ?? rows[0] ?? null
    setSelectedId(sel?.id ?? null)
    setEdit(sel)
  }, [list.data, selectedId]) // eslint-disable-line react-hooks/exhaustive-deps

  // The preview shows the active images, with unsaved slider changes applied to the selected one.
  const previewRows = rows.filter((r) => r.is_active).map((r) => (edit && r.id === edit.id ? edit : r))

  async function onUpload(files: File[]) {
    setErr(null)
    for (const f of files) {
      if (!TYPES.includes(f.type)) return setErr(`${f.name}: use a JPG, JPEG, PNG or WEBP image.`)
      if (f.size > MAX_MB * 1024 * 1024) return setErr(`${f.name} is larger than ${MAX_MB} MB.`)
    }
    setBusy('upload')
    const warnings: string[] = []
    try {
      let order = rows.reduce((m, r) => Math.max(m, r.sort_order), -1)
      for (const file of files) {
        const dim = await imageSize(file)
        if (!dim) throw new Error(`${file.name} could not be read as an image.`)
        if (dim.width < 1920 || dim.height < 1080) warnings.push(`${file.name} (${dim.width}×${dim.height})`)
        const desktop = await imageVariant(file, 2560, 0.88)
        const mobile = await imageVariant(file, 1080, 0.82)
        const base = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`
        const p1 = await uploadFile('login-wallpapers', `${base}/desktop.webp`, desktop.file)
        const p2 = await uploadFile('login-wallpapers', `${base}/mobile.webp`, mobile.file)
        order += 1
        must(await supabase.from('login_wallpapers').insert({ storage_path: p1, mobile_path: p2, file_name: file.name, width: desktop.width, height: desktop.height, size_bytes: desktop.file.size, sort_order: order }).select('id').single())
      }
      toast(`${files.length === 1 ? 'Wallpaper' : `${files.length} wallpapers`} added to the login page.` + (warnings.length ? ` Below the recommended 1920×1080 and may look soft: ${warnings.join(', ')}.` : ''))
      await list.reload()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(null) }
  }

  async function move(id: string, dir: -1 | 1) {
    const i = rows.findIndex((r) => r.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= rows.length) return
    const next = [...rows]
    ;[next[i], next[j]] = [next[j], next[i]]
    setBusy(`move-${id}`)
    try {
      for (const [k, r] of next.entries()) {
        if (r.sort_order !== k) must(await supabase.from('login_wallpapers').update({ sort_order: k }).eq('id', r.id).select('id').single())
      }
      await list.reload()
    } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(null) }
  }

  async function setActive(r: LoginWallpaper, active: boolean) {
    setBusy(`active-${r.id}`)
    try {
      must(await supabase.from('login_wallpapers').update({ is_active: active }).eq('id', r.id).select('id').single())
      toast(active ? 'Shown on the login page' : 'Hidden from the login page')
      await list.reload()
    } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(null) }
  }

  async function remove(r: LoginWallpaper) {
    if (!window.confirm(`Remove "${r.file_name}" from the login page? The image file is deleted.`)) return
    setBusy(`remove-${r.id}`)
    try {
      must(await supabase.from('login_wallpapers').update({ deleted_at: new Date().toISOString(), is_active: false }).eq('id', r.id).select('id').single())
      // The bucket is public, so delete the files too: a removed image must stop being reachable by its URL.
      const { error } = await supabase.storage.from('login-wallpapers').remove([r.storage_path, ...(r.mobile_path ? [r.mobile_path] : [])])
      if (error) toast(`Removed from the login page, but the file could not be deleted: ${error.message}`, 'err')
      else toast('Wallpaper removed')
      await list.reload()
    } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(null) }
  }

  async function saveAdjustments() {
    if (!edit) return
    setBusy('adjust')
    try {
      const { position_x, position_y, brightness, overlay_light, overlay_dark } = edit
      must(await supabase.from('login_wallpapers').update({ position_x, position_y, brightness, overlay_light, overlay_dark }).eq('id', edit.id).select('id').single())
      toast('Adjustments saved')
      await list.reload()
    } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(null) }
  }

  async function saveRotation() {
    const secs = Math.round(Number(interval))
    if (!Number.isFinite(secs) || secs < 3 || secs > 120) return toast('Choose between 3 and 120 seconds.', 'err')
    setBusy('rotation')
    try {
      await settings.save(KEY, { interval_seconds: secs, enabled })
      toast(enabled ? `Images change every ${secs} seconds` : 'Login wallpapers turned off')
    } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(null) }
  }

  const activeCount = rows.filter((r) => r.is_active).length

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Login page wallpapers" subtitle="Images that change in turn behind the sign-in page." icon={<LogIn className="size-4" />} />
        <div className="px-5 pb-5 space-y-3">
          <Notice>
            These images are <b>public</b>: anyone who opens the login page can see them, without signing in. Don't upload photos of identifiable people without their consent, or anything private.
            Recommended: <b>1920 × 1080 px</b> or larger · JPG, PNG or WEBP · up to {MAX_MB} MB each. You can pick several at once.
          </Notice>
          {busy === 'upload' ? <Spinner label="Optimising and uploading…" /> : <FilePicker accept={TYPES.join(',')} multiple onFiles={onUpload} label="Add photographs" hint="From your computer or phone" />}
          <ErrorBox error={err} />
        </div>
      </Card>

      <Card>
        <CardHeader title="Rotation" subtitle={`${activeCount} image${activeCount === 1 ? '' : 's'} shown on the login page`} />
        <div className="px-5 pb-5 flex flex-wrap items-end gap-4">
          <Field label="Seconds per image" hint="3 to 120"><Input type="number" min={3} max={120} value={interval} onChange={(e) => setIntervalSec(Number(e.target.value))} className="w-28" /></Field>
          <div className="pb-2"><Checkbox label="Show wallpapers on the login page" checked={enabled} onChange={setEnabled} /></div>
          <Button variant="primary" icon={<Save className="size-4" />} loading={busy === 'rotation'} onClick={saveRotation}>Save</Button>
        </div>
      </Card>

      {list.loading ? <Spinner /> : list.error ? <ErrorBox error={list.error} /> : !rows.length ? (
        <Card><EmptyState icon={<LogIn className="size-8" />} title="No login wallpapers yet" body="Until you add some, the login page keeps its plain background." /></Card>
      ) : (
        <>
          <Card>
            <CardHeader title="Images, in display order" />
            <ul className="px-3 pb-4 space-y-1">
              {rows.map((r, i) => (
                <li key={r.id} className={cx('flex items-center gap-3 rounded-xl px-2 py-2', selectedId === r.id ? 'bg-accent/10' : 'hover:bg-navy-900/5 dark:hover:bg-white/5')}>
                  <button type="button" onClick={() => setSelectedId(r.id)} className="flex items-center gap-3 min-w-0 flex-1 text-left" aria-label={`Adjust ${r.file_name}`}>
                    <img src={publicUrl('login-wallpapers', r.mobile_path ?? r.storage_path)} alt="" loading="lazy" className={cx('w-24 aspect-video rounded-lg object-cover shrink-0', !r.is_active && 'opacity-40 grayscale')} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium truncate">{i + 1}. {r.file_name}</span>
                      <span className="block text-xs text-navy-500">{r.width}×{r.height}px · {bytes(r.size_bytes)} · added {fmtDateTime(r.created_at)}</span>
                      {!r.is_active && <Badge className="mt-1">Hidden</Badge>}
                    </span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="sm" variant="ghost" aria-label="Move up" disabled={i === 0 || !!busy} onClick={() => move(r.id, -1)} icon={<ArrowUp className="size-4" />} />
                    <Button size="sm" variant="ghost" aria-label="Move down" disabled={i === rows.length - 1 || !!busy} onClick={() => move(r.id, 1)} icon={<ArrowDown className="size-4" />} />
                    <Button size="sm" variant="ghost" aria-label={r.is_active ? 'Hide from login page' : 'Show on login page'} loading={busy === `active-${r.id}`} onClick={() => setActive(r, !r.is_active)}
                      icon={r.is_active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}>{r.is_active ? 'Hide' : 'Show'}</Button>
                    <Button size="sm" variant="ghost" className="text-red-600" aria-label="Remove" loading={busy === `remove-${r.id}`} onClick={() => remove(r)} icon={<Trash2 className="size-4" />} />
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <div className="grid xl:grid-cols-[1fr_300px] gap-5">
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap justify-between gap-2">
                <Tabs value={device} onChange={setDevice} tabs={[{ value: 'desktop', label: 'Desktop', icon: <Monitor className="size-3.5" /> }, { value: 'mobile', label: 'Mobile', icon: <Smartphone className="size-3.5" /> }]} />
                <Tabs value={theme} onChange={setTheme} tabs={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
              </div>
              {previewRows.length
                ? <LoginPreview rows={previewRows} interval={Math.min(120, Math.max(3, interval || 8))} device={device} theme={theme} />
                : <EmptyState title="All images are hidden" body="Show at least one image to see the preview." />}
              <p className="text-xs text-navy-500">Preview of the login page, changing images at the rotation speed above.</p>
            </Card>
            {edit && (
              <Card className="p-4 space-y-4">
                <div>
                  <h3 className="font-semibold text-sm">Adjust selected image</h3>
                  <p className="text-xs text-navy-500 truncate">{edit.file_name}</p>
                </div>
                <img src={publicUrl('login-wallpapers', edit.mobile_path ?? edit.storage_path)} alt="" className="w-full aspect-video rounded-lg object-cover" />
                <Slider label="Horizontal position" value={edit.position_x} min={0} max={100} suffix="%" onChange={(v) => setEdit({ ...edit, position_x: v })} />
                <Slider label="Vertical position" value={edit.position_y} min={0} max={100} suffix="%" onChange={(v) => setEdit({ ...edit, position_y: v })} />
                <Slider label="Brightness" value={edit.brightness} min={30} max={150} suffix="%" onChange={(v) => setEdit({ ...edit, brightness: v })} />
                <Slider label="Light-mode overlay" value={edit.overlay_light} min={0} max={95} suffix="%" onChange={(v) => setEdit({ ...edit, overlay_light: v })} />
                <Slider label="Dark-mode overlay" value={edit.overlay_dark} min={0} max={95} suffix="%" onChange={(v) => setEdit({ ...edit, overlay_dark: v })} />
                <Button variant="primary" className="w-full" icon={<Save className="size-4" />} loading={busy === 'adjust'} onClick={saveAdjustments}>Save adjustments</Button>
              </Card>
            )}
          </div>
        </>
      )}
    </div>
  )
}
