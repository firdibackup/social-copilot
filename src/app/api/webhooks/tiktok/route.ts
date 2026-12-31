import { after } from 'next/server'
import { recordTikTokMessage } from '@/lib/dm'
import { env } from '@/lib/env'
import { describeError } from '@/lib/errors'
import { runTikTokAutoDm } from '@/lib/tiktok-auto-dm'
import { findTikTokDmOwner } from '@/lib/tiktok-connection'
import { hasTikTokSignature, parseTikTokEvent } from '@/lib/tiktok-dm'
import { tiktokDmConfigured } from '@/lib/tiktok-dm-api'

/** TikTok's DMs and buying-interest comments. Only a failed store answers 5xx, so TikTok sends it again. */
export async function POST(request: Request): Promise<Response> {
  if (!tiktokDmConfigured()) return new Response(null, { status: 404 })
  const rawBody = await request.text()
  if (!hasTikTokSignature(rawBody, request.headers.get('tiktok-signature'), env('TIKTOK_BUSINESS_SECRET'))) {
    return new Response(null, { status: 401 })
  }
  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return new Response(null, { status: 400 })
  }

  const event = parseTikTokEvent(payload)
  if (!event) return new Response('OK')
  try {
    const account = await findTikTokDmOwner(event.openId)
    if (!account) return new Response('OK')
    // A repeated delivery was answered the first time; a comment's own claim says the same.
    const isNew = event.kind === 'comment' || (await recordTikTokMessage(account.userId, event.message))
    if (isNew) after(() => runTikTokAutoDm(account, event))
  } catch (error) {
    console.error('[tiktok-dm] webhook gagal disimpan:', describeError(error))
    return new Response(null, { status: 500 })
  }
  return new Response('OK')
}
