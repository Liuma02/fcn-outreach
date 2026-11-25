import { Eye, ImageIcon, Monitor, RotateCcw, Send, Smartphone, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { WallpaperLayer, type WallpaperView } from '../../components/DashboardWallpaper'
import { SignedImg } from '../../components/Media'
import { Badge, Button, Card, CardHeader, cx, EmptyState, ErrorBox, FilePicker, Notice, Spinner, Tabs, useToast } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { bytes, fmtDateTime, titleCase } from '../../lib/format'
import { must, supabase } from '../../lib/supabase'
import { profileNames } from '../../services/lookups'
import { imageSize, signedUrl, uploadFile } from '../../storage/files'
import type { Wallpaper } from '../../types/db'

const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_MB = 12

/** Re-encode to a given width (keeps aspect), high quality. */
async function variant(file: File, maxW: number, quality: number): Promise<{ file: File; width: number; height: number }> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxW / bmp.width)
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale)
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not process image'))), 'image/webp', quality))
  return { file: new File([blob], file.name.replace(/\.[^.]+$/, '') + `-${maxW}.webp`, { type: 'image/webp' }), width: w, height: h }
}

function Slider({ label, value, min, max, onChange, suffix = '' }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; suffix?: string }) {
  return (
    <label className="block">
      <span className="flex justify-between text-xs text-navy-500 mb-1"><span>{label}</span><span className="tabular-nums">{value}{suffix}</span></span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--color-accent)]" />
    </label>
  )
}

function Preview({ view, device, theme }: { view: WallpaperView; device: 'desktop' | 'mobile'; theme: 'light' | 'dark' }) {
  return (
    <div className={cx('mx-auto rounded-2xl overflow-hidden border border-navy-900/10 dark:border-white/10 relative isolate', theme === 'dark' ? 'bg-navy-950 dark' : 'bg-soft',
      device === 'desktop' ? 'aspect-video w-full' : 'w-[220px] aspect-[9/19]')}>
      <WallpaperLayer w={{ ...view, url: device === 'mobile' ? (view.mobileUrl ?? view.url) : view.url, mobileUrl: null }} fixed={false} forceTheme={theme} />
      {/* foreground mock: nav + cards stay separate from the wallpaper */}
      <div className="relative z-10 p-3 space-y-2 text-[8px]">
        <div className="glass-strong rounded-full h-5" />
        <div className="glass rounded-lg h-8" />
        <div className={cx('grid gap-1.5', device === 'desktop' ? 'grid-cols-6' : 'grid-cols-2')}>
          {Array.from({ length: device === 'desktop' ? 6 : 4 }).map((_, i) => <div key={i} className="glass rounded-md h-7" />)}
        </div>
        <div className={cx('grid gap-1.5', device === 'desktop' ? 'grid-cols-3' : 'grid-cols-1')}>
          <div className={cx('glass rounded-md h-16', device === 'desktop' && 'col-span-2')} /><div className="glass rounded-md h-16" />
        </div>
      </div>
    </div>
  )
}

export default function WallpaperSettings() {
  const toast = useToast()
  const [selected, setSelected] = useState<Wallpaper | null>(null)
  const [edit, setEdit] = useState<Wallpaper | null>(null)
  const [urls, setUrls] = useState<{ url: string | null; mobileUrl: string | null }>({ url: null, mobileUrl: null })
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop')
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const list = useAsync(async () => must(await supabase.from('dashboard_wallpapers').select('*').is('deleted_at', null).order('created_at', { ascending: false })) as Wallpaper[], [])
  const history = useAsync(async () => {
    const rows = must(await supabase.from('wallpaper_history').select('*').order('created_at', { ascending: false }).limit(30)) as { id: string; action: string; wallpaper_id: string | null; actor_id: string | null; created_at: string }[]
    return { rows, names: await profileNames(rows.map((r) => r.actor_id)) }
  }, [])

  useEffect(() => {
    if (!selected) return
    setEdit(selected)
    void Promise.all([signedUrl('wallpapers', selected.storage_path), selected.mobile_path ? signedUrl('wallpapers', selected.mobile_path) : Promise.resolve(null)])
      .then(([url, mobileUrl]) => setUrls({ url, mobileUrl }))
  }, [selected])
  useEffect(() => { if (!selected && list.data?.length) setSelected(list.data.find((w) => w.is_published) ?? list.data[0]) }, [list.data, selected])

  const reloadAll = async (keep?: string) => {
    await Promise.all([list.reload(), history.reload()])
    const fresh = (must(await supabase.from('dashboard_wallpapers').select('*').is('deleted_at', null)) as Wallpaper[])
    setSelected(fresh.find((w) => w.id === keep) ?? null)
  }

  async function onUpload(files: File[]) {
    const file = files[0]
    if (!file) return
    setErr(null)
    if (!TYPES.includes(file.type)) return setErr('Use a JPG, JPEG, PNG or WEBP image.')
    if (file.size > MAX_MB * 1024 * 1024) return setErr(`The image is larger than ${MAX_MB} MB.`)
    const dim = await imageSize(file)
    if (!dim) return setErr('That file could not be read as an image.')
    setBusy('upload')
    try {
      const desktop = await variant(file, 2560, 0.9)
      const mobile = await variant(file, 1080, 0.85)
      const base = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`
      const p1 = await uploadFile('wallpapers', `${base}/desktop.webp`, desktop.file)
      const p2 = await uploadFile('wallpapers', `${base}/mobile.webp`, mobile.file)
      const row = must(await supabase.from('dashboard_wallpapers').insert({ storage_path: p1, mobile_path: p2, file_name: file.name, mime_type: 'image/webp', width: desktop.width, height: desktop.height, size_bytes: desktop.file.size }).select('*').single()) as Wallpaper
      const warn = dim.width < 1920 || dim.height < 1080 ? ` Note: ${dim.width}×${dim.height} is below the recommended 1920×1080 and may look soft on large screens.` : ''
      toast('Wallpaper uploaded (not yet published).' + warn)
      await reloadAll(row.id)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(null) }
  }

  async function saveSettings(publish: boolean) {
    if (!edit) return
    setBusy(publish ? 'publish' : 'save')
    try {
      const { position_x, position_y, brightness, overlay_light, overlay_dark, blur_px } = edit
      must(await supabase.from('dashboard_wallpapers').update({ position_x, position_y, brightness, overlay_light, overlay_dark, blur_px }).eq('id', edit.id).select('id').single())
      if (publish) must(await supabase.rpc('wallpaper_publish', { p_id: edit.id }))
      toast(publish ? 'Published — all members now see this wallpaper on their dashboard' : 'Adjustments saved')
      await reloadAll(edit.id)
    } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(null) }
  }

  const view: WallpaperView | null = edit && urls.url ? { ...edit, ...urls } : null
  const published = list.data?.find((w) => w.is_published)

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Dashboard wallpaper" subtitle="Shown behind the dashboard only, for every member. Cards and navigation stay in front." icon={<ImageIcon className="size-4" />}
          action={published && <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} loading={busy === 'default'} onClick={async () => {
            setBusy('default'); try { must(await supabase.rpc('wallpaper_restore_default')); toast('Default background restored'); await reloadAll(edit?.id) } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(null) }
          }}>Restore default background</Button>} />
        <div className="px-5 pb-5 space-y-3">
          <Notice>Recommended: <b>1920 × 1080 px</b> (16:9) or larger · JPG, JPEG, PNG or WEBP · up to {MAX_MB} MB. Images are optimised automatically into desktop (2560 px) and mobile (1080 px) versions.</Notice>
          {busy === 'upload' ? <Spinner label="Optimising and uploading…" /> : <FilePicker accept={TYPES.join(',')} onFiles={onUpload} label="Upload a photograph" hint="From your computer or phone" />}
          <ErrorBox error={err} />
          <p className="text-sm">Currently published: {published ? <b>{published.file_name}</b> : <span className="text-navy-500">Default background</span>}</p>
        </div>
      </Card>

      {list.loading ? <Spinner /> : !list.data?.length ? <Card><EmptyState icon={<ImageIcon className="size-8" />} title="No wallpapers uploaded" /></Card> : (
        <>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {list.data.map((w) => (
              <button key={w.id} onClick={() => setSelected(w)} className={cx('relative shrink-0 w-40 aspect-video rounded-xl overflow-hidden ring-2', selected?.id === w.id ? 'ring-accent' : 'ring-transparent')}>
                <SignedImg bucket="wallpapers" path={w.mobile_path ?? w.storage_path} className="w-full h-full object-cover" />
                {w.is_published && <Badge className="absolute top-1 left-1 bg-emerald-600 text-white">Live</Badge>}
              </button>
            ))}
          </div>

          {edit && view && (
            <div className="grid xl:grid-cols-[1fr_300px] gap-5">
              <Card className="p-4 space-y-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <Tabs value={device} onChange={setDevice} tabs={[{ value: 'desktop', label: 'Desktop', icon: <Monitor className="size-3.5" /> }, { value: 'mobile', label: 'Mobile', icon: <Smartphone className="size-3.5" /> }]} />
                  <Tabs value={theme} onChange={setTheme} tabs={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
                </div>
                <Preview view={view} device={device} theme={theme} />
                <p className="text-xs text-navy-500 flex items-center gap-1"><Eye className="size-3.5" />Preview — {edit.width}×{edit.height}px · {bytes(edit.size_bytes)} · uploaded {fmtDateTime(edit.created_at)}</p>
              </Card>
              <Card className="p-4 space-y-4">
                <h3 className="font-semibold text-sm">Adjust</h3>
                <Slider label="Horizontal position" value={edit.position_x} min={0} max={100} suffix="%" onChange={(v) => setEdit({ ...edit, position_x: v })} />
                <Slider label="Vertical position" value={edit.position_y} min={0} max={100} suffix="%" onChange={(v) => setEdit({ ...edit, position_y: v })} />
                <Slider label="Brightness" value={edit.brightness} min={30} max={150} suffix="%" onChange={(v) => setEdit({ ...edit, brightness: v })} />
                <Slider label="Light-mode overlay" value={edit.overlay_light} min={0} max={95} suffix="%" onChange={(v) => setEdit({ ...edit, overlay_light: v })} />
                <Slider label="Dark-mode overlay" value={edit.overlay_dark} min={0} max={95} suffix="%" onChange={(v) => setEdit({ ...edit, overlay_dark: v })} />
                <Slider label="Soft blur" value={edit.blur_px} min={0} max={20} suffix="px" onChange={(v) => setEdit({ ...edit, blur_px: v })} />
                <div className="flex flex-col gap-2 pt-2">
                  <Button variant="primary" icon={<Send className="size-4" />} loading={busy === 'publish'} onClick={() => saveSettings(true)}>{edit.is_published ? 'Save & keep published' : 'Publish globally'}</Button>
                  <Button loading={busy === 'save'} onClick={() => saveSettings(false)}>Save adjustments</Button>
                  <Button variant="ghost" className="text-red-600" icon={<Trash2 className="size-4" />} loading={busy === 'remove'} onClick={async () => {
                    setBusy('remove')
                    try {
                      if (edit.is_published) must(await supabase.rpc('wallpaper_restore_default'))
                      must(await supabase.from('dashboard_wallpapers').update({ deleted_at: new Date().toISOString() }).eq('id', edit.id).select('id').single())
                      toast('Wallpaper removed'); setEdit(null); await reloadAll()
                    } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(null) }
                  }}>Remove wallpaper</Button>
                </div>
              </Card>
            </div>
          )}
        </>
      )}

      <Card>
        <CardHeader title="Wallpaper history" />
        <ul className="px-5 pb-5 text-sm divide-y divide-navy-900/5 dark:divide-white/5">
          {(history.data?.rows ?? []).map((h) => <li key={h.id} className="py-1.5 flex justify-between gap-2"><span>{titleCase(h.action)}</span><span className="text-xs text-navy-500">{h.actor_id ? history.data?.names[h.actor_id] : ''} · {fmtDateTime(h.created_at)}</span></li>)}
          {!history.data?.rows.length && <li className="text-navy-500 py-2">No changes yet.</li>}
        </ul>
      </Card>
    </div>
  )
}
