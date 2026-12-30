import { getLocale } from 'next-intl/server'
import { resolveLocale } from '@/i18n/locale-config'
import { requireAccount } from '@/lib/auth'
import { getAccountStrategy, getContentLanguage } from '@/lib/brand'
import { describeError } from '@/lib/errors'
import { isSameOrigin } from '@/lib/same-origin'
import { matchTikTokTrends } from '@/lib/tiktok-trends'
import { mayUseTikTok } from '@/lib/video/access'

/**
 * Matches the TikTok trends that are new to this account with its content pillars. A route instead of a server action:
 * a page runs its actions one at a time, and this one takes longer than a press on Jadikan Reels should wait.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })
  const { userId, accountId } = await requireAccount()
  if (!(await mayUseTikTok(userId))) return new Response(null, { status: 404 })
  try {
    const strategy = await getAccountStrategy(userId, accountId)
    if (!strategy?.pillars.length) return Response.json({ left: 0 })
    const language = await getContentLanguage(userId, accountId, resolveLocale(await getLocale()))
    return Response.json({ left: await matchTikTokTrends(userId, accountId, strategy, language) })
  } catch (error) {
    console.error('[boost] tren TikTok gagal dicocokkan dengan pilar:', describeError(error))
    return new Response(null, { status: 502 })
  }
}
