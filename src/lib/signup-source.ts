import 'server-only'
import { cookies } from 'next/headers'
import { ATTRIBUTION_COOKIE, parseAttribution } from './attribution'
import { describeError } from './errors'
import { db, unwrap } from './supabase'

/** A Google sign-in counts as a sign-up when the account is this new. */
const NEW_ACCOUNT_MS = 10 * 60 * 1000

/**
 * Saves where a new account came from (the attribution cookie; blog SPEC §11), once per account. Old accounts
 * signing in again are skipped. Never throws: sign-up must not fail over measurement.
 */
export async function recordSignupSource(user: { id: string; created_at?: string } | null | undefined, now = Date.now()): Promise<void> {
  if (!user?.id || !user.created_at || now - Date.parse(user.created_at) > NEW_ACCOUNT_MS) return
  try {
    const value = parseAttribution((await cookies()).get(ATTRIBUTION_COOKIE)?.value)
    const row = { user_id: user.id, source: value?.source ?? '', landing_path: value?.landingPath ?? '', referrer_host: value?.referrerHost ?? '' }
    unwrap(await db().from('signup_sources').upsert(row, { onConflict: 'user_id', ignoreDuplicates: true }))
  } catch (error) {
    console.error('[signup] sumber pendaftaran gagal dicatat:', describeError(error))
  }
}
