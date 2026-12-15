import { describe, expect, it } from 'vitest'
import { freeTrendIdeas, jakartaDayStart, matchesTrendQuery, sortTrendIdeas, trendWork } from './trend-options'

const now = Date.parse('2026-12-14T12:00:00Z')
const idea = (id: string, score: number, hoursAgo: number) => ({ id, score, publishedAt: new Date(now - hoursAgo * 3_600_000).toISOString() })

describe('sortTrendIdeas', () => {
  const ideas = [idea('old-strong', 92, 50), idea('fresh-good', 85, 2), idea('fresh-weak', 50, 1)]
  it('recommends a fresh good story over an old stronger one', () => {
    expect(sortTrendIdeas(ideas, 'smart', now).map((i) => i.id)).toEqual(['fresh-good', 'old-strong', 'fresh-weak'])
  })
  it('sorts by time or by score', () => {
    expect(sortTrendIdeas(ideas, 'latest', now).map((i) => i.id)).toEqual(['fresh-weak', 'fresh-good', 'old-strong'])
    expect(sortTrendIdeas(ideas, 'score', now).map((i) => i.id)).toEqual(['old-strong', 'fresh-good', 'fresh-weak'])
  })
})

describe('freeTrendIdeas', () => {
  // 14 Dec 2026, 19:00 WIB; the WIB day began at 13 Dec 17:00 UTC.
  const day = Date.parse('2026-12-13T17:00:00Z')
  const found = (id: string, score: number, publishedHoursAgo: number, foundHoursAfterMidnight: number) =>
    ({ ...idea(id, score, publishedHoursAgo), createdAt: new Date(day + foundHoursAfterMidnight * 3_600_000).toISOString() })
  it('starts the day at midnight WIB', () => {
    expect(jakartaDayStart(now)).toBe(day)
    expect(jakartaDayStart(day - 1)).toBe(day - 86_400_000)
  })
  it('keeps the same three all day, whatever is found later', () => {
    const morning = [found('a', 80, 20, -2), found('b', 70, 22, -3), found('c', 60, 24, -1), found('d', 50, 30, -5)]
    const picks = freeTrendIdeas(morning, now).map((i) => i.id)
    expect(picks).toEqual(['a', 'b', 'c'])
    const evening = [...morning, found('hot', 99, 1, 6)]
    expect(freeTrendIdeas(evening, now + 4 * 3_600_000).map((i) => i.id)).toEqual(picks)
  })
  it("tops up from today's first finds when the night before had too few", () => {
    const ideas = [found('a', 80, 20, -2), found('y', 99, 1, 5), found('x', 40, 2, 3), found('z', 90, 1, 5)]
    expect(freeTrendIdeas(ideas, now).map((i) => i.id)).toEqual(['a', 'x', 'y'])
  })
})

describe('matchesTrendQuery', () => {
  const story = { title: 'Harga Kopi Naik', summary: 'Petani panen.', angle: 'Cara atur menu kafé', source: 'ANTARA' }
  it('needs every word, ignoring case and accents', () => {
    expect(matchesTrendQuery(story, 'KOPI kafe')).toBe(true)
    expect(matchesTrendQuery(story, 'kopi teh')).toBe(false)
    expect(matchesTrendQuery(story, '  ')).toBe(true)
  })
})

describe('trendWork', () => {
  const ideas = [{ id: 'i3', trend_id: 'a' }, { id: 'i2', trend_id: 'b' }, { id: 'i1', trend_id: 'a' }]
  const job = (idea_id: string, status = 'ready', kind = 'content') => ({ idea_id, post_id: `p-${idea_id}`, kind, status })
  it('opens the idea until Buat has a post for it', () => {
    expect(trendWork(ideas, []).get('a')).toEqual({ href: '/buat?ide=i3', done: false })
    expect(trendWork(ideas, [job('i2', 'running')]).get('b')).toEqual({ href: '/buat?id=p-i2', done: false })
    expect(trendWork(ideas, [job('i2', 'ready', 'script')]).get('b')).toEqual({ href: '/buat?id=p-i2', done: false })
  })
  it('prefers a finished carousel over a newer try', () => {
    expect(trendWork(ideas, [job('i1')]).get('a')).toEqual({ href: '/buat?id=p-i1', done: true })
    expect(trendWork(ideas, [job('i1'), job('i3')]).get('a')).toEqual({ href: '/buat?id=p-i3', done: true })
  })
})
