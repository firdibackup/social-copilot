import type { TrendCategory } from './trend-options'

/*
 * Viral di TikTok (a tab of Boost FYP): what the page and the video worker share. Client-safe: no server imports.
 *
 * TikTok gives no list of what is trending in Indonesia to a visitor without an account, and no number of views. So
 * "viral" here means: liked fast, on its public pages about these topics.
 */

/** The topics whose pages are read in turn. Each one led to a page of its own with fresh Indonesian films (29 Dec 2026). */
export const TIKTOK_TOPICS = [
  'viral hari ini', 'berita ekonomi', 'jajanan viral', 'kuliner', 'trend tiktok viral', 'umkm', 'berita viral hari ini', 'outfit viral', 'timnas indonesia', 'rumah minimalis',
  'berita terkini hari ini', 'coffee shop viral', 'harga emas hari ini', 'fakta unik', 'baju viral', 'parenting', 'otomotif', 'wisata jogja', 'sejarah indonesia',
] as const

/** Films posted longer ago than this aren't "now" any more; they leave the list and the database. */
export const TIKTOK_MAX_AGE_DAYS = 7

export interface TikTokTrend {
  id: string
  url: string
  maker: string
  caption: string
  title: string
  summary: string
  angle: string
  category: TrendCategory
  likes: number
  comments: number | null
  thumbUrl: string | null
  postedAt: string
  seenAt: string
}

/** What a film gives a reel to tell, in the AI's own words, and what its subject is looked up under ('' for none). */
export interface Material { material: string; subject: string }
export type ReadTrend = TikTokTrend & Material

export interface TikTokTrendCard extends TikTokTrend {
  /** The brand's pillar it fits, null for none. */
  pillarId: string | null
  /** Asked for with the current pillars. Until then `pillarId` says nothing. */
  matched: boolean
  made: boolean
}

export interface TikTokTrendList {
  trends: TikTokTrendCard[]
  lastRunAt: string | null
}

/** TikTok's ids carry the second the film was posted in their upper 32 bits; null for one that can't be a date. */
export function postedAt(videoId: string, now: number): Date | null {
  if (!/^\d{15,20}$/.test(videoId)) return null
  const ms = Number(BigInt(videoId) >> BigInt(32)) * 1000
  return ms > Date.UTC(2016, 0) && ms <= now + 3_600_000 ? new Date(ms) : null
}

/** Likes an hour from the moment it was posted until its numbers were read: the only measure of speed the page allows. */
export function likesPerHour(trend: Pick<TikTokTrend, 'likes' | 'postedAt' | 'seenAt'>): number {
  const hours = (new Date(trend.seenAt).getTime() - new Date(trend.postedAt).getTime()) / 3_600_000
  return Math.round(trend.likes / Math.max(1, hours))
}

/** This run's topics: every run takes the next `count`, so no page is asked for more often than needed. */
export function topicsOf(run: number, count: number): string[] {
  return Array.from({ length: count }, (_, at) => TIKTOK_TOPICS[(run * count + at) % TIKTOK_TOPICS.length])
}
