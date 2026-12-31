import 'server-only'
import { cacheLife, cacheTag } from 'next/cache'
import { ConfigError, describeError } from './errors'
import { db, unwrap } from './supabase'
import { readTrialLimits } from './trial-limits-options'
import { NO_TRIAL_OFFER, trialOffer, type TrialOffer } from './trial-offer-options'

/** Tag of the cached numbers the public pages show; saving Admin › Paket gratis expires it. */
export const TRIAL_OFFER_TAG = 'trial-offer'

/**
 * What the public pages promise a new account (Admin › Paket gratis). Unreadable, their copy leaves the numbers out:
 * trialLimits() would answer with the code's defaults, which would then be advertised. A failed read is answered here,
 * not thrown (an error leaving a cached function fails the build), and kept for seconds only.
 */
export async function getTrialOffer(): Promise<TrialOffer> {
  'use cache'
  cacheTag(TRIAL_OFFER_TAG)
  try {
    const offer = trialOffer(readTrialLimits(unwrap(await db().from('app_settings').select('*').maybeSingle())))
    cacheLife('minutes')
    return offer
  } catch (error) {
    if (!(error instanceof ConfigError)) console.error('[jatah gratis] gagal dibaca, teks publik tanpa angka:', describeError(error))
    cacheLife('seconds')
    return NO_TRIAL_OFFER
  }
}
