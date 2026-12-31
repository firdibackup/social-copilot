import 'server-only'
import { recordTikTokMessage } from './dm'
import { describeError } from './errors'
import { getTikTokDmOpenId, tiktokDmLogin } from './tiktok-connection'
import { isTikTokBusy, sendTikTokDm, type TikTokRecipient } from './tiktok-dm-api'

const BUSY_RETRY_MS = 3000

/**
 * Sends a DM as the account's TikTok and keeps it in the inbox. Tried once more only when TikTok was too busy to take
 * it: after a timeout the customer may have it already. Once it is out, failing to store it is only logged; the
 * webhook brings it too.
 */
export async function sendAndRecordTikTokDm(
  { userId, accountId }: { userId: string; accountId: string },
  person: { id: string; username: string | null },
  recipient: TikTokRecipient,
  text: string,
): Promise<string> {
  const [accessToken, openId] = await Promise.all([
    tiktokDmLogin.getAccessToken(userId, accountId),
    getTikTokDmOpenId(userId),
  ])
  const send = () => sendTikTokDm(accessToken, openId, recipient, text)
  const sent = await send().catch(async (error: unknown) => {
    if (!isTikTokBusy(error)) throw error
    await new Promise((resolve) => setTimeout(resolve, BUSY_RETRY_MS))
    return send()
  })
  await recordTikTokMessage(userId, {
    mid: sent.mid,
    personId: person.id,
    threadId: sent.threadId,
    username: person.username,
    fromCustomer: false,
    text,
    sentAt: new Date(),
  }).catch((error: unknown) => console.error('[tiktok-dm] DM terkirim tapi gagal disimpan:', describeError(error)))
  return sent.mid
}
