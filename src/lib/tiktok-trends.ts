import 'server-only'
import { describeError } from './errors'
import { jakartaDate } from './sales-moments'
import type { ContentLanguage } from './ai-language'
import type { ContentStrategy } from './strategy-options'
import { db, unwrap } from './supabase'
import { judgeTikToks, matchPillars } from './tiktok-trend-ai'
import { likesPerHour, postedAt, TIKTOK_MAX_AGE_DAYS, topicsOf, type TikTokTrend, type TikTokTrendCard, type TikTokTrendList } from './tiktok-trend-options'
import { isTrendCategory } from './trend-options'
import { searchTikTok, type TikTokHit } from './video/tiktok'

/** How often the topic pages are looked at, and how many of them each time: about 40 pages a day, one after another. */
export const RUN_EVERY_MS = 3 * 60 * 60_000
const TOPICS_PER_RUN = 7
/** Fewer likes than this say nothing about being popular. */
const MIN_LIKES = 1000
const MIN_SCORE = 45
/** At most this many new films are judged per run, the fastest first, in batches the model answers reliably. */
const MAX_PER_RUN = 45
const BATCH = 15
/** So many stand on the page, and so many are matched with a brand's pillars in one question. */
const LISTED = 60
const MATCHED = 30

interface Row {
  id: string; video_id: string; maker: string; caption: string; title: string; summary: string; angle: string; category: string
  likes: number; comments: number | null; thumb_url: string | null; posted_at: string; seen_at: string
}
const COLUMNS = 'id, video_id, maker, caption, title, summary, angle, category, likes, comments, thumb_url, posted_at, seen_at'

const toTrend = (row: Row): TikTokTrend => ({
  id: row.id, url: `https://www.tiktok.com/@${row.maker}/video/${row.video_id}`, maker: row.maker, caption: row.caption, title: row.title,
  summary: row.summary, angle: row.angle, category: isTrendCategory(row.category) ? row.category : 'umum', likes: row.likes, comments: row.comments,
  thumbUrl: row.thumb_url, postedAt: row.posted_at, seenAt: row.seen_at,
})

const oldest = (now: number) => new Date(now - TIKTOK_MAX_AGE_DAYS * 86_400_000).toISOString()

async function currentTrends(now: number): Promise<TikTokTrend[]> {
  const rows = unwrap(await db().from('tiktok_trends').select(COLUMNS).eq('kept', true).gte('posted_at', oldest(now))
    .order('posted_at', { ascending: false }).limit(500)) as Row[]
  return rows.map(toTrend).sort((a, b) => likesPerHour(b) - likesPerHour(a))
}

/** One trend still on the list, for "Jadikan Reels" and the worker that makes it. */
export async function getTikTokTrend(id: string): Promise<TikTokTrend | null> {
  const row = unwrap(await db().from('tiktok_trends').select(COLUMNS).eq('id', id).eq('kept', true).maybeSingle()) as Row | null
  return row && toTrend(row)
}

/** The pillars a match was made for: another strategy makes the match an old one. */
const pillarsKey = (strategy: Pick<ContentStrategy, 'pillars'> | null) => (strategy?.pillars ?? []).map((pillar) => pillar.id).join(',').slice(0, 500)

interface Fit { trend_id: string; pillars: string | null; pillar_id: string | null; angle: string | null; hidden: boolean; made: boolean }

/** The fastest films of the week for one account, without those it put away. */
export async function listTikTokTrends(userId: string, accountId: string, strategy: ContentStrategy | null, now = Date.now()): Promise<TikTokTrendList> {
  const [trends, fits, run] = await Promise.all([
    currentTrends(now),
    db().from('tiktok_trend_fits').select('trend_id, pillars, pillar_id, angle, hidden, made').eq('user_id', userId).eq('account_id', accountId),
    db().from('tiktok_trend_runs').select('finished_at').not('finished_at', 'is', null).order('started_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  const fitOf = new Map((unwrap(fits) as Fit[]).map((fit) => [fit.trend_id, fit]))
  const key = pillarsKey(strategy)
  return {
    trends: trends.filter((trend) => !fitOf.get(trend.id)?.hidden).slice(0, LISTED).map((trend): TikTokTrendCard => {
      const fit = fitOf.get(trend.id)
      const matched = !!key && fit?.pillars === key
      return { ...trend, angle: (matched && fit.angle) || trend.angle, pillarId: matched ? fit.pillar_id : null, matched, made: !!fit?.made }
    }),
    lastRunAt: (unwrap(run) as { finished_at: string } | null)?.finished_at ?? null,
  }
}

/** Matches up to `MATCHED` films on the account's list with its pillars. How many are left to match after it. */
export async function matchTikTokTrends(userId: string, accountId: string, strategy: ContentStrategy, language: ContentLanguage): Promise<number> {
  const open = (await listTikTokTrends(userId, accountId, strategy)).trends.filter((trend) => !trend.matched)
  const asked = open.slice(0, MATCHED)
  if (!asked.length) return 0
  const matches = await matchPillars(asked, strategy, language)
  unwrap(await db().from('tiktok_trend_fits').upsert(matches.map(({ index, pillarId, angle }) => ({
    user_id: userId, account_id: accountId, trend_id: asked[index].id, pillars: pillarsKey(strategy), pillar_id: pillarId, angle: angle || null,
  })), { onConflict: 'user_id,account_id,trend_id' }))
  return open.length - asked.length
}

/** Put away, or made into something: only this account sees the difference. */
export async function markTikTokTrend(userId: string, accountId: string, trendId: string, mark: { hidden: boolean } | { made: true }): Promise<void> {
  unwrap(await db().from('tiktok_trend_fits').upsert({ user_id: userId, account_id: accountId, trend_id: trendId, ...mark }, { onConflict: 'user_id,account_id,trend_id' }))
}

export async function tikTokRunDue(now = Date.now()): Promise<boolean> {
  const row = unwrap(await db().from('tiktok_trend_runs').select('started_at').order('started_at', { ascending: false }).limit(1).maybeSingle()) as { started_at: string } | null
  return !row || now - new Date(row.started_at).getTime() >= RUN_EVERY_MS
}

/** A film with everything known that the list needs: recent, liked enough, and dated by its own id. */
export function worthJudging(hits: readonly TikTokHit[], now: number): (TikTokHit & { videoId: string; likes: number; postedAt: Date })[] {
  const byId = new Map<string, TikTokHit & { videoId: string; likes: number; postedAt: Date }>()
  for (const hit of hits) {
    const videoId = hit.key.replace('tiktok:', '')
    const posted = postedAt(videoId, now)
    if (posted && hit.likes !== null && hit.likes >= MIN_LIKES && now - posted.getTime() < TIKTOK_MAX_AGE_DAYS * 86_400_000) {
      byId.set(videoId, { ...hit, videoId, likes: hit.likes, postedAt: posted })
    }
  }
  const speed = (hit: { likes: number; postedAt: Date }) => hit.likes / Math.max(1, (now - hit.postedAt.getTime()) / 3_600_000)
  return [...byId.values()].sort((a, b) => speed(b) - speed(a))
}

/**
 * One look at TikTok's public topic pages: what is new and liked fast is judged once and stored, what is known gets
 * its newest numbers. When TikTok refuses, the run ends there: nothing is tried to get past it.
 */
export async function collectTikTokTrends(signal: AbortSignal, now = Date.now()): Promise<number> {
  const run = unwrap(await db().from('tiktok_trend_runs').insert({}).select('id').single()) as { id: string }
  let added = 0
  let trouble = ''
  try {
    const hits: (TikTokHit & { topic: string })[] = []
    for (const topic of topicsOf(Math.floor(now / RUN_EVERY_MS), TOPICS_PER_RUN)) {
      const answer = await searchTikTok(topic, signal).catch((error: unknown) => {
        signal.throwIfAborted()
        trouble = describeError(error)
        console.error(`[tren-tiktok] halaman "${topic}" gagal:`, trouble)
        return { refused: false, hits: [] }
      })
      if (answer.refused) { trouble = 'ditolak TikTok'; break }
      hits.push(...answer.hits.map((hit) => ({ ...hit, topic })))
    }
    const films = worthJudging(hits, now)
    const known = films.length ? unwrap(await db().from('tiktok_trends').select('video_id').in('video_id', films.map(({ videoId }) => videoId))) as { video_id: string }[] : []
    const knownIds = new Set(known.map((row) => row.video_id))
    const seenAt = new Date(now).toISOString()
    for (const film of films.filter(({ videoId }) => knownIds.has(videoId))) {
      unwrap(await db().from('tiktok_trends').update({ likes: film.likes, comments: film.comments, thumb_url: film.thumbUrl, seen_at: seenAt }).eq('video_id', film.videoId))
    }
    const fresh = films.filter(({ videoId }) => !knownIds.has(videoId)).slice(0, MAX_PER_RUN)
    for (let at = 0; at < fresh.length; at += BATCH) {
      const batch = fresh.slice(at, at + BATCH)
      const judged = await judgeTikToks(batch, jakartaDate(new Date(now)), signal).catch((error: unknown) => {
        signal.throwIfAborted()
        trouble = describeError(error)
        console.error('[tren-tiktok] satu batch gagal dinilai, dicoba lagi nanti:', trouble)
        return []
      })
      const rows = judged.map((entry) => {
        const film = batch[entry.index]
        const kept = entry.keep && entry.score >= MIN_SCORE
        return {
          video_id: film.videoId, maker: film.author.slice(1), caption: film.title, title: kept ? entry.title : '', summary: entry.summary, angle: entry.angle,
          category: entry.category, score: entry.score, likes: film.likes, comments: film.comments, thumb_url: film.thumbUrl,
          posted_at: film.postedAt.toISOString(), seen_at: seenAt, kept,
        }
      })
      if (rows.length) unwrap(await db().from('tiktok_trends').upsert(rows, { onConflict: 'video_id', ignoreDuplicates: true }))
      added += rows.filter(({ kept }) => kept).length
    }
    unwrap(await db().from('tiktok_trends').delete().lt('posted_at', oldest(now)))
    unwrap(await db().from('tiktok_trend_runs').delete().lt('started_at', new Date(now - 30 * 86_400_000).toISOString()))
    unwrap(await db().from('tiktok_trend_runs').update({ finished_at: new Date().toISOString(), added, error: trouble.slice(0, 500) || null }).eq('id', run.id))
    return added
  } catch (error) {
    await db().from('tiktok_trend_runs').update({ error: describeError(error).slice(0, 500) }).eq('id', run.id)
    throw error
  }
}
