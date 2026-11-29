import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { capabilitiesFor } from '../src/auth/permissions'
import { emptyDraft, filterPlaces, normalisePhone, normaliseWebsite, validatePlace } from '../src/lib/directory'
import { isInNamibia, NAMIBIA } from '../src/lib/namibia'

describe('directory', () => {
  it('accepts border and coastal towns and refuses neighbours and sea', () => {
    for (const [n, lat, lon] of [['Windhoek', -22.56, 17.08], ['Walvis Bay', -22.957, 14.505], ['Swakopmund', -22.678, 14.527], ['Lüderitz', -26.648, 15.159],
      ['Oranjemund', -28.55, 16.43], ['Katima Mulilo', -17.5, 24.27], ['Rundu', -17.93, 19.77], ['Oshikango', -17.4, 15.88], ['Noordoewer', -28.74, 17.62], ['Buitepos', -22.28, 19.99]] as const) {
      expect(isInNamibia(lat, lon), n).toBe(true)
    }
    for (const [n, lat, lon] of [['Cape Town', -33.92, 18.42], ['Upington', -28.45, 21.25], ['Maun', -19.98, 23.42], ['Ondjiva', -17.07, 15.73],
      ['Livingstone', -17.85, 25.85], ['Atlantic', -23, 13], ['nowhere', 0, 0], ['NaN', NaN, 17]] as const) {
      expect(isInNamibia(lat, lon), n).toBe(false)
    }
  })

  it('keeps the app and database borders identical', () => {
    const sql = readFileSync('supabase/migrations/20261125000018_directory.sql', 'utf8')
    const border = sql.slice(sql.indexOf("polygon '("), sql.indexOf('<= 0.02'))
    const pts = [...border.matchAll(/\((-?[\d.]+),(-?[\d.]+)\)/g)].map((m) => [Number(m[1]), Number(m[2])])
    expect(pts).toEqual(NAMIBIA)
  })

  it('normalises phone numbers', () => {
    for (const s of ['081 234 5678', '+264 81 234 5678', '264812345678', '00264 81-234-5678', '+264 (0)81 234 5678']) expect(normalisePhone(s), s).toBe('+264812345678')
    for (const s of ['+27 82 123 4567', '12345', 'abc', '+264']) expect(normalisePhone(s), s).toBeNull()
  })

  it('allows only ordinary web addresses', () => {
    expect(normaliseWebsite('www.example.com')).toBe('https://www.example.com/')
    expect(normaliseWebsite('example.com:8080/a')).toBe('https://example.com:8080/a')
    for (const s of ['javascript:alert(1)', 'JavaScript://x.y', 'data:text/html,x', 'ftp://a.b', 'not a site', 'https://u:p@a.b']) expect(normaliseWebsite(s), s).toBeNull()
  })

  it('validates the form and filters the list', () => {
    const bad = validatePlace({ ...emptyDraft(), phone: '1', whatsapp: '2', email: 'x', website: 'javascript:1' })
    expect(Object.keys(bad.errors).sort()).toEqual(['email', 'name', 'phone', 'pin', 'town', 'website', 'whatsapp'])
    expect(validatePlace({ ...emptyDraft(), name: 'A', town: 'B', latitude: -33.9, longitude: 18.4 }).errors.pin).toMatch(/outside/)
    const { value } = validatePlace({ ...emptyDraft(), name: ' A ', town: 'Rundu', phone: '081 234 5678', latitude: -17.93, longitude: 19.77 })
    expect(value).toMatchObject({ name: 'A', phone: '+264812345678', email: null })
    const list = [{ ...value!, id: '1', is_active: true, updated_at: '' }, { ...value!, id: '2', name: 'B', is_active: false, updated_at: '' }]
    expect(filterPlaces(list, { q: 'rundu', category: '', status: 'inactive' }).map((p) => p.id)).toEqual(['2'])
    expect(filterPlaces(list, { q: '', category: 'transport', status: '' })).toEqual([])
  })

  it('only the super admin has the manage capability', () => {
    for (const r of ['chairperson', 'treasurer', 'committee'] as const) expect(capabilitiesFor([r]).has('directory.manage')).toBe(false)
    expect(capabilitiesFor(['super_admin']).has('directory.manage')).toBe(true)
  })
})
