import { isInNamibia } from './namibia'

export type MapLinkResult =
  | { ok: true; lat: number; lon: number; approximate: boolean }
  | { ok: false; error: string }

const NUM = String.raw`[-+]?\d{1,3}(?:\.\d+)?`
type Pair = [lat: number, lon: number]

/** "-22.56, 17.06", "22.56° S, 17.06° E" or 22°33'39.2"S 17°03'56.9"E. The whole text must be a coordinate. */
function parseCoordinates(raw: string): Pair | null {
  const s = raw.trim().replace(/^loc:/i, '').replace(/^\((.*)\)$/, '$1').replace(/[′’]/g, "'").replace(/[″”]/g, '"').replace(/−/g, '-').trim()
  const dms = /^(\d{1,3})°\s*(\d{1,2})'\s*(?:(\d{1,2}(?:\.\d+)?)"\s*)?([NS])[\s,+]+(\d{1,3})°\s*(\d{1,2})'\s*(?:(\d{1,2}(?:\.\d+)?)"\s*)?([EW])$/i.exec(s)
  if (dms) {
    const deg = (i: number) => Number(dms[i]) + Number(dms[i + 1]) / 60 + Number(dms[i + 2] ?? 0) / 3600
    return [deg(1) * (/s/i.test(dms[4]) ? -1 : 1), deg(5) * (/w/i.test(dms[8]) ? -1 : 1)]
  }
  const dec = new RegExp(`^(${NUM})\\s*°?\\s*([NS])?(?:\\s*[,;]\\s*|\\s+)(${NUM})\\s*°?\\s*([EW])?$`, 'i').exec(s)
  if (!dec) return null
  const signed = (n: string, hemi: string | undefined, neg: RegExp) => (hemi ? Math.abs(Number(n)) * (neg.test(hemi) ? -1 : 1) : Number(n))
  return [signed(dec[1], dec[2], /s/i), signed(dec[3], dec[4], /w/i)]
}

const decode = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')) } catch { return s } }

function fromUrl(u: URL): { pair: Pair; approximate: boolean } | null {
  const data = decode(u.pathname)
  const find = (s: string, re: string): Pair | null => { const m = new RegExp(re).exec(s); return m ? [Number(m[1]), Number(m[2])] : null }
  const exact = (pair: Pair | null | undefined) => (pair ? { pair, approximate: false } : null)
  const rough = (pair: Pair | null | undefined) => (pair ? { pair, approximate: true } : null)
  const param = (k: string) => { const v = u.searchParams.get(k); return v ? parseCoordinates(v) : null }

  // A named destination is unambiguous. Other directions links hold several points, so none is picked.
  const destination = param('destination') ?? param('daddr')
  if (destination) return exact(destination)
  if (/\/maps\/dir(\/|$)/.test(u.pathname)) return null

  // The place itself: !8m2!3d<lat>!4d<lon>, then any single !3d!4d pair.
  const place = find(data, `!8m2!3d(${NUM})!4d(${NUM})`)
  if (place) return exact(place)
  const pairs = [...data.matchAll(new RegExp(`!3d(${NUM})!4d(${NUM})`, 'g'))]
  if (pairs.length === 1) return exact([Number(pairs[0][1]), Number(pairs[0][2])])

  for (const k of ['query', 'q']) { const p = param(k); if (p) return exact(p) }
  const seg = /\/maps\/(?:place|search)\/([^/@]+)/.exec(u.pathname)
  const inPath = seg ? parseCoordinates(decode(seg[1])) : null
  if (inPath) return exact(inPath)

  // Only where the map was looking, not the place.
  const view = find(data, `/@(${NUM}),(${NUM})`) ?? param('ll') ?? param('center')
  if (view) return rough(view)
  const embed = find(u.searchParams.get('pb') ?? '', `!2d(${NUM})!3d(${NUM})`) // longitude first
  return embed ? rough([embed[1], embed[0]]) : null
}

/** Read a location from pasted text. Nothing is sent anywhere: the link is only read, never opened. */
export function parseMapLink(raw: string): MapLinkResult {
  const fail = (error: string): MapLinkResult => ({ ok: false, error })
  let s = raw.trim()
  if (!s) return fail('Paste a Google Maps link or coordinates.')
  if (s.length > 5000) return fail('That text is too long to be a map link.')

  let pair = parseCoordinates(s)
  let approximate = false
  if (!pair) {
    const iframe = /<iframe[^>]*\ssrc="([^"]+)"/i.exec(s)
    if (iframe) s = iframe[1].replace(/&amp;/g, '&')
    // Phones often share "Place name https://…".
    const link = /https?:\/\/\S+/i.exec(s)?.[0] ?? (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(s) ? `https://${s}` : null)
    let u: URL | null = null
    try { u = link ? new URL(link) : null } catch { /* handled below */ }
    if (!u) return fail('That is not a Google Maps link or coordinates. Coordinates look like -22.5609, 17.0658.')
    if (/^(maps\.app\.goo\.gl|goo\.gl|g\.co|share\.google)$/i.test(u.hostname)) {
      return fail('Short links hide the location. Open the link in a browser, then copy the full address from the address bar and paste that.')
    }
    if (!/^((www|maps)\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/i.test(u.hostname)) return fail('Only Google Maps links can be read here. You can also paste coordinates.')
    const r = fromUrl(u)
    if (!r) {
      return fail(/\/maps\/dir(\/|$)/.test(u.pathname)
        ? 'A directions link holds more than one place. Open the place itself in Google Maps and copy that link.'
        : 'This link does not contain a location. In Google Maps on a computer, right-click the place and copy its coordinates.')
    }
    pair = r.pair
    approximate = r.approximate
  }
  const [lat, lon] = pair
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return fail('Those coordinates are not valid.')
  if (!isInNamibia(lat, lon)) {
    return fail(isInNamibia(lon, lat) ? 'The two numbers look swapped. Put latitude first, such as -22.5609, 17.0658.'
      : lat > 0 && isInNamibia(-lat, lon) ? 'The minus sign is missing. Latitudes in Namibia are negative, such as -22.5609.'
        : 'That location is outside Namibia.')
  }
  return { ok: true, lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), approximate }
}
