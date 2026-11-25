import { describe, expect, it } from 'vitest'
import { capabilitiesFor } from '../src/auth/permissions'
import { isoToWindhoek, monthRange, quarterRange, toISODate, windhoekToISO } from '../src/lib/format'

describe('role capabilities (UI convenience layer; the database enforces the same rules)', () => {
  it('treasurer has full financial write access', () => {
    const c = capabilitiesFor(['treasurer'])
    expect(c.has('finance.write')).toBe(true)
    expect(c.has('finance.audit')).toBe(true)
    expect(c.has('donation.verify_financial')).toBe(true)
    expect(c.has('settings.admin')).toBe(false)
  })
  it('committee cannot touch finance or settings', () => {
    const c = capabilitiesFor(['committee'])
    expect(c.has('finance.write')).toBe(false)
    expect(c.has('finance.view_detail')).toBe(false)
    expect(c.has('settings.admin')).toBe(false)
    expect(c.has('donation.submit')).toBe(true)
  })
  it('super admin oversees finance but cannot write it', () => {
    const c = capabilitiesFor(['super_admin'])
    expect(c.has('finance.audit')).toBe(true)
    expect(c.has('finance.write')).toBe(false)
    expect(c.has('wallpaper.manage')).toBe(true)
  })
  it('chairperson authorises but does not verify money', () => {
    const c = capabilitiesFor(['chairperson'])
    expect(c.has('finance.authorise')).toBe(true)
    expect(c.has('donation.verify_financial')).toBe(false)
  })
})

describe('Windhoek dates', () => {
  it('builds month and quarter ranges', () => {
    expect(monthRange(2024, 2)).toEqual({ start: '2024-02-01', end: '2024-02-29' })
    expect(quarterRange(2026, 4)).toEqual({ start: '2026-10-01', end: '2026-12-31' })
  })
  it('round-trips Windhoek local time (UTC+2)', () => {
    const iso = windhoekToISO('2026-11-25', '18:30')
    expect(iso).toBe('2026-11-25T16:30:00.000Z')
    expect(isoToWindhoek(iso)).toEqual({ date: '2026-11-25', time: '18:30' })
  })
  it('uses the Windhoek calendar day near midnight UTC', () => {
    expect(toISODate(new Date('2026-11-25T23:30:00Z'))).toBe('2026-11-26')
  })
})

describe('money', () => {
  it('always shows the N$ prefix', async () => {
    const { money } = await import('../src/lib/format')
    expect(money(250)).toBe('N$ 250.00')
    expect(money('1234.5')).toBe('N$ 1,234.50')
    expect(money(-50)).toBe('-N$ 50.00')
    expect(money(null)).toBe('—')
  })
})
