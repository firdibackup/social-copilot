import { describe, expect, it } from 'vitest'
import { daysBetween, jakartaDate, upcomingMoments } from './sales-moments'

const names = (now: string, days?: number, max?: number) =>
  upcomingMoments(new Date(now), days, max).map((m) => `${m.date} ${m.key}${m.month ? m.month : ''}${m.approximate ? '~' : ''}`)

describe('upcomingMoments', () => {
  it('lists the nearest moments in Jakarta time, payday and twin dates included', () => {
    expect(names('2026-12-13T19:30:00Z')).toEqual([
      '2026-12-22 mothersDay', '2026-12-25 christmas', '2026-12-25 payday12', '2026-12-31 newYearsEve',
      '2027-01-01 newYear', '2027-01-01 promo11', '2027-01-25 payday1', '2027-02-02 twinDate2',
    ])
  })

  it('marks the Islamic holidays as estimates and finds Black Friday', () => {
    expect(names('2027-02-01T00:00:00Z', 40, 20)).toContain('2027-02-08 ramadan~')
    expect(names('2027-02-01T00:00:00Z', 40, 20)).toContain('2027-03-10 eidFitr~')
    expect(names('2027-11-20T00:00:00Z', 10, 20)).toContain('2027-11-26 blackFriday')
  })

  it('counts days between Jakarta dates', () => {
    expect(jakartaDate(new Date('2026-12-13T17:30:00Z'))).toBe('2026-12-14')
    expect(daysBetween('2026-12-14', '2026-12-22')).toBe(8)
  })
})
