import type { JwtPayload, SupabaseClient } from '@supabase/supabase-js'

/** How long a token the auth server accepted is trusted without asking again. A session ended elsewhere lives on this long at most. */
const VERIFIED_MS = 60_000
const MAX_TOKENS = 1_000

const verified = new Map<string, { until: number; claims: Promise<JwtPayload | null> }>()

/**
 * The verified claims of the visitor's session, or null. The auth server signs with a shared secret, so each check is
 * a request to it: opening one page made over 20 at once (every prefetch, picture and poll), which kept the database
 * server at 100% CPU. A token it accepted is remembered for a minute, and requests arriving together share one check.
 */
export async function sessionClaims(client: SupabaseClient): Promise<JwtPayload | null> {
  // getSession refreshes an expired session; its token is only used as the key and checked below.
  const { data } = await client.auth.getSession()
  const token = data.session?.access_token
  if (!token) return null
  const now = Date.now()
  const known = verified.get(token)
  if (known && known.until > now) return known.claims

  const claims = client.auth.getClaims(token).then(({ data }) => data?.claims ?? null)
  for (const [key, entry] of verified) if (entry.until <= now || verified.size >= MAX_TOKENS) verified.delete(key)
  verified.set(token, { until: now + VERIFIED_MS, claims })
  // Only an accepted token is remembered: a refused one, or a check that failed, is asked again.
  const forget = () => { if (verified.get(token)?.claims === claims) verified.delete(token) }
  void claims.then((value) => { if (!value) forget() }, forget)
  return claims
}
