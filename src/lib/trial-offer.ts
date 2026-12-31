import 'server-only'
import { cacheLife, cacheTag } from 'next/cache'
import { ConfigError, describeError } from './errors'
import { db, unwrap } from './supabase'
import { readTrialLimits } from './trial-limits-options'
import { NO_TRIAL_OFFER, trialOffer, type TrialOffer } from './trial-offer-options'

/** Tag of the cached numbers the public pages show; saving Admin › Paket gratis expires it. */
export const TRIAL_OFFER_TAG = 'trial-offer'

async function cachedTrialOffer(): Promise<TrialOffer> {
  'use cache'
  cacheLife('minutes')
  cacheTag(TRIAL_OFFER_TAG)
  // Not trialLimits(): that answers a failed read with the code's defaults, which would then be advertised.
  return trialOffer(readTrialLimits(unwrap(await db().from('app_settings').select('*').maybeSingle())))
}

/** What the public pages promise a new account (Admin › Paket gratis). Unreadable, their copy leaves the numbers out. */
export async function getTrialOffer(): Promise<TrialOffer> {
  return cachedTrialOffer().catch((error) => {
    if (!(error instanceof ConfigError)) console.error('[jatah gratis] gagal dibaca, teks publik tanpa angka:', describeError(error))
    return NO_TRIAL_OFFER
  })
}
