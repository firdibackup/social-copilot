import 'server-only'
import { createHash } from 'node:crypto'
import { cookies } from 'next/headers'
import { after } from 'next/server'
import { ATTRIBUTION_COOKIE, parseAttribution } from './attribution'
import { describeError } from './errors'
import { sendMetaEvent } from './meta-capi'
import { consentedVisitor } from './meta-visitor'
import { PIXEL_EVENT_COOKIE, PIXEL_EVENT_MAX_AGE, serializePixelEvent } from './meta-pixel'
import { db, unwrap } from './supabase'

/** A Google sign-in counts as a sign-up when the account is this new. */
const NEW_ACCOUNT_MS = 10 * 60 * 1000

/** The same id from the browser and the server, so Meta counts one registration per account. */
export const registrationEventId = (userId: string) => `reg_${createHash('sha256').update(userId).digest('hex').slice(0, 32)}`

/**
 * Saves where a new account came from (the attribution cookie with its UTM tags; blog SPEC §11), once per account.
 * Old accounts signing in again are skipped. The first save is the registration: for a visitor who allowed tracking
 * it is sent to Meta (Conversions API, after the response) and left in a short cookie for the browser pixel.
 * Never throws: sign-up must not fail over measurement.
 */
export async function recordSignupSource(user: { id: string; email?: string; created_at?: string } | null | undefined, now = Date.now()): Promise<void> {
  if (!user?.id || !user.created_at || now - Date.parse(user.created_at) > NEW_ACCOUNT_MS) return
  try {
    const jar = await cookies()
    const value = parseAttribution(jar.get(ATTRIBUTION_COOKIE)?.value)
    const row = {
      user_id: user.id, source: value?.source ?? '', landing_path: value?.landingPath ?? '', referrer_host: value?.referrerHost ?? '',
      utm_source: value?.utmSource ?? '', utm_medium: value?.utmMedium ?? '', utm_campaign: value?.utmCampaign ?? '', utm_content: value?.utmContent ?? '',
    }
    const inserted = unwrap(await db().from('signup_sources').upsert(row, { onConflict: 'user_id', ignoreDuplicates: true }).select('user_id')) as unknown[] | null
    if (!inserted?.length) return
    const visitor = await consentedVisitor(user.email)
    if (!visitor) return
    const eventId = registrationEventId(user.id)
    jar.set(PIXEL_EVENT_COOKIE, serializePixelEvent('CompleteRegistration', eventId), { maxAge: PIXEL_EVENT_MAX_AGE, sameSite: 'lax', path: '/' })
    after(() => sendMetaEvent({ name: 'CompleteRegistration', eventId, visitor }))
  } catch (error) {
    console.error('[signup] sumber pendaftaran gagal dicatat:', describeError(error))
  }
}
