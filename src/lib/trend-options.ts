/*
 * Boost FYP (/boost): what the page and the worker share about trend ideas. Client-safe: no server imports.
 */

export const TREND_CATEGORIES = ['umkm', 'kuliner', 'fashion', 'teknologi', 'gaya_hidup', 'viral', 'olahraga', 'dunia', 'umum'] as const
export type TrendCategory = (typeof TREND_CATEGORIES)[number]

export const isTrendCategory = (value: unknown): value is TrendCategory =>
  typeof value === 'string' && (TREND_CATEGORIES as readonly string[]).includes(value)

export const TREND_SORTS = ['smart', 'latest', 'score'] as const
export type TrendSort = (typeof TREND_SORTS)[number]

/** Owners without a paid period see this many ideas; the rest are counted, not sent. */
export const FREE_TREND_LIMIT = 3

/** Ideas older than this leave the page (and are deleted by the worker a while later). */
export const TREND_MAX_AGE_HOURS = 72

export interface TrendIdea {
  id: string
  url: string
  title: string
  summary: string
  angle: string
  category: TrendCategory
  score: number
  source: string
  publishedAt: string
  /** The outlet's thumbnail from its feed, shown from its own server; null when the feed had none. */
  imageUrl: string | null
  /** The owner already turned it into a carousel. */
  made: boolean
  /** What the account has of this story, to go on with instead of starting a second one. */
  work: TrendWork | null
}

export interface TrendWork { href: string; done: boolean }

/**
 * Where each boosted story continues: its post when Buat has one (done once the slides are ready), else the idea that
 * still waits in Buat. `ideas` is newest first, and a finished carousel wins over a newer try that isn't.
 */
export function trendWork(
  ideas: readonly { id: string; trend_id: string }[],
  jobs: readonly { idea_id: string; post_id: string; kind: string; status: string }[],
): Map<string, TrendWork> {
  const jobOf = new Map(jobs.map((job) => [job.idea_id, job]))
  const work = new Map<string, TrendWork>()
  for (const idea of ideas) {
    const job = jobOf.get(idea.id)
    const done = job?.kind === 'content' && job.status === 'ready'
    if (work.has(idea.trend_id) && (!done || work.get(idea.trend_id)!.done)) continue
    work.set(idea.trend_id, { href: job ? `/buat?id=${job.post_id}` : `/buat?ide=${idea.id}`, done })
  }
  return work
}

const hoursSince = (iso: string, now: number) => Math.max(0, (now - new Date(iso).getTime()) / 3_600_000)

/**
 * Rekomendasi: the AI's score, worth less as the story ages (about 10 points a day), so a strong story from this
 * morning beats a slightly stronger one from two days ago.
 */
export const smartRank = (idea: Pick<TrendIdea, 'score' | 'publishedAt'>, now: number) => idea.score - hoursSince(idea.publishedAt, now) * 0.4

export function sortTrendIdeas<T extends Pick<TrendIdea, 'score' | 'publishedAt'>>(ideas: readonly T[], sort: TrendSort, now: number): T[] {
  const time = (idea: T) => new Date(idea.publishedAt).getTime()
  const compare: Record<TrendSort, (a: T, b: T) => number> = {
    smart: (a, b) => smartRank(b, now) - smartRank(a, now) || time(b) - time(a),
    latest: (a, b) => time(b) - time(a) || b.score - a.score,
    score: (a, b) => b.score - a.score || time(b) - time(a),
  }
  return [...ideas].sort(compare[sort])
}

const JAKARTA_OFFSET_MS = 7 * 3_600_000
const DAY_MS = 86_400_000

/** Midnight in Jakarta (WIB, no daylight saving) that began the day of `now`, in ms. */
export const jakartaDayStart = (now: number) => Math.floor((now + JAKARTA_OFFSET_MS) / DAY_MS) * DAY_MS - JAKARTA_OFFSET_MS

/**
 * The ideas an owner without a paid period gets today: the best of those found before midnight WIB, ranked as at
 * midnight, so the three stay the same all day and the list and "Buat carousel" agree. A day with fewer adds the
 * first ideas found today, in the order they came. `ideas` must reach back TREND_MAX_AGE_HOURS before that midnight.
 */
export function freeTrendIdeas<T extends Pick<TrendIdea, 'id' | 'score' | 'publishedAt'> & { createdAt: string }>(ideas: readonly T[], now: number): T[] {
  const day = jakartaDayStart(now)
  const since = day - TREND_MAX_AGE_HOURS * 3_600_000
  const found = (idea: T) => new Date(idea.createdAt).getTime()
  const picks = sortTrendIdeas(ideas.filter((idea) => found(idea) < day && new Date(idea.publishedAt).getTime() >= since), 'smart', day)
    .slice(0, FREE_TREND_LIMIT)
  const today = ideas.filter((idea) => found(idea) >= day)
    .sort((a, b) => found(a) - found(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return [...picks, ...today.slice(0, FREE_TREND_LIMIT - picks.length)]
}

/** Search over the title, summary, angle and source, every word required, accents and case ignored. */
export function matchesTrendQuery(idea: Pick<TrendIdea, 'title' | 'summary' | 'angle' | 'source'>, query: string): boolean {
  const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = fold([idea.title, idea.summary, idea.angle, idea.source].join(' '))
  return words.every((word) => haystack.includes(word))
}
