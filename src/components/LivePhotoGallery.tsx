import { Camera, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmtDate } from '../lib/format'
import { errorMessage, supabase } from '../lib/supabase'
import { useSignedUrl, type Bucket } from '../storage/files'
import { CardHeader, cx, EmptyState, ErrorBox, Spinner } from './ui'

interface Slide {
  id: string
  bucket: Bucket
  path: string
  caption: string | null
  title: string
  href: string
  source: 'Donation' | 'Outreach'
  created_at: string
}

const LIMIT = 24
const INTERVAL_MS = 6000

type DonRow = { id: string; storage_path: string; bucket: Bucket; caption: string | null; created_at: string; donation_id: string; donations: { title: string; status: string } | null }
type OutRow = { id: string; storage_path: string; caption: string | null; created_at: string; activity_id: string; outreach_activities: { name: string } | null }

async function loadSlides(): Promise<Slide[]> {
  const [d, o] = await Promise.all([
    supabase.from('donation_photos')
      .select('id, storage_path, bucket, caption, created_at, donation_id, donations!inner(title, status)')
      .is('deleted_at', null).neq('donations.status', 'rejected')
      .order('created_at', { ascending: false }).limit(LIMIT),
    supabase.from('outreach_activity_photos')
      .select('id, storage_path, caption, created_at, activity_id, outreach_activities!inner(name)')
      .is('deleted_at', null)
      .order('created_at', { ascending: false }).limit(LIMIT),
  ])
  if (d.error) throw d.error
  if (o.error) throw o.error
  const slides: Slide[] = [
    ...((d.data ?? []) as unknown as DonRow[]).map((p) => ({
      id: `d-${p.id}`, bucket: p.bucket, path: p.storage_path, caption: p.caption, created_at: p.created_at,
      title: p.donations?.title ?? 'Donation', href: `/donations/${p.donation_id}`, source: 'Donation' as const,
    })),
    ...((o.data ?? []) as unknown as OutRow[]).map((p) => ({
      id: `o-${p.id}`, bucket: 'outreach-media' as Bucket, path: p.storage_path, caption: p.caption, created_at: p.created_at,
      title: p.outreach_activities?.name ?? 'Outreach activity', href: `/outreach/${p.activity_id}`, source: 'Outreach' as const,
    })),
  ]
  return slides.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, LIMIT)
}

function SlideImage({ slide, active }: { slide: Slide; active: boolean }) {
  const url = useSignedUrl(slide.bucket, slide.path)
  return (
    <div className={cx('absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none', active ? 'opacity-100' : 'opacity-0 pointer-events-none')} aria-hidden={!active}>
      {url
        ? <img src={url} alt={slide.caption || slide.title} className="w-full h-full object-cover" />
        : <div className="w-full h-full bg-navy-900/5 dark:bg-white/5" />}
    </div>
  )
}

function Thumb({ slide, active, onClick }: { slide: Slide; active: boolean; onClick: () => void }) {
  const url = useSignedUrl(slide.bucket, slide.path)
  return (
    <button type="button" onClick={onClick} aria-label={`Show ${slide.title}`} aria-current={active}
      className={cx('shrink-0 size-12 rounded-lg overflow-hidden ring-2 transition', active ? 'ring-accent' : 'ring-transparent opacity-70 hover:opacity-100')}>
      {url ? <img src={url} alt="" loading="lazy" className="w-full h-full object-cover" /> : <div className="w-full h-full bg-navy-900/5 dark:bg-white/5" />}
    </button>
  )
}

/** Slideshow of the latest donation and outreach photographs, updated live as new ones are added. */
export function LivePhotoGallery() {
  const [slides, setSlides] = useState<Slide[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hover, setHover] = useState(false)
  const state = useRef<{ slides: Slide[] | null; index: number }>({ slides: null, index: 0 })
  state.current = { slides, index }

  useEffect(() => {
    let live = true
    const refresh = async () => {
      try {
        const next = await loadSlides()
        if (!live) return
        const { slides: prev, index: i } = state.current
        // A newly added photo is shown straight away; otherwise stay on the current one.
        let at = 0
        if (prev && next[0] && prev[0]?.id === next[0].id) {
          const curId = prev[Math.min(i, prev.length - 1)]?.id
          at = Math.max(0, next.findIndex((s) => s.id === curId))
        }
        setError(null)
        setSlides(next)
        setIndex(at)
      } catch (e) { if (live) setError(errorMessage(e)) }
    }
    void refresh()
    let t: ReturnType<typeof setTimeout> | undefined
    const later = () => { clearTimeout(t); t = setTimeout(() => void refresh(), 400) }
    const ch = supabase.channel('dashboard-photos')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'donation_photos' }, later)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'outreach_activity_photos' }, later)
      .subscribe()
    return () => { live = false; clearTimeout(t); void supabase.removeChannel(ch) }
  }, [])

  const count = slides?.length ?? 0
  const go = useCallback((d: number) => setIndex((i) => (count ? (i + d + count) % count : 0)), [count])

  useEffect(() => {
    if (!playing || hover || count < 2) return
    const t = setInterval(() => go(1), INTERVAL_MS)
    return () => clearInterval(t)
  }, [playing, hover, count, go])

  const cur = slides?.[Math.min(index, count - 1)]

  return (
    <>
      <CardHeader title="Photo gallery" subtitle="Latest donation and outreach photographs, updated live."
        icon={<Camera className="size-4" />}
        action={<span className="inline-flex items-center gap-1.5 text-xs text-navy-500 dark:text-navy-300"><span className="size-2 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" />Live</span>} />
      <div className="px-5 pb-5">
        <ErrorBox error={error} />
        {!slides && !error ? <Spinner /> : !count ? (
          <EmptyState title="No photographs yet" body="Photos added to donations and outreach activities appear here as soon as they are uploaded." />
        ) : cur && (
          <div onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
            onKeyDown={(e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1) }}
            role="region" aria-roledescription="carousel" aria-label="Photo gallery">
            <div className="relative aspect-[16/9] rounded-2xl overflow-hidden bg-navy-900/5 dark:bg-white/5">
              {slides!.map((s, i) => <SlideImage key={s.id} slide={s} active={i === index} />)}
              <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-navy-950/80 to-transparent text-white">
                <p className="text-[11px] uppercase tracking-wider text-white/70">{cur.source} · {fmtDate(cur.created_at)}</p>
                <Link to={cur.href} className="text-sm sm:text-base font-semibold hover:underline">{cur.title}</Link>
                {cur.caption && <p className="text-xs text-white/80 line-clamp-1">{cur.caption}</p>}
              </div>
              {count > 1 && (
                <>
                  <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-navy-950/50 text-white p-1.5 hover:bg-navy-950/70"><ChevronLeft className="size-5" /></button>
                  <button type="button" onClick={() => go(1)} aria-label="Next photo" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-navy-950/50 text-white p-1.5 hover:bg-navy-950/70"><ChevronRight className="size-5" /></button>
                  <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause slideshow' : 'Play slideshow'} className="absolute right-2 top-2 rounded-full bg-navy-950/50 text-white p-1.5 hover:bg-navy-950/70">
                    {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
                  </button>
                </>
              )}
              <span className="absolute left-3 top-3 rounded-full bg-navy-950/50 text-white text-[11px] px-2 py-0.5 tabular-nums" aria-live="polite">{index + 1} / {count}</span>
            </div>
            {count > 1 && (
              <div className="flex gap-2 overflow-x-auto pt-3 pb-1">
                {slides!.map((s, i) => <Thumb key={s.id} slide={s} active={i === index} onClick={() => setIndex(i)} />)}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}
