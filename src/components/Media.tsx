import { ChevronLeft, ChevronRight, Download, FileText, ImageOff, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bytes, fmtDate } from '../lib/format'
import { downloadFile, useSignedUrl, type Bucket } from '../storage/files'
import { useToast } from './ui'

export function SignedImg({ bucket, path, className, alt = '' }: { bucket: Bucket; path: string; className?: string; alt?: string }) {
  const url = useSignedUrl(bucket, path)
  if (!url) return <div className={`grid place-items-center bg-navy-900/5 dark:bg-white/5 ${className ?? ''}`}><ImageOff className="size-5 text-navy-300" /></div>
  return <img src={url} alt={alt} loading="lazy" className={className} />
}

export interface GalleryPhoto { id: string; storage_path: string; bucket: Bucket; caption?: string | null }

/** Grid of photos with a keyboard-navigable lightbox. */
export function PhotoGallery({ photos }: { photos: GalleryPhoto[] }) {
  const [open, setOpen] = useState<number | null>(null)
  useEffect(() => {
    if (open === null) return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null)
      if (e.key === 'ArrowRight') setOpen((i) => (i === null ? i : (i + 1) % photos.length))
      if (e.key === 'ArrowLeft') setOpen((i) => (i === null ? i : (i - 1 + photos.length) % photos.length))
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, photos.length])
  if (!photos.length) return <p className="text-sm text-navy-500">No photographs attached.</p>
  const cur = open !== null ? photos[open] : null
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
        {photos.map((p, i) => (
          <button key={p.id} onClick={() => setOpen(i)} className="aspect-square rounded-xl overflow-hidden focus-visible:ring-2 ring-accent">
            <SignedImg bucket={p.bucket} path={p.storage_path} className="w-full h-full object-cover hover:scale-105 transition-transform" alt={p.caption ?? ''} />
          </button>
        ))}
      </div>
      {cur && (
        <div className="fixed inset-0 z-50 bg-navy-950/90 backdrop-blur flex items-center justify-center p-4" role="dialog" aria-label="Photo viewer">
          <button className="absolute top-4 right-4 text-white p-2" onClick={() => setOpen(null)} aria-label="Close"><X className="size-6" /></button>
          {photos.length > 1 && <button className="absolute left-2 sm:left-6 text-white p-2" onClick={() => setOpen((open! - 1 + photos.length) % photos.length)} aria-label="Previous"><ChevronLeft className="size-8" /></button>}
          <figure className="max-w-5xl max-h-full">
            <SignedImg bucket={cur.bucket} path={cur.storage_path} className="max-h-[80vh] max-w-full rounded-xl object-contain" />
            {cur.caption && <figcaption className="text-center text-white/80 text-sm mt-2">{cur.caption}</figcaption>}
          </figure>
          {photos.length > 1 && <button className="absolute right-2 sm:right-6 text-white p-2" onClick={() => setOpen((open! + 1) % photos.length)} aria-label="Next"><ChevronRight className="size-8" /></button>}
        </div>
      )}
    </>
  )
}

export function FileList({ files, bucket }: { files: { id: string; storage_path: string; file_name: string; size_bytes: number | null; created_at: string }[]; bucket: Bucket }) {
  const toast = useToast()
  if (!files.length) return <p className="text-sm text-navy-500">No documents attached.</p>
  return (
    <ul className="divide-y divide-navy-900/5 dark:divide-white/10">
      {files.map((f) => (
        <li key={f.id} className="flex items-center gap-3 py-2">
          <FileText className="size-4 text-accent shrink-0" />
          <div className="min-w-0 flex-1"><p className="text-sm truncate">{f.file_name}</p><p className="text-xs text-navy-500">{bytes(f.size_bytes)} · {fmtDate(f.created_at)}</p></div>
          <button className="p-1.5 rounded-lg hover:bg-navy-900/5 dark:hover:bg-white/10" aria-label={`Download ${f.file_name}`}
            onClick={() => downloadFile(bucket, f.storage_path, f.file_name).catch((e) => toast((e as Error).message, 'err'))}>
            <Download className="size-4" />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Local previews for files picked but not yet uploaded. */
export function PendingFiles({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    const u = files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : ''))
    setUrls(u)
    return () => u.forEach((x) => x && URL.revokeObjectURL(x))
  }, [files])
  if (!files.length) return null
  return (
    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mt-2">
      {files.map((f, i) => (
        <div key={i} className="relative rounded-xl overflow-hidden bg-navy-900/5 dark:bg-white/5 aspect-square">
          {urls[i] ? <img src={urls[i]} alt="" className="w-full h-full object-cover" /> : <div className="p-2 text-[11px] break-all"><FileText className="size-4 mb-1" />{f.name}</div>}
          <button type="button" onClick={() => onRemove(i)} className="absolute top-1 right-1 rounded-full bg-navy-950/70 text-white p-1" aria-label={`Remove ${f.name}`}><X className="size-3" /></button>
        </div>
      ))}
    </div>
  )
}
