import { getLocale, getTranslations } from 'next-intl/server'
import { aiErrorMessage, trialCredits } from '@/lib/ai'
import { ATTACHMENT_MAX_LENGTH } from '@/lib/attachments'
import { requireAccount } from '@/lib/auth'
import { trialLimitMessage } from '@/lib/billing-options'
import { askBuatChat, ChatError } from '@/lib/buat-chat'
import { isProvisionalAccount } from '@/lib/connection'
import { isObject } from '@/lib/content-basics'
import { describeError } from '@/lib/errors'
import { instagramLoginMessage } from '@/lib/instagram-login'
import { isSameOrigin } from '@/lib/same-origin'

const headers = { 'cache-control': 'private, no-store' }
/** A full script with the turns kept in the browser is about 100 KB, and one picture at most 4 MB. */
const BODY_MAX = ATTACHMENT_MAX_LENGTH + 400_000

/** One message to Mimo about the carousel open in Buat. A refusal is `{error}`, written for the owner. */
export async function POST(request: Request): Promise<Response> {
  const t = await getTranslations('editor.mimoChat.errors')
  if (!isSameOrigin(request)) return Response.json({ error: t('refused') }, { status: 403, headers })
  const scope = await requireAccount()
  const locale = (await getLocale()) === 'en' ? 'en' : 'id'
  if (isProvisionalAccount(scope.accountId)) return Response.json({ error: instagramLoginMessage(locale) }, { status: 403, headers })
  try {
    const raw = await request.text()
    let body: unknown = null
    try { body = raw.length <= BODY_MAX ? JSON.parse(raw) : null } catch { /* not JSON: refused below */ }
    if (!isObject(body)) return Response.json({ error: t('message') }, { status: 400, headers })
    // The free trial buys finished carousels; changing them by chat comes with a package, like every AI edit.
    if ((await trialCredits(scope.userId)) !== null) return Response.json({ error: trialLimitMessage(locale) }, { status: 402, headers })
    return Response.json(await askBuatChat(scope, body, locale), { headers })
  } catch (error) {
    if (error instanceof ChatError) {
      if (error.code === 'answer') console.error('[buat] jawaban obrolan tidak terpakai:', describeError(error))
      return Response.json({ error: t(error.code) }, { status: error.code === 'daily_limit' || error.code === 'busy' ? 429 : 400, headers })
    }
    console.error('[buat] obrolan gagal:', describeError(error))
    return Response.json({ error: aiErrorMessage(error) }, { status: 500, headers })
  }
}
