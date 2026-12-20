import { engagementRate, summarize, type Summary } from './analytics-metrics'
import { truncate } from './content-basics'

/** What Mimo reads of one post: never its signed thumbnail link. */
export interface InsightPost {
  mediaId: string
  mediaType: string
  productType: string | null
  caption: string
  permalink: string | null
  postedAt: Date
  views: number | null
  reach: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saved: number | null
  totalInteractions: number | null
}

export const INSIGHT_SORTS = ['interactions', 'engagement', 'views', 'saved', 'shares', 'comments'] as const
export type InsightSort = (typeof INSIGHT_SORTS)[number]

/** One post as Mimo and its card see it. */
export interface RankedPost {
  mediaId: string
  format: string
  caption: string
  permalink: string | null
  /** WIB, YYYY-MM-DDTHH:mm. */
  postedAt: string
  views: number | null
  interactions: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saved: number | null
  /** Interactions per view, 0–1. */
  engagementRate: number | null
}

/** A WIB weekday (1 = Monday … 7 = Sunday) and hour bucket that did well, with how many posts back it. */
export interface TimeSlot {
  weekday: number | null
  /** The bucket's first hour, WIB; buckets are BUCKET_HOURS wide. */
  hour: number
  posts: number
  avgInteractions: number
}

export interface FormatStat {
  format: string
  posts: number
  avgInteractions: number | null
  engagementRate: number | null
}

export interface AnalyticsDigest {
  days: number
  sort: InsightSort
  summary: Summary
  top: RankedPost[]
  low: RankedPost[]
  /** Best hours of the day across the range, and best weekday + hour pairs. */
  bestHours: TimeSlot[]
  bestDays: TimeSlot[]
  formats: FormatStat[]
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000
export const BUCKET_HOURS = 3
const CAPTION_LENGTH = 280

const wib = (date: Date) => new Date(date.getTime() + WIB_OFFSET_MS)

/** carousel, reels, foto, video: what an owner calls the post. */
export function formatOf(post: Pick<InsightPost, 'mediaType' | 'productType'>): string {
  if (post.productType === 'REELS') return 'reels'
  if (post.mediaType === 'CAROUSEL_ALBUM') return 'carousel'
  if (post.mediaType === 'VIDEO') return 'video'
  return 'foto'
}

function scoreOf(post: InsightPost, sort: InsightSort): number | null {
  switch (sort) {
    case 'interactions': return post.totalInteractions
    case 'engagement': return engagementRate(post.totalInteractions, post.views)
    case 'views': return post.views
    case 'saved': return post.saved
    case 'shares': return post.shares
    case 'comments': return post.comments
  }
}

function ranked(post: InsightPost): RankedPost {
  return {
    mediaId: post.mediaId,
    format: formatOf(post),
    // By code point: a cut through an emoji leaves half a surrogate pair, which jsonb refuses to store.
    caption: truncate(post.caption.replace(/\s+/g, ' ').trim(), CAPTION_LENGTH),
    permalink: post.permalink,
    postedAt: wib(post.postedAt).toISOString().slice(0, 16),
    views: post.views,
    interactions: post.totalInteractions,
    likes: post.likes,
    comments: post.comments,
    shares: post.shares,
    saved: post.saved,
    engagementRate: engagementRate(post.totalInteractions, post.views),
  }
}

const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null)

/** Average interactions per time bucket, best first; a bucket needs `minPosts` posts so one lucky post can't lead. */
function bestSlots(posts: InsightPost[], key: (at: Date) => { weekday: number | null; hour: number }, minPosts: number, limit: number): TimeSlot[] {
  const buckets = new Map<string, { weekday: number | null; hour: number; values: number[] }>()
  for (const post of posts) {
    if (post.totalInteractions === null) continue
    const slot = key(wib(post.postedAt))
    const id = `${slot.weekday}-${slot.hour}`
    const bucket = buckets.get(id) ?? { ...slot, values: [] }
    bucket.values.push(post.totalInteractions)
    buckets.set(id, bucket)
  }
  return [...buckets.values()]
    .filter((bucket) => bucket.values.length >= minPosts)
    .map(({ weekday, hour, values }) => ({ weekday, hour, posts: values.length, avgInteractions: Math.round(average(values) ?? 0) }))
    .sort((a, b) => b.avgInteractions - a.avgInteractions || b.posts - a.posts)
    .slice(0, limit)
}

const bucketHour = (at: Date) => Math.floor(at.getUTCHours() / BUCKET_HOURS) * BUCKET_HOURS
const isoWeekday = (at: Date) => ((at.getUTCDay() + 6) % 7) + 1

/**
 * What Mimo needs to reason about the account's own numbers: the totals, the posts that did best and worst by
 * `sort`, when posts did best (WIB) and how each format does. Pure: `posts` are the stored rows of the range.
 */
export function digestAnalytics(posts: readonly InsightPost[], days: number, sort: InsightSort = 'interactions', limit = 5): AnalyticsDigest {
  const scored = posts.flatMap((post) => {
    const score = scoreOf(post, sort)
    return score === null ? [] : [{ post, score }]
  }).sort((a, b) => b.score - a.score)
  const top = scored.slice(0, limit)
  const lowCount = Math.min(3, Math.max(scored.length - top.length, 0))
  const low = scored.slice(scored.length - lowCount).reverse()
  const withNumbers = posts.filter((post) => post.totalInteractions !== null)
  // With few posts each bucket is one post: still a hint, and `posts` tells Mimo how thin it is.
  const minPosts = withNumbers.length >= 12 ? 2 : 1
  const formats = [...new Set(posts.map(formatOf))].map((format): FormatStat => {
    const group = posts.filter((post) => formatOf(post) === format)
    const stats = summarize(group)
    const interactions = group.flatMap((post) => (post.totalInteractions === null ? [] : [post.totalInteractions]))
    const avg = average(interactions)
    return { format, posts: group.length, avgInteractions: avg === null ? null : Math.round(avg), engagementRate: stats.engagementRate }
  }).sort((a, b) => (b.avgInteractions ?? -1) - (a.avgInteractions ?? -1))
  return {
    days,
    sort,
    summary: summarize(posts),
    top: top.map(({ post }) => ranked(post)),
    low: low.map(({ post }) => ranked(post)),
    bestHours: bestSlots([...posts], (at) => ({ weekday: null, hour: bucketHour(at) }), minPosts, 3),
    bestDays: bestSlots([...posts], (at) => ({ weekday: isoWeekday(at), hour: bucketHour(at) }), minPosts, 3),
    formats,
  }
}
