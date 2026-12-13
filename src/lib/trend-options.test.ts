import { describe, expect, it } from 'vitest'
import { matchesTrendQuery, sortTrendIdeas } from './trend-options'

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

describe('matchesTrendQuery', () => {
  const story = { title: 'Harga Kopi Naik', summary: 'Petani panen.', angle: 'Cara atur menu kafé', source: 'ANTARA' }
  it('needs every word, ignoring case and accents', () => {
    expect(matchesTrendQuery(story, 'KOPI kafe')).toBe(true)
    expect(matchesTrendQuery(story, 'kopi teh')).toBe(false)
    expect(matchesTrendQuery(story, '  ')).toBe(true)
  })
})
