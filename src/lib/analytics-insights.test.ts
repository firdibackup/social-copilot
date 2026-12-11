import { describe, expect, it } from 'vitest'
import { digestAnalytics, formatOf, type InsightPost } from './analytics-insights'

/** At WIB `hour` on 2026-10-`day` (a Monday is the 19th). */
const post = (id: string, day: number, hour: number, interactions: number | null, views = 1000, kind: Partial<InsightPost> = {}): InsightPost => ({
  mediaId: id, mediaType: 'CAROUSEL_ALBUM', productType: 'FEED', caption: `Post ${id}`, permalink: null,
  postedAt: new Date(Date.UTC(2026, 9, day, hour - 7)), views, reach: null, likes: null, comments: null, shares: null,
  saved: id === 'a' ? 50 : 1, totalInteractions: interactions, ...kind,
})

describe('digestAnalytics', () => {
  const posts = [
    post('a', 19, 19, 300),
    post('b', 20, 8, 20),
    post('c', 21, 20, 200, 500),
    post('d', 22, 12, null),
    post('e', 23, 9, 40, 2000, { mediaType: 'VIDEO', productType: 'REELS' }),
  ]

  it('ranks the best and the weakest posts, skipping posts without the number', () => {
    const digest = digestAnalytics(posts, 30, 'interactions', 2)
    expect(digest.top.map((item) => item.mediaId)).toEqual(['a', 'c'])
    expect(digest.low.map((item) => item.mediaId)).toEqual(['b', 'e'])
    expect(digest.top[0]).toMatchObject({ postedAt: '2026-10-19T19:00', format: 'carousel', engagementRate: 0.3 })
    expect(digestAnalytics(posts, 30, 'engagement', 1).top[0].mediaId).toBe('c')
    expect(digestAnalytics(posts, 30, 'saved', 1).top[0].mediaId).toBe('a')
  })

  it('finds the WIB evening as the best time, Monday first among days', () => {
    const digest = digestAnalytics(posts, 30)
    expect(digest.bestHours[0]).toEqual({ weekday: null, hour: 18, posts: 2, avgInteractions: 250 })
    expect(digest.bestDays[0]).toEqual({ weekday: 1, hour: 18, posts: 1, avgInteractions: 300 })
  })

  it('cuts a long caption without splitting an emoji, so the card stores as valid JSON', () => {
    const caption = `${'a'.repeat(279)}🔥 lanjut`
    const [ranked] = digestAnalytics([post('x', 19, 19, 10, 100, { caption })], 30).top
    expect(ranked.caption.isWellFormed()).toBe(true)
    expect(ranked.caption.endsWith('🔥')).toBe(true)
  })

  it('compares formats and totals', () => {
    const digest = digestAnalytics(posts, 30)
    expect(digest.formats.map((format) => [format.format, format.posts])).toEqual([['carousel', 4], ['reels', 1]])
    expect(digest.summary).toMatchObject({ postCount: 5, interactions: 560 })
    expect(formatOf({ mediaType: 'IMAGE', productType: 'FEED' })).toBe('foto')
  })
})
