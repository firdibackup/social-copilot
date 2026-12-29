import 'server-only'
import { remainingCredits, trialStatus } from '../ai'
import { getBillingCatalog } from '../billing-catalog'
import { periodVideoDaily } from '../billing-catalog-options'
import { db, unwrap } from '../supabase'
import { VideoError } from './error'
import { dailyLimit } from './jobs'
import { DAILY_LIMITS, EXPORT_WINDOW_MS, type ExportCharge, type ExportTerms } from './options'

const DAY_MS = 86_400_000

/** The rule of `enqueue_video_job()`, told before the button is pressed: a failed or cancelled export takes none of the plan's, but every try counts for the server's own limit. */
function isFull(tries: readonly string[], perDay: number): boolean {
  const limit = dailyLimit('render', perDay)
  return tries.filter((status) => status !== 'failed' && status !== 'cancelled').length >= limit || tries.length >= Math.max(limit, DAILY_LIMITS.render)
}

/** What an export is charged as: `last` is the project's newest finished one that wasn't a repeat, `repeats` how many followed it. */
export function exportCharge({ last, repeats, reel, trialRepeats, now }: { last: Date | null; repeats: number; reel: boolean; trialRepeats: number | null; now: Date }): ExportCharge {
  if (last && now.getTime() - last.getTime() < EXPORT_WINDOW_MS && (trialRepeats === null || repeats < trialRepeats)) return 'repeat'
  // A Reels made from a story was paid for with its first export in it.
  if (!last && reel) return 'reel'
  return trialRepeats === null ? 'paid' : 'trial'
}

/**
 * What exporting this project costs its owner now. Asked by the dialog, by the request and again by the worker, whose
 * answer is the one that is charged.
 */
export async function exportTerms(userId: string, projectId: string): Promise<ExportTerms> {
  const [trial, { catalog }, renders, reels, today] = await Promise.all([
    trialStatus(userId), getBillingCatalog(),
    db().from('video_jobs').select('charge, finished_at').eq('user_id', userId).eq('project_id', projectId).eq('kind', 'render').eq('status', 'ready')
      .not('charge', 'is', null).order('finished_at', { ascending: false }).limit(200),
    db().from('video_jobs').select('id').eq('user_id', userId).eq('project_id', projectId).eq('kind', 'reel').eq('status', 'ready').limit(1),
    db().from('video_jobs').select('status').eq('user_id', userId).eq('kind', 'render').gt('created_at', new Date(Date.now() - DAY_MS).toISOString()).limit(1000),
  ])
  const tries = (unwrap(today) as { status: string }[]).map((row) => row.status)
  const rows = unwrap(renders) as { charge: ExportCharge; finished_at: string }[]
  const newest = rows.findIndex((row) => row.charge !== 'repeat')
  const last = newest < 0 ? null : new Date(rows[newest].finished_at)
  const charge = exportCharge({
    last, repeats: Math.max(0, newest), reel: (unwrap(reels) as unknown[]).length > 0, trialRepeats: trial ? trial.limits.videoRepeats : null, now: new Date(),
  })
  const free = charge === 'repeat' || charge === 'reel'
  const until = charge === 'repeat' && last ? new Date(last.getTime() + EXPORT_WINDOW_MS).toISOString() : null
  if (trial) {
    const { videos, videoSeconds, videoRepeats, videoDays } = trial.limits
    const used = unwrap(await db().from('trial_usage').select('used').eq('user_id', userId).eq('task', 'videos').maybeSingle()) as { used: number } | null
    const kept = !rows.some((row) => row.charge === 'trial') || rows.some((row) => row.charge === 'paid')
    return {
      charge, cost: free ? 0 : 1, left: Math.max(0, videos - (used?.used ?? 0)), until, perDay: DAILY_LIMITS.render, full: isFull(tries, DAILY_LIMITS.render),
      trial: { maxSeconds: videoSeconds, repeats: charge === 'repeat' ? videoRepeats - newest : videoRepeats, days: videoDays, videos,
        deleteAt: kept ? null : new Date(Date.parse(rows[0].finished_at) + videoDays * DAY_MS).toISOString() },
    }
  }
  const { remaining, period } = await remainingCredits(userId)
  const perDay = periodVideoDaily(catalog, period?.plan)
  return { charge, cost: free ? 0 : catalog.rates.video_export, left: remaining, until, perDay, full: isFull(tries, perDay), trial: null }
}

/** A free account's video has a length limit of its own; a Reels from a story was made at the length it has. */
export function assertExportLength(terms: ExportTerms, durationMs: number): void {
  if (terms.trial && terms.charge !== 'reel' && durationMs > terms.trial.maxSeconds * 1000) throw new VideoError('trial_length')
}
