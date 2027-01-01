import { requireAccount } from '@/lib/auth'
import { createOAuthState } from '@/lib/connection'
import { settingsUrl } from '@/lib/env'
import { describeError } from '@/lib/errors'
import { buildTikTokAuthorizeUrl } from '@/lib/tiktok-api'
import { mayPostToTikTok } from '@/lib/tiktok-connection'

/** Like Threads, TikTok is connected for the Instagram account (brand) connected now. */
export async function GET(): Promise<Response> {
  const { userId } = await requireAccount()
  try {
    if (!(await mayPostToTikTok(userId))) return Response.redirect(settingsUrl({}), 303)
    return Response.redirect(buildTikTokAuthorizeUrl(await createOAuthState(userId)), 303)
  } catch (error) {
    console.error('[tiktok] gagal memulai OAuth:', describeError(error))
    return Response.redirect(settingsUrl({ tt_error: 'gagal_mulai' }), 303)
  }
}
