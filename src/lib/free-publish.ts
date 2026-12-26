import 'server-only'
import type { Locale } from '@/i18n/locale-config'
import { trialStatus } from './ai'
import { trialLimits } from './app-settings'
import { trialLimitMessage } from './billing-options'
import { db, unwrap } from './supabase'

/**
 * A user without a paid period may have Admin's `publish` limit of scheduled Instagram posts published by the worker, in
 * total. The worker takes one when it is about to publish and gives it back when the attempt fails; scheduling only
 * refuses a post that could never go out, so a user doesn't line up posts that will fail.
 */
const COUNTER = 'publish'

/** Takes one free automatic post; false when they are used up. */
export async function takeFreePublish(userId: string): Promise<boolean> {
  return unwrap(await db().rpc('reserve_trial_use', { p_user_id: userId, p_task: COUNTER, p_limit: (await trialLimits()).publish })) === true
}

/** Gives back the free post an attempt took and didn't publish. */
export async function returnFreePublish(userId: string): Promise<void> {
  unwrap(await db().rpc('release_trial_use', { p_user_id: userId, p_task: COUNTER }))
}

/** Free automatic posts still open: what was published, and what already waits for the worker, count against them. */
export const freePublishesLeft = (limit: number, used: number, waiting: number) => Math.max(0, limit - used - waiting)

/**
 * Why `postId` can't be scheduled on the free plan, or null: the paywall's answer once the free posts are used up or
 * all taken by other scheduled posts. A paying user is never refused.
 */
export async function freePublishProblem(userId: string, postId: string | null, locale: Locale = 'id'): Promise<string | null> {
  const status = await trialStatus(userId)
  if (!status) return null
  let waiting = db()
    .from('posts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('instagram_enabled', true)
    .in('status', ['scheduled', 'publishing'])
  if (postId) waiting = waiting.neq('id', postId)
  const { count, error } = await waiting
  if (error || count === null) throw new Error(`Supabase: ${error?.message || 'jumlah posting terjadwal tidak terbaca'}`)
  return freePublishesLeft(status.limits.publish, status.publishUsed, count) > 0 ? null : trialLimitMessage(locale)
}
