import { useEffect, useState } from 'react'
import { useTheme } from '../hooks/useTheme'
import { supabase } from '../lib/supabase'
import { signedUrl } from '../storage/files'
import type { Wallpaper } from '../types/db'

export interface WallpaperView {
  url: string | null
  mobileUrl: string | null
  position_x: number
  position_y: number
  brightness: number
  overlay_light: number
  overlay_dark: number
  blur_px: number
}

/** Pure presentational layer — also used by the admin preview. */
export function WallpaperLayer({ w, fixed = true, forceTheme }: { w: WallpaperView; fixed?: boolean; forceTheme?: 'light' | 'dark' }) {
  const { resolved } = useTheme()
  const theme = forceTheme ?? resolved
  if (!w.url) return null
  const overlay = theme === 'dark' ? `rgba(7,13,26,${w.overlay_dark / 100})` : `rgba(247,246,242,${w.overlay_light / 100})`
  return (
    <div aria-hidden className={`${fixed ? 'fixed' : 'absolute'} inset-0 -z-0 overflow-hidden pointer-events-none`}>
      <picture>
        {w.mobileUrl && <source media="(max-width: 767px)" srcSet={w.mobileUrl} />}
        <img src={w.url} alt="" className="w-full h-full object-cover"
          style={{ objectPosition: `${w.position_x}% ${w.position_y}%`, filter: `brightness(${w.brightness}%) blur(${w.blur_px}px)`, transform: w.blur_px ? 'scale(1.04)' : undefined }} />
      </picture>
      <div className="absolute inset-0" style={{ background: overlay }} />
    </div>
  )
}

/** Loads the globally published wallpaper (if any). Shown only on the dashboard. */
export function usePublishedWallpaper(): WallpaperView | null {
  const [view, setView] = useState<WallpaperView | null>(null)
  useEffect(() => {
    let live = true
    const load = async () => {
      const { data } = await supabase.from('dashboard_wallpapers').select('*').eq('is_published', true).is('deleted_at', null).maybeSingle()
      const w = data as Wallpaper | null
      if (!w) { if (live) setView(null); return }
      const [url, mobileUrl] = await Promise.all([signedUrl('wallpapers', w.storage_path), w.mobile_path ? signedUrl('wallpapers', w.mobile_path) : Promise.resolve(null)])
      if (live) setView({ url, mobileUrl, ...w })
    }
    void load()
    // Pick up a newly published wallpaper without a reload.
    const ch = supabase.channel('wallpaper')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dashboard_wallpapers' }, () => void load())
      .subscribe()
    return () => { live = false; void supabase.removeChannel(ch) }
  }, [])
  return view
}
