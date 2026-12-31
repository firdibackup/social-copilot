import 'server-only'
import { env } from './env'
import { TikTokApiError, type TikTokToken } from './tiktok-api'

/** TikTok API for Business (Business Messaging): another app and other keys than the one that posts (tiktok-api.ts). */
const API_URL = 'https://business-api.tiktok.com/open_api/v1.3'
const REQUEST_TIMEOUT_MS = 20_000
const RATE_LIMITED = '40100'

/** Reading and answering DMs; a login without one of them could not serve the inbox. */
const NEEDED_SCOPES = ['message.list.read', 'message.list.send']

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Without all three the DM side of TikTok stays hidden. */
export const tiktokDmConfigured = (): boolean =>
  Boolean(process.env.TIKTOK_BUSINESS_APP_ID && process.env.TIKTOK_BUSINESS_SECRET && process.env.TIKTOK_BUSINESS_AUTH_URL)

export const isTikTokBusy = (error: unknown): boolean => error instanceof TikTokApiError && error.code === RATE_LIMITED

export const hasTikTokDmScopes = (scopes: readonly string[]): boolean => NEEDED_SCOPES.every((scope) => scopes.includes(scope))

/** Every answer is `{ code, message, data }`, `code` 0 on success, with HTTP 200 for refusals too. */
async function request(path: string, init: RequestInit): Promise<Json> {
  const response = await fetch(`${API_URL}${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).catch(
    (error: unknown) => {
      const reason = error instanceof Error ? error.name : 'unknown'
      throw new TikTokApiError(`TikTok tidak bisa dihubungi (${reason})`, null, 0)
    },
  )
  const body: unknown = await response.json().catch(() => null)
  if (isObject(body) && typeof body.code === 'number' && body.code !== 0) {
    const message = typeof body.message === 'string' && body.message ? body.message : `kode ${body.code}`
    throw new TikTokApiError(message, String(body.code), response.status)
  }
  if (!response.ok || !isObject(body) || body.code !== 0) {
    throw new TikTokApiError(`TikTok menjawab HTTP ${response.status}`, null, response.status)
  }
  return isObject(body.data) ? body.data : {}
}

const post = (path: string, body: Json, accessToken?: string): Promise<Json> =>
  request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(accessToken && { 'Access-Token': accessToken }) },
    body: JSON.stringify(body),
  })

function text(source: Json, key: string): string {
  const value = source[key]
  if (typeof value !== 'string' || !value) throw new TikTokApiError(`Jawaban TikTok tanpa ${key}`, null, 200)
  return value
}

const client = () => ({ client_id: env('TIKTOK_BUSINESS_APP_ID'), client_secret: env('TIKTOK_BUSINESS_SECRET') })

/** The app's own authorization link, copied from TikTok's portal: it already carries the scopes and redirect URI. */
export function buildTikTokDmAuthorizeUrl(state: string): string {
  const url = new URL(env('TIKTOK_BUSINESS_AUTH_URL'))
  url.searchParams.set('state', state)
  // Always ask, so the owner sees which TikTok account they connect.
  url.searchParams.set('disable_auto_auth', '1')
  return url.toString()
}

function toToken(data: Json): TikTokToken {
  const until = (key: string) => {
    const seconds = Number(data[key])
    if (!(seconds > 0)) throw new TikTokApiError(`Jawaban TikTok tanpa ${key}`, null, 200)
    return new Date(Date.now() + seconds * 1000)
  }
  return {
    openId: text(data, 'open_id'),
    accessToken: text(data, 'access_token'),
    refreshToken: text(data, 'refresh_token'),
    scopes: text(data, 'scope').split(',').map((scope) => scope.trim()).filter(Boolean),
    expiresAt: until('expires_in'),
    refreshExpiresAt: until('refresh_token_expires_in'),
  }
}

export async function exchangeTikTokDmCode(code: string): Promise<TikTokToken> {
  const redirectUri = new URL(env('TIKTOK_BUSINESS_AUTH_URL')).searchParams.get('redirect_uri') ?? ''
  return toToken(
    await post('/tt_user/oauth2/token/', { ...client(), grant_type: 'authorization_code', auth_code: code, redirect_uri: redirectUri }),
  )
}

export async function refreshTikTokDmToken(refreshToken: string): Promise<TikTokToken> {
  return toToken(await post('/tt_user/oauth2/refresh_token/', { ...client(), grant_type: 'refresh_token', refresh_token: refreshToken }))
}

export async function revokeTikTokDmToken(accessToken: string): Promise<void> {
  await post('/tt_user/oauth2/revoke/', { ...client(), access_token: accessToken })
}

export async function fetchTikTokDmUsername(accessToken: string, openId: string): Promise<string> {
  const query = new URLSearchParams({ business_id: openId, fields: JSON.stringify(['username']) })
  return text(await request(`/business/get/?${query}`, { headers: { 'Access-Token': accessToken } }), 'username')
}

/** Points the app's one DM webhook here. Setting the same address again changes nothing. */
export async function subscribeTikTokDmWebhook(callbackUrl: string): Promise<void> {
  await post('/business/webhook/update/', {
    app_id: env('TIKTOK_BUSINESS_APP_ID'),
    secret: env('TIKTOK_BUSINESS_SECRET'),
    event_type: 'DIRECT_MESSAGE',
    callback_url: callbackUrl,
  })
}

/** A reply in a conversation, or the one DM a commenter may get within 48 hours. */
export type TikTokRecipient = { threadId: string } | { commentId: string }

/** Sends a text DM; TikTok decides whether its rules still allow one. */
export async function sendTikTokDm(
  accessToken: string,
  openId: string,
  recipient: TikTokRecipient,
  body: string,
): Promise<{ mid: string; threadId: string | null }> {
  const target =
    'threadId' in recipient
      ? { recipient_type: 'CONVERSATION', recipient: recipient.threadId }
      : { direct_reply: { reply_type: 'COMMENT_REPLY', comment_reply: { comment_id: recipient.commentId } } }
  const data = await post(
    '/business/message/send/',
    { business_id: openId, ...target, message_type: 'TEXT', text: { body } },
    accessToken,
  )
  const message = isObject(data.message) ? data.message : {}
  const threadId = message.conversation_id
  return {
    mid: text(message, 'message_id'),
    threadId: typeof threadId === 'string' && threadId ? threadId : 'threadId' in recipient ? recipient.threadId : null,
  }
}
