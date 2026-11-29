import { isInNamibia } from './namibia'

export type PlaceCategory = 'shop' | 'transport' | 'accommodation' | 'service' | 'other'

export const CATEGORIES: { value: PlaceCategory; label: string; color: string }[] = [
  { value: 'shop', label: 'Shop', color: '#0F7B59' },
  { value: 'transport', label: 'Transport', color: '#5B50C4' },
  { value: 'accommodation', label: 'Accommodation', color: '#C2501F' },
  { value: 'service', label: 'Service', color: '#B23A68' },
  { value: 'other', label: 'Other', color: '#4A6AA4' },
]
export const INACTIVE_COLOR = '#77756E'
export const categoryOf = (v: string) => CATEGORIES.find((c) => c.value === v) ?? CATEGORIES[CATEGORIES.length - 1]

export interface PlaceInput {
  name: string
  category: PlaceCategory
  town: string
  address: string | null
  contact_person: string | null
  phone: string | null
  whatsapp: string | null
  email: string | null
  website: string | null
  notes: string | null
  latitude: number
  longitude: number
}
export interface Place extends PlaceInput {
  id: string
  is_active: boolean
  updated_at: string
}

const TEXT_KEYS = ['name', 'town', 'address', 'contact_person', 'phone', 'whatsapp', 'email', 'website', 'notes'] as const
export type TextKey = (typeof TEXT_KEYS)[number]
export type PlaceDraft = Record<TextKey, string> & { category: PlaceCategory; latitude: number | null; longitude: number | null }
export type PlaceErrors = Partial<Record<TextKey | 'pin', string>>

export const emptyDraft = (): PlaceDraft => ({
  name: '', category: 'shop', town: '', address: '', contact_person: '', phone: '', whatsapp: '', email: '', website: '', notes: '',
  latitude: null, longitude: null,
})
export function draftOf(p: Place): PlaceDraft {
  const d = emptyDraft()
  for (const k of TEXT_KEYS) d[k] = p[k] ?? ''
  return { ...d, category: p.category, latitude: p.latitude, longitude: p.longitude }
}

/** "081 234 5678", "264 81…" or "+264 (0)81…" → "+264812345678". Null when it is not a Namibian number. */
export function normalisePhone(raw: string): string | null {
  const s = raw.replace(/\(0\)/g, '').replace(/[\s().-]/g, '')
  const m = /^(?:\+264|00264|264|0)0?([1-9]\d{7,8})$/.exec(s)
  return m ? `+264${m[1]}` : null
}

/** Adds https:// when missing. Null for anything that is not a normal web address (javascript:, data:, …). */
export function normaliseWebsite(raw: string): string | null {
  const s = raw.trim()
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/:]+:\d+(\/|$)/.test(s)
  try {
    const u = new URL(hasScheme ? s : `https://${s}`)
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !u.username && !u.password ? u.href : null
  } catch { return null }
}

const MAX: Partial<Record<TextKey, number>> = { name: 120, town: 80, address: 300, contact_person: 120, email: 200, website: 300, notes: 1000 }

/** Check a form. `value` is set only when there are no errors. The database repeats these rules. */
export function validatePlace(d: PlaceDraft): { errors: PlaceErrors; value: PlaceInput | null } {
  const t = Object.fromEntries(TEXT_KEYS.map((k) => [k, d[k].trim()])) as Record<TextKey, string>
  const errors: PlaceErrors = {}
  const phone = t.phone ? normalisePhone(t.phone) : null
  const whatsapp = t.whatsapp ? normalisePhone(t.whatsapp) : null
  const website = t.website ? normaliseWebsite(t.website) : null
  const badPhone = 'Enter a Namibian number, such as 081 234 5678 or +264 61 234 567.'
  if (!t.name) errors.name = 'Enter a name.'
  if (!t.town) errors.town = 'Enter a town.'
  if (t.phone && !phone) errors.phone = badPhone
  if (t.whatsapp && !whatsapp) errors.whatsapp = badPhone
  if (t.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t.email)) errors.email = 'Enter a valid email address.'
  if (t.website && !website) errors.website = 'Enter a web address, such as www.example.com.'
  for (const k of TEXT_KEYS) {
    const len = (k === 'website' ? website ?? '' : t[k]).length
    if (MAX[k] && len > MAX[k]!) errors[k] = `Use at most ${MAX[k]} characters.`
  }
  if (d.latitude === null || d.longitude === null) errors.pin = 'Click the map to place the pin.'
  else if (!isInNamibia(d.latitude, d.longitude)) errors.pin = 'The pin is outside Namibia. Move it inside the border.'
  if (Object.keys(errors).length) return { errors, value: null }
  return {
    errors,
    value: {
      name: t.name, category: d.category, town: t.town, address: t.address || null, contact_person: t.contact_person || null,
      phone, whatsapp, email: t.email || null, website, notes: t.notes || null, latitude: d.latitude!, longitude: d.longitude!,
    },
  }
}

export function filterPlaces(list: Place[], f: { q: string; category: string; status: string }): Place[] {
  const q = f.q.trim().toLowerCase()
  return list.filter((p) => (!f.category || p.category === f.category)
    && (!f.status || p.is_active === (f.status === 'active'))
    && (!q || [p.name, p.town, p.contact_person, p.address, p.notes].some((v) => v?.toLowerCase().includes(q))))
}
