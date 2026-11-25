import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export type Bucket =
  | 'donation-media' | 'public-submissions' | 'financial-receipts' | 'documents'
  | 'meeting-files' | 'outreach-media' | 'wallpapers' | 'reports' | 'branding' | 'login-wallpapers'

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const DOC_TYPES = [
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]
export const RECEIPT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

/** Client-side validation (the bucket enforces the same limits server-side). */
export function validateFile(file: File, allowed: string[], maxMb: number): string | null {
  if (!allowed.includes(file.type)) return `${file.name}: file type ${file.type || 'unknown'} is not allowed`
  if (file.size > maxMb * 1024 * 1024) return `${file.name}: larger than ${maxMb} MB`
  if (file.size === 0) return `${file.name}: file is empty`
  return null
}

function safeName(name: string): string {
  const dot = name.lastIndexOf('.')
  const base = (dot > 0 ? name.slice(0, dot) : name).toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'file'
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : 'bin'
  return `${base}.${ext}`
}

export function buildPath(folder: string, file: File | { name: string }): string {
  return `${folder}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}-${safeName(file.name)}`
}

/**
 * Downscale large photographs before upload while preserving quality.
 * Returns the original file when it is already small enough.
 */
export async function optimiseImage(file: File, maxWidth = 2400, quality = 0.88): Promise<File> {
  if (!IMAGE_TYPES.includes(file.type)) return file
  const bmp = await createImageBitmap(file).catch(() => null)
  if (!bmp) return file
  if (bmp.width <= maxWidth && file.size < 1.5 * 1024 * 1024) { bmp.close(); return file }
  const scale = Math.min(1, maxWidth / bmp.width)
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const type = file.type === 'image/png' ? 'image/webp' : file.type
  const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, type, quality))
  if (!blob || blob.size >= file.size) return file
  const ext = type === 'image/webp' ? 'webp' : 'jpg'
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type })
}

export async function imageSize(file: File): Promise<{ width: number; height: number } | null> {
  const bmp = await createImageBitmap(file).catch(() => null)
  if (!bmp) return null
  const r = { width: bmp.width, height: bmp.height }
  bmp.close()
  return r
}

/** Re-encode an image to WebP at up to maxW pixels wide (keeps aspect ratio). */
export async function imageVariant(file: File, maxW: number, quality: number): Promise<{ file: File; width: number; height: number }> {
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

/** URL for an object in a public bucket (branding, login-wallpapers). */
export function publicUrl(bucket: Bucket, path: string): string {
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
}

export async function uploadFile(bucket: Bucket, path: string, file: File): Promise<string> {
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false, cacheControl: '3600' })
  if (error) throw new Error(`Upload failed (${file.name}): ${error.message}`)
  return path
}

const urlCache = new Map<string, { url: string; exp: number }>()

/** Short-lived signed URL for a private object (cached for ~50 minutes). */
export async function signedUrl(bucket: Bucket, path: string, download?: string): Promise<string | null> {
  const key = `${bucket}/${path}/${download ?? ''}`
  const hit = urlCache.get(key)
  if (hit && hit.exp > Date.now()) return hit.url
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600, download ? { download } : undefined)
  if (error || !data) return null
  urlCache.set(key, { url: data.signedUrl, exp: Date.now() + 50 * 60_000 })
  return data.signedUrl
}

export function useSignedUrl(bucket: Bucket | undefined, path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    if (!bucket || !path) { setUrl(null); return }
    signedUrl(bucket, path).then((u) => { if (live) setUrl(u) })
    return () => { live = false }
  }, [bucket, path])
  return url
}

export async function downloadFile(bucket: Bucket, path: string, fileName: string) {
  const url = await signedUrl(bucket, path, fileName)
  if (!url) throw new Error('Could not create a download link (no permission or file missing).')
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}
