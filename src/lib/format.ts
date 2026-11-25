export const APP_TZ = 'Africa/Windhoek'

// Plain number + explicit prefix: browsers render currency NAD as a bare "$".
const nad = new Intl.NumberFormat('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** N$ 1,234.50 */
export function money(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—'
  const n = typeof v === 'string' ? Number(v) : v
  if (Number.isNaN(n)) return '—'
  return `${n < 0 ? '-' : ''}N$ ${nad.format(Math.abs(n))}`
}

export function num(v: number | string | null | undefined): number {
  if (v === null || v === undefined || v === '') return 0
  return typeof v === 'string' ? Number(v) : v
}

export function fmtDate(d: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }): string {
  if (!d) return '—'
  // Plain dates (YYYY-MM-DD) are calendar dates: format without timezone shifting.
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, m, day] = d.split('-').map(Number)
    return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, day)))
  }
  return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: APP_TZ }).format(new Date(d))
}

export function fmtDateTime(d: string | Date | null | undefined): string {
  return fmtDate(d, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function fmtTime(d: string | Date | null | undefined): string {
  return fmtDate(d, { hour: '2-digit', minute: '2-digit' })
}

/** Today's calendar date in Windhoek as YYYY-MM-DD. */
export function todayISO(): string {
  return toISODate(new Date())
}

/** Calendar date of an instant in Windhoek, YYYY-MM-DD. */
export function toISODate(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: APP_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** Build a timestamptz string from a Windhoek-local date + time (Windhoek is UTC+2, no DST since 2017). */
export function windhoekToISO(date: string, time: string): string {
  return new Date(`${date}T${time || '00:00'}:00+02:00`).toISOString()
}

/** Split a timestamp into Windhoek-local date & time inputs. */
export function isoToWindhoek(iso: string): { date: string; time: string } {
  const d = new Date(iso)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: APP_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
  return { date: toISODate(d), time }
}

export function monthRange(year: number, month: number): { start: string; end: string } {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const mm = String(month).padStart(2, '0')
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(last).padStart(2, '0')}` }
}

export function quarterRange(year: number, q: number): { start: string; end: string } {
  const startMonth = (q - 1) * 3 + 1
  return { start: monthRange(year, startMonth).start, end: monthRange(year, startMonth + 2).end }
}

export function bytes(n: number | null | undefined): string {
  if (!n) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function titleCase(s: string): string {
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}
