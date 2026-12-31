import { createHmac, timingSafeEqual } from 'node:crypto'

/** What TikTok's Business Messaging webhook sends: its signature and its events. Pure, so the tests run it as is. */

/** TikTok repeats a delivery that failed, signed anew; an old signature is a replay. */
const SIGNATURE_AGE_MS = 5 * 60_000

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

/** Checks `TikTok-Signature: t=<seconds>,s=<hex>`, the HMAC of "<t>.<raw body>" with the app's secret. */
export function hasTikTokSignature(rawBody: string, header: string | null, secret: string, now = Date.now()): boolean {
  const parts = new Map((header ?? '').split(',').map((part) => part.trim().split('=', 2) as [string, string]))
  const time = parts.get('t') ?? ''
  const signature = parts.get('s') ?? ''
  if (!/^\d+$/.test(time) || !/^[0-9a-f]{64}$/i.test(signature)) return false
  const expected = createHmac('sha256', secret).update(`${time}.${rawBody}`).digest()
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return false
  return Math.abs(now - Number(time) * 1000) <= SIGNATURE_AGE_MS
}

export interface TikTokMessage {
  mid: string
  /** The customer, the same id in every message and comment of theirs. */
  personId: string
  /** TikTok's id of the conversation, which a reply is sent to; null while only a comment is known. */
  threadId: string | null
  username: string | null
  fromCustomer: boolean
  /** Null for a photo, a video, a sticker and everything else without words. */
  text: string | null
  sentAt: Date
}

/** A comment TikTok thinks shows interest in buying. It sends no other comments, and doesn't say on which post. */
export interface TikTokComment {
  id: string
  personId: string
  username: string | null
  text: string
}

export type TikTokEvent = { openId: string } & (
  | { kind: 'message'; message: TikTokMessage }
  | { kind: 'comment'; comment: TikTokComment }
)

function readContent(payload: Json): Json | null {
  try {
    const content: unknown = typeof payload.content === 'string' ? JSON.parse(payload.content) : null
    return isObject(content) ? content : null
  } catch {
    return null
  }
}

const idOf = (user: unknown) => (isObject(user) ? textOf(user.id) : null)

/** The event an inbox cares about, or null: read receipts, referrals, settings and unreadable payloads. */
export function parseTikTokEvent(payload: unknown): TikTokEvent | null {
  if (!isObject(payload)) return null
  const openId = textOf(payload.user_openid)
  const content = readContent(payload)
  if (!openId || !content) return null

  if (payload.event === 'im_receive_high_intent_comment') {
    const id = textOf(content.comment_id)
    const personId = textOf(content.unique_identifier) ?? idOf(content.from_user)
    const text = textOf(content.comment_text)
    return id && personId && text
      ? { openId, kind: 'comment', comment: { id, personId, username: textOf(content.from), text } }
      : null
  }

  if (payload.event !== 'im_receive_msg' && payload.event !== 'im_send_msg') return null
  const fromCustomer = payload.event === 'im_receive_msg'
  const mid = textOf(content.message_id)
  const personId = textOf(content.unique_identifier) ?? idOf(fromCustomer ? content.from_user : content.to_user)
  const threadId = textOf(content.conversation_id)
  const sentAt = new Date(Number(content.timestamp))
  // A reaction says nothing new and would reopen an answered conversation.
  if (!mid || !personId || !threadId || Number.isNaN(sentAt.getTime()) || content.type === 'reaction') return null
  return {
    openId,
    kind: 'message',
    message: {
      mid,
      personId,
      threadId,
      username: textOf(fromCustomer ? content.from : content.to),
      fromCustomer,
      text: isObject(content.text) ? textOf(content.text.body) : null,
      sentAt,
    },
  }
}
