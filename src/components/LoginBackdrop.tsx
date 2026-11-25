import { useEffect, useState } from 'react'
import { useSettings } from '../hooks/useSettings'
import { useTheme } from '../hooks/useTheme'
import { supabase } from '../lib/supabase'
import { publicUrl } from '../storage/files'
import type { LoginWallpaper } from '../types/db'

export interface LoginSlide extends Pick<LoginWallpaper, 'id' | 'position_x' | 'position_y' | 'brightness' | 'overlay_light' | 'overlay_dark'> {
  url: string
  mobileUrl: string | null
}

export const toSlide = (w: LoginWallpaper): LoginSlide => ({
  id: w.id, position_x: w.position_x, position_y: w.position_y, brightness: w.brightness,
  overlay_light: w.overlay_light, overlay_dark: w.overlay_dark,
  url: publicUrl('login-wallpapers', w.storage_path),
  mobileUrl: w.mobile_path ? publicUrl('login-wallpapers', w.mobile_path) : null,
})

/** Active login wallpapers, in the order the administrator set. */
export function useLoginWallpapers(): LoginSlide[] {
  const [slides, setSlides] = useState<LoginSlide[]>([])
  useEffect(() => {
    let live = true
    void supabase.from('login_wallpapers').select('*').eq('is_active', true).is('deleted_at', null)
      .order('sort_order').order('created_at')
      .then(({ data }) => { if (live) setSlides(((data ?? []) as LoginWallpaper[]).map(toSlide)) })
    return () => { live = false }
  }, [])
  return slides
}

export function useLoginRotation(): { intervalSeconds: number; enabled: boolean } {
  const cfg = useSettings().get<{ interval_seconds?: number; enabled?: boolean }>('login.wallpapers')
  return { intervalSeconds: Math.min(120, Math.max(3, Number(cfg?.interval_seconds ?? 8))), enabled: cfg?.enabled !== false }
}

function SlideLayer({ s, theme, fadeIn }: { s: LoginSlide; theme: 'light' | 'dark'; fadeIn: boolean }) {
  return (
    <div className={`absolute inset-0 ${fadeIn ? 'login-fade-in' : ''}`}>
      <picture>
        {s.mobileUrl && <source media="(max-width: 767px)" srcSet={s.mobileUrl} />}
        <img src={s.url} alt="" className="w-full h-full object-cover"
          style={{ objectPosition: `${s.position_x}% ${s.position_y}%`, filter: `brightness(${s.brightness}%)` }} />
      </picture>
      <div className="absolute inset-0" style={{ background: theme === 'dark' ? `rgba(7,13,26,${s.overlay_dark / 100})` : `rgba(247,246,242,${s.overlay_light / 100})` }} />
    </div>
  )
}

/** Cross-fading background slideshow. `fixed` covers the viewport; otherwise it fills its parent (previews). */
export function LoginBackdrop({ slides, intervalSeconds, fixed = true, forceTheme }: { slides: LoginSlide[]; intervalSeconds: number; fixed?: boolean; forceTheme?: 'light' | 'dark' }) {
  const { resolved } = useTheme()
  const theme = forceTheme ?? resolved
  const [{ index, prev }, setPos] = useState<{ index: number; prev: number | null }>({ index: 0, prev: null })
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  useEffect(() => { setPos({ index: 0, prev: null }) }, [slides])
  useEffect(() => {
    if (slides.length < 2 || reduce) return
    const t = setInterval(() => setPos(({ index: i }) => ({ index: (i + 1) % slides.length, prev: i })), intervalSeconds * 1000)
    return () => clearInterval(t)
  }, [slides, intervalSeconds, reduce])

  // Warm the cache for the next image so it is ready when its turn comes.
  useEffect(() => {
    if (slides.length < 2) return
    const n = slides[(index + 1) % slides.length]
    const img = new Image()
    img.src = window.matchMedia('(max-width: 767px)').matches && n.mobileUrl ? n.mobileUrl : n.url
  }, [index, slides])

  const cur = slides[Math.min(index, slides.length - 1)]
  if (!cur) return null
  const before = prev !== null ? slides[prev] : null
  return (
    <div aria-hidden className={`${fixed ? 'fixed' : 'absolute'} inset-0 overflow-hidden pointer-events-none`}>
      {before && before.id !== cur.id && <SlideLayer key={`p-${before.id}`} s={before} theme={theme} fadeIn={false} />}
      <SlideLayer key={`c-${cur.id}-${index}`} s={cur} theme={theme} fadeIn={prev !== null} />
    </div>
  )
}
