import { describe, expect, it } from 'vitest'
import { parseMapLink } from '../src/lib/mapLink'

const G = 'https://www.google.com/maps'
const at = (lat: number, lon: number, approximate = false) => ({ ok: true, lat, lon, approximate })

describe('map link reader', () => {
  it.each([
    ['-22.5609, 17.0658'], ['-22.5609,17.0658'], ['(-22.5609, 17.0658)'], ['  -22.5609   17.0658 '], ['−22.5609, 17.0658'],
    ['22.5609° S, 17.0658° E'], ['22.5609S 17.0658E'], ['loc:-22.5609,17.0658'],
  ])('reads coordinates: %s', (s) => expect(parseMapLink(s)).toEqual(at(-22.5609, 17.0658)))

  it('reads degrees, minutes and seconds', () => {
    for (const s of [`22°33'39.2"S 17°03'56.9"E`, '22°33′39.2″S, 17°03′56.9″E']) {
      const r = parseMapLink(s)
      expect(r).toMatchObject({ ok: true, approximate: false })
      if (r.ok) { expect(r.lat).toBeCloseTo(-22.560889, 5); expect(r.lon).toBeCloseTo(17.065806, 5) }
    }
  })

  it.each([
    [`${G}/place/Some+Shop/@-22.1,16.9,12z/data=!3m1!4b1!4m6!3m5!1s0x1c0b:0x2!8m2!3d-22.5609!4d17.0658!16s%2Fg%2F1?entry=ttu`],
    [`${G}/place/Some+Shop/data=!4m2!3m1!3d-22.5609!4d17.0658`],
    [`${G}/place/Some+Shop/@-22.1,16.9,12z/data=%213m1%214b1%214m2%218m2%213d-22.5609%214d17.0658`],
    [`${G}/search/?api=1&query=-22.5609%2C17.0658`], [`${G}?q=-22.5609,17.0658`], ['https://maps.google.com/?q=loc:-22.5609+17.0658'],
    [`${G}/place/-22.5609,17.0658/@-22.1,16.9,12z`], [`${G}/place/22.5609%C2%B0S+17.0658%C2%B0E/@-22.1,16.9,12z`],
    [`${G}/search/-22.5609,+17.0658`], [`${G}/dir/?api=1&destination=-22.5609,17.0658`],
    ['https://www.google.com.na/maps?q=-22.5609,17.0658'], ['https://google.co.za/maps?q=-22.5609,17.0658'],
    ['www.google.com/maps?q=-22.5609,17.0658'], [`Some Shop ${G}?q=-22.5609,17.0658`],
  ])('reads the exact place: %s', (s) => expect(parseMapLink(s)).toEqual(at(-22.5609, 17.0658)))

  it.each([
    [`${G}/@-22.5609,17.0658,15z`], [`${G}/place/Some+Shop/@-22.5609,17.0658,15z`], [`${G}/?ll=-22.5609,17.0658&z=12`],
    [`<iframe src="${G}/embed?pb=!1m18!1m12!1m3!1d1000!2d17.0658!3d-22.5609!2m3&amp;x=1" width="600"></iframe>`],
  ])('marks a map view as approximate: %s', (s) => expect(parseMapLink(s)).toEqual(at(-22.5609, 17.0658, true)))

  it.each([
    ['', /Paste a Google/], ['hello', /not a Google Maps link/], ['081 234 5678', /not a Google Maps link/], ['-22.5', /not a Google Maps link/],
    ['https://maps.app.goo.gl/AbC123', /Short links/], ['https://goo.gl/maps/x', /Short links/], ['Some Shop https://maps.app.goo.gl/AbC', /Short links/],
    ['https://example.com/maps?q=-22.5609,17.0658', /Only Google/], ['https://google.com.evil.com/maps?q=-22.5609,17.0658', /Only Google/],
    ['https://evilgoogle.com/maps?q=-22.5609,17.0658', /Only Google/], ['https://www.google.com@evil.com/maps?q=-22.5609,17.0658', /Only Google/],
    ['javascript:alert(1)', /not a Google Maps link/],
    [`${G}/dir/Windhoek/Rundu/@-20,17,7z/data=!3d-22.5609!4d17.0658`, /directions link/], [`${G}/place/Some+Shop`, /does not contain a location/],
    [`${G}/place/%E0%A4%A/`, /does not contain a location/],
    ['17.0658, -22.5609', /swapped/], ['22.5609, 17.0658', /minus sign/], ['-33.92, 18.42', /outside Namibia/], ['-23, 13', /outside Namibia/],
    [`${G}?q=51.5,-0.12`, /outside Namibia/], ['-122.5, 17', /not valid/], ['x'.repeat(5001), /too long/],
  ])('refuses: %s', (s, why) => {
    const r = parseMapLink(s)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(why)
  })
})
