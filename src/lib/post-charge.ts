import 'server-only'
import { AiLimitError, quotaSpentMessage, remainingCredits, trialCredits, TrialLimitError } from './ai'
import { getCurrentPeriod } from './billing'
import type { ContentJob } from './content-jobs'
import { allPicturesLost } from './lost-pictures'
import { db, unwrap } from './supabase'

/*
 * What a post paid for its caption and images, given back while the image service made none of them, and taken once
 * when a retry starts again. The reservation itself (credit_reservations) says which of the two holds, so neither
 * step can happen twice.
 */

/** Notes on the job which reservation pays for its post. Only the attempt that still holds the job. */
export async function keepPostCharge(job: ContentJob, reservation: string): Promise<void> {
  unwrap(await db().from('content_jobs').update({ payload: { ...job.payload, charge: reservation } })
    .eq('post_id', job.post_id).eq('lease', job.lease))
}

const chargeOf = async (userId: string, postId: string): Promise<string | null> => {
  const job = unwrap(await db().from('content_jobs').select('payload').eq('user_id', userId).eq('post_id', postId)
    .maybeSingle()) as Pick<ContentJob, 'payload'> | null
  return job?.payload.charge ?? null
}

/** Gives the post's credits back once every one of its images failed through no fault of the owner's. */
export async function returnPostCharge(userId: string, postId: string): Promise<void> {
  const slides = unwrap(await db().from('post_slides').select('status, error').eq('user_id', userId)
    .eq('post_id', postId)) as { status: string; error: string | null }[]
  if (!allPicturesLost(slides)) return
  const charge = await chargeOf(userId, postId)
  if (charge) unwrap(await db().from('credit_reservations').update({ status: 'released' }).eq('id', charge).eq('user_id', userId).eq('status', 'charged'))
}

/** Takes the returned credits again before a retry, or throws the limit when there is no room for them any more. */
export async function chargePostAgain(userId: string, postId: string): Promise<void> {
  const charge = await chargeOf(userId, postId)
  if (!charge) return
  const row = unwrap(await db().from('credit_reservations').select('status, cost, cycle_start').eq('id', charge).eq('user_id', userId)
    .maybeSingle()) as { status: string; cost: number; cycle_start: string } | null
  if (row?.status !== 'released') return
  const period = await getCurrentPeriod(userId)
  const trial = Date.parse(row.cycle_start) === 0
  // A post from an earlier period, or from the trial of someone who pays now, weighs on no quota of today.
  if (trial && !period && (await trialCredits(userId)) === 0) throw new TrialLimitError()
  if (!trial && period && Date.parse(row.cycle_start) >= period.start.getTime() && (await remainingCredits(userId)).remaining < row.cost) {
    throw new AiLimitError(quotaSpentMessage(period))
  }
  unwrap(await db().from('credit_reservations').update({ status: 'charged' }).eq('id', charge).eq('user_id', userId).eq('status', 'released'))
}
