import { requireAccount } from '@/lib/auth'
import { createOAuthState } from '@/lib/connection'
import { settingsUrl } from '@/lib/env'
import { describeError } from '@/lib/errors'
import { mayUseTikTokDm } from '@/lib/tiktok-connection'
import { buildTikTokDmAuthorizeUrl } from '@/lib/tiktok-dm-api'

/** The login for DMs, apart from the one for posting: TikTok gives them to different apps. */
export async function GET(): Promise<Response> {
  const { userId } = await requireAccount()
  try {
    if (!(await mayUseTikTokDm(userId))) return Response.redirect(settingsUrl({}), 303)
    return Response.redirect(buildTikTokDmAuthorizeUrl(await createOAuthState(userId)), 303)
  } catch (error) {
    console.error('[tiktok-dm] gagal memulai OAuth:', describeError(error))
    return Response.redirect(settingsUrl({ ttdm_error: 'gagal_mulai' }), 303)
  }
}
