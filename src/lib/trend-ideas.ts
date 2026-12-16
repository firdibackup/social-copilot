import 'server-only'
import { describeError } from './errors'
import { db, unwrap } from './supabase'
import { screenTrends } from './trend-ai'
import { chunkByLength, fairPick, parseFeed, TREND_FEEDS, type FeedItem } from './trend-feeds'
import {
  freeTrendIdeas, isTrendCategory, jakartaDayStart, TREND_MAX_AGE_HOURS, trendWork, type TrendIdea, type TrendWork,
} from './trend-options'
import { fetchPublic } from './web-fetch'
import { jakartaDate } from './sales-moments'

/** A run every hour; the worker looks every few minutes whether one is due. */
export const TREND_RUN_EVERY_MS = 60 * 60_000
/** Stories older than this aren't judged: the list is about what is happening now. */
const FRESH_HOURS = 36
/** At most this many new stories are judged per run (shared across feeds, `fairPick`), in batches the model answers reliably. */
const MAX_PER_RUN = 90
const BATCH = 15
/** A story below this score isn't worth an owner's time. */
const MIN_SCORE = 45
const FEED_MAX_BYTES = 2_000_000
const KEEP_DAYS = 7

interface TrendRow {
  id: string
  url: string
  title: string
  summary: string
  angle: string
  category: string
  score: number
  source: string
  published_at: string
  image_url: string | null
}

const TREND_COLUMNS = 'id, url, title, summary, angle, category, score, source, published_at, image_url'

const toIdea = (row: TrendRow, made: boolean, work: TrendWork | null = null): TrendIdea => ({
  id: row.id,
  url: row.url,
  title: row.title,
  summary: row.summary,
  angle: row.angle,
  category: isTrendCategory(row.category) ? row.category : 'umum',
  score: row.score,
  source: row.source,
  publishedAt: row.published_at,
  imageUrl: row.image_url ?? null,
  made,
  work,
})

export interface TrendList {
  ideas: TrendIdea[]
  total: number
  /** Ideas left out for an owner without a paid period. */
  lockedCount: number
  lastRunAt: string | null
}

/** Today's ideas for an owner without a paid period (`freeTrendIdeas`): the same three all day, on the list and at "Buat carousel". */
async function freeTrendRows(now: Date): Promise<TrendRow[]> {
  const since = new Date(jakartaDayStart(now.getTime()) - TREND_MAX_AGE_HOURS * 3_600_000).toISOString()
  const rows = unwrap(await db().from('trend_ideas').select(`${TREND_COLUMNS}, created_at`)
    .gte('published_at', since).order('published_at', { ascending: false }).limit(1000)) as (TrendRow & { created_at: string })[]
  return freeTrendIdeas(rows.map((row) => ({ ...row, publishedAt: row.published_at, createdAt: row.created_at })), now.getTime())
}

/**
 * The page's list: every idea of the last three days for a paying owner, today's three for everyone else (the rest
 * are only counted, so they never reach the browser).
 */
export async function listTrendIdeas(userId: string, accountId: string, paid: boolean, now = new Date()): Promise<TrendList> {
  const since = new Date(now.getTime() - TREND_MAX_AGE_HOURS * 3_600_000).toISOString()
  const [rows, run] = await Promise.all([
    db().from('trend_ideas').select(`${TREND_COLUMNS}`)
      .gte('published_at', since).order('published_at', { ascending: false }).limit(500),
    db().from('trend_runs').select('finished_at').not('finished_at', 'is', null).order('started_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  const all = unwrap(rows) as TrendRow[]
  const shown = paid ? all : await freeTrendRows(now)
  const shownIds = new Set(shown.map((row) => row.id))
  // All of the account's uses, not `.in()` the shown ids: a paying owner's hundreds of ids would make the GET too long
  // for the gateway. Uses go with their idea after a week, so the list stays short.
  const used = shown.length
    ? new Set((unwrap(await db().from('trend_idea_uses').select('trend_id').eq('user_id', userId)
      .eq('account_id', accountId)) as { trend_id: string }[]).map((row) => row.trend_id))
    : new Set<string>()
  const work = used.size ? await accountTrendWork(userId, accountId) : new Map<string, TrendWork>()
  return {
    ideas: shown.map((row) => toIdea(row, used.has(row.id), work.get(row.id))),
    total: all.length,
    lockedCount: all.filter((row) => !shownIds.has(row.id)).length,
    lastRunAt: (unwrap(run) as { finished_at: string } | null)?.finished_at ?? null,
  }
}

/** The account's boosted stories and where each one continues in Buat. */
async function accountTrendWork(userId: string, accountId: string): Promise<Map<string, TrendWork>> {
  const ideas = unwrap(await db().from('content_ideas').select('id, trend_id').eq('user_id', userId).eq('account_id', accountId)
    .not('trend_id', 'is', null).order('created_at', { ascending: false }).limit(100)) as { id: string; trend_id: string }[]
  if (ideas.length === 0) return new Map()
  return trendWork(ideas, unwrap(await db().from('content_jobs').select('idea_id, post_id, kind, status').eq('user_id', userId)
    .eq('account_id', accountId).in('idea_id', ideas.map((idea) => idea.id))) as Parameters<typeof trendWork>[1])
}

/** One idea for "Buat carousel", if it is still on the list. */
export async function getTrendIdea(id: string): Promise<TrendIdea | null> {
  const row = unwrap(await db().from('trend_ideas').select(`${TREND_COLUMNS}`)
    .eq('id', id).maybeSingle()) as TrendRow | null
  return row ? toIdea(row, false) : null
}

/**
 * Whether a free owner may open this idea: only today's three the page showed them. Recomputed, so a guessed id of a
 * locked idea doesn't open it; the three only change at midnight WIB.
 */
export async function isFreeTrendIdea(id: string, now = new Date()): Promise<boolean> {
  return (await freeTrendRows(now)).some((row) => row.id === id)
}

export async function markTrendUsed(userId: string, accountId: string, trendId: string): Promise<void> {
  unwrap(await db().from('trend_idea_uses').upsert({ user_id: userId, account_id: accountId, trend_id: trendId },
    { onConflict: 'user_id,account_id,trend_id', ignoreDuplicates: true }))
}

/** Whether the hourly run is due: the last one started an hour ago or more (or never). */
export async function trendRunDue(now = Date.now()): Promise<boolean> {
  const row = unwrap(await db().from('trend_runs').select('started_at').order('started_at', { ascending: false }).limit(1).maybeSingle()) as
    { started_at: string } | null
  return !row || now - new Date(row.started_at).getTime() >= TREND_RUN_EVERY_MS
}

async function readFeeds(): Promise<FeedItem[]> {
  const results = await Promise.allSettled(TREND_FEEDS.map(async (feed) => {
    // detik's servers now and then hang on a request and answer the next one at once: one more try.
    const { bytes } = await fetchPublic(feed.url, FEED_MAX_BYTES).catch(() => fetchPublic(feed.url, FEED_MAX_BYTES))
    return parseFeed(new TextDecoder().decode(bytes), feed)
  }))
  results.forEach((result, i) => {
    if (result.status === 'rejected') console.error(`[ide-tren] feed ${TREND_FEEDS[i].url} gagal:`, describeError(result.reason))
  })
  return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
}

/** The URLs among `urls` already judged or listed. */
async function knownUrls(urls: string[]): Promise<Set<string>> {
  const known = new Set<string>()
  for (const chunk of chunkByLength(urls)) {
    const [seen, listed] = await Promise.all([
      db().from('trend_seen').select('url').in('url', chunk),
      db().from('trend_ideas').select('url').in('url', chunk),
    ])
    for (const row of [...(unwrap(seen) as { url: string }[]), ...(unwrap(listed) as { url: string }[])]) known.add(row.url)
  }
  return known
}

/**
 * The hourly run: read the feeds, judge the new stories in batches, store the good ones, forget week-old rows.
 * A batch the model answers badly is skipped and its stories are judged again next hour.
 */
export async function refreshTrendIdeas(now = new Date()): Promise<number> {
  const run = unwrap(await db().from('trend_runs').insert({}).select('id').single()) as { id: string }
  let added = 0
  try {
    const fresh = now.getTime() - FRESH_HOURS * 3_600_000
    const byUrl = new Map<string, FeedItem>()
    for (const item of await readFeeds()) {
      const time = new Date(item.publishedAt).getTime()
      if (time >= fresh && time <= now.getTime() + 3_600_000 && !byUrl.has(item.url)) byUrl.set(item.url, item)
    }
    const known = await knownUrls([...byUrl.keys()])
    const todo = fairPick([...byUrl.values()].filter((item) => !known.has(item.url)), MAX_PER_RUN)
    const today = jakartaDate(now)
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH)
      let judged
      try {
        judged = await screenTrends(batch, today)
      } catch (error) {
        console.error('[ide-tren] satu batch gagal dinilai, dicoba lagi jam berikutnya:', describeError(error))
        continue
      }
      const kept = judged.filter((entry) => entry.keep && entry.score >= MIN_SCORE).map((entry) => {
        const item = batch[entry.index]
        return {
          url: item.url, title: item.title, summary: entry.summary, angle: entry.angle, category: entry.category,
          score: entry.score, source: item.source, published_at: item.publishedAt, image_url: item.imageUrl,
        }
      })
      if (kept.length) {
        const inserted = unwrap(await db().from('trend_ideas').upsert(kept, { onConflict: 'url', ignoreDuplicates: true }).select('id')) as { id: string }[]
        added += inserted.length
      }
      const seen = judged.map((entry) => ({ url: batch[entry.index].url }))
      if (seen.length) unwrap(await db().from('trend_seen').upsert(seen, { onConflict: 'url', ignoreDuplicates: true }))
    }
    const old = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString()
    await Promise.all([
      db().from('trend_ideas').delete().lt('published_at', old),
      db().from('trend_seen').delete().lt('seen_at', old),
      db().from('trend_runs').delete().lt('started_at', new Date(now.getTime() - 30 * 86_400_000).toISOString()),
    ])
    unwrap(await db().from('trend_runs').update({ finished_at: new Date().toISOString(), added }).eq('id', run.id))
    return added
  } catch (error) {
    await db().from('trend_runs').update({ error: describeError(error).slice(0, 500) }).eq('id', run.id)
    throw error
  }
}
