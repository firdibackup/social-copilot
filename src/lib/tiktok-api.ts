import 'server-only'
import { env } from './env'
import { isTikTokPrivacy, TIKTOK_DESCRIPTION_MAX, TIKTOK_MAX_PHOTOS, TIKTOK_VIDEO_CAPTION_MAX, type TikTokCreator, type TikTokOptions } from './tiktok-options'

const AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/'
const API_URL = 'https://open.tiktokapis.com'
const REQUEST_TIMEOUT_MS = 20_000

/** Publishing right away; without it the connection is useless, so a login that leaves it out is refused. */
export const TIKTOK_PUBLISH_SCOPE = 'video.publish'
const SCOPES = ['user.info.basic', TIKTOK_PUBLISH_SCOPE]

/** Codes that mean the owner has to log in again. */
const DEAD_TOKEN_CODES = ['access_token_invalid', 'scope_not_authorized', 'invalid_grant']

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/** `status` 0: no answer arrived, so TikTok may still have done what was asked. */
export class TikTokApiError extends Error {
  override name = 'TikTokApiError'
  constructor(
    message: string,
    readonly code: string | null,
    readonly status: number,
  ) {
    super(message)
  }

  get isInvalidToken(): boolean {
    return this.code !== null && DEAD_TOKEN_CODES.includes(this.code)
  }

  /** TikTok answered and refused; anything else (no answer, 5xx, an unreadable body) leaves the outcome open. */
  get isRefusal(): boolean {
    return this.code !== null && this.status > 0 && this.status < 500
  }
}

/** TikTok is configured only where both keys are set; without them the feature stays hidden. */
export const tiktokConfigured = (): boolean => Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET)

/** Post ids come as 19-digit numbers, which JSON.parse would round; they are read as text. */
const readBody = (text: string): unknown =>
  JSON.parse(text.replace(/("publicaly_available_post_id"\s*:\s*\[\s*)(\d+)/, '$1"$2"'))

/** Every v2 answer carries `error`, `code: 'ok'` on success; the OAuth endpoints put a string there, only on failure. */
async function request(path: string, init: RequestInit): Promise<Json> {
  const response = await fetch(new URL(path, API_URL), { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).catch(
    (error: unknown) => {
      const reason = error instanceof Error ? error.name : 'unknown'
      throw new TikTokApiError(`TikTok tidak bisa dihubungi (${reason})`, null, 0)
    },
  )
  const body: unknown = await response.text().then(readBody).catch(() => null)
  const error = isObject(body) ? body.error : undefined
  const code = typeof error === 'string' ? error : isObject(error) && typeof error.code === 'string' ? error.code : null
  if (code && code !== 'ok') {
    const text = isObject(error) ? error.message : isObject(body) ? body.error_description : null
    throw new TikTokApiError(typeof text === 'string' && text ? text : code, code, response.status)
  }
  if (!response.ok || !isObject(body)) throw new TikTokApiError(`TikTok menjawab HTTP ${response.status}`, null, response.status)
  return body
}

/** The header is set by hand: fetch adds `;charset=UTF-8` to it, and TikTok calls that a malformed request. */
const form = (params: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_key: env('TIKTOK_CLIENT_KEY'), client_secret: env('TIKTOK_CLIENT_SECRET'), ...params }),
})

async function apiPost(accessToken: string, path: string, body?: Json): Promise<Json> {
  const answer = await request(path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json; charset=UTF-8' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return isObject(answer.data) ? answer.data : {}
}

function text(source: Json, key: string): string {
  const value = source[key]
  if (typeof value !== 'string' || !value) throw new TikTokApiError(`Jawaban TikTok tanpa ${key}`, null, 200)
  return value
}

export function buildTikTokAuthorizeUrl(state: string): string {
  const url = new URL(AUTHORIZE_URL)
  url.search = new URLSearchParams({
    client_key: env('TIKTOK_CLIENT_KEY'),
    response_type: 'code',
    scope: SCOPES.join(','),
    redirect_uri: env('TIKTOK_REDIRECT_URI'),
    state,
  }).toString()
  return url.toString()
}

export interface TikTokToken {
  openId: string
  accessToken: string
  refreshToken: string
  /** What the user really allowed: TikTok lets them switch single scopes off. */
  scopes: string[]
  expiresAt: Date
  refreshExpiresAt: Date
}

function toToken(body: Json): TikTokToken {
  const until = (key: string) => {
    const seconds = Number(body[key])
    if (!(seconds > 0)) throw new TikTokApiError(`Jawaban TikTok tanpa ${key}`, null, 200)
    return new Date(Date.now() + seconds * 1000)
  }
  return {
    openId: text(body, 'open_id'),
    accessToken: text(body, 'access_token'),
    refreshToken: text(body, 'refresh_token'),
    scopes: text(body, 'scope').split(',').map((scope) => scope.trim()).filter(Boolean),
    expiresAt: until('expires_in'),
    refreshExpiresAt: until('refresh_expires_in'),
  }
}

export async function exchangeTikTokCode(code: string): Promise<TikTokToken> {
  return toToken(
    await request('/v2/oauth/token/', form({ code, grant_type: 'authorization_code', redirect_uri: env('TIKTOK_REDIRECT_URI') })),
  )
}

/** The answer replaces both tokens: the refresh token sent here is dead afterwards. */
export async function refreshTikTokToken(refreshToken: string): Promise<TikTokToken> {
  return toToken(await request('/v2/oauth/token/', form({ grant_type: 'refresh_token', refresh_token: refreshToken })))
}

export async function revokeTikTokToken(accessToken: string): Promise<void> {
  await request('/v2/oauth/revoke/', form({ token: accessToken }))
}

export async function fetchTikTokName(accessToken: string): Promise<string> {
  const body = await request('/v2/user/info/?fields=open_id,display_name', { headers: { Authorization: `Bearer ${accessToken}` } })
  const user = isObject(body.data) && isObject(body.data.user) ? body.data.user : {}
  return text(user, 'display_name')
}

/** What the account may do right now. TikTok asks for it before every post, so it is never stored. */
export async function fetchTikTokCreator(accessToken: string): Promise<TikTokCreator> {
  const data = await apiPost(accessToken, '/v2/post/publish/creator_info/query/')
  const seconds = Number(data.max_video_post_duration_sec)
  const options = Array.isArray(data.privacy_level_options) ? data.privacy_level_options : []
  return {
    nickname: text(data, 'creator_nickname'),
    username: text(data, 'creator_username'),
    privacyOptions: options.filter(isTikTokPrivacy),
    commentDisabled: data.comment_disabled === true,
    duetDisabled: data.duet_disabled === true,
    stitchDisabled: data.stitch_disabled === true,
    maxVideoSeconds: seconds > 0 ? seconds : null,
  }
}

/** Starts a photo post. TikTok fetches the photos itself afterwards; returns the id to ask about them. */
export async function startTikTokPhotoPost(
  accessToken: string,
  options: TikTokOptions,
  description: string,
  photoUrls: readonly string[],
): Promise<string> {
  const data = await apiPost(accessToken, '/v2/post/publish/content/init/', {
    media_type: 'PHOTO',
    post_mode: 'DIRECT_POST',
    is_aigc: options.isAigc,
    post_info: {
      title: options.title,
      description: description.slice(0, TIKTOK_DESCRIPTION_MAX),
      privacy_level: options.privacy,
      disable_comment: !options.allowComment,
      auto_add_music: false,
      brand_organic_toggle: options.brandOrganic,
      brand_content_toggle: options.brandContent,
    },
    source_info: {
      source: 'PULL_FROM_URL',
      photo_images: photoUrls.slice(0, TIKTOK_MAX_PHOTOS),
      photo_cover_index: 0,
    },
  })
  return text(data, 'publish_id')
}

/** Starts a video post. TikTok fetches the file itself afterwards; returns the id to ask about it. */
export async function startTikTokVideoPost(
  accessToken: string,
  options: TikTokOptions,
  caption: string,
  videoUrl: string,
): Promise<string> {
  const data = await apiPost(accessToken, '/v2/post/publish/video/init/', {
    post_info: {
      title: caption.slice(0, TIKTOK_VIDEO_CAPTION_MAX),
      privacy_level: options.privacy,
      disable_comment: !options.allowComment,
      disable_duet: !options.allowDuet,
      disable_stitch: !options.allowStitch,
      brand_organic_toggle: options.brandOrganic,
      brand_content_toggle: options.brandContent,
      is_aigc: options.isAigc,
    },
    source_info: { source: 'PULL_FROM_URL', video_url: videoUrl },
  })
  return text(data, 'publish_id')
}

export interface TikTokPostStatus {
  state: 'processing' | 'published' | 'failed'
  failReason: string | null
  /** Known only for a public post that passed moderation. */
  postId: string | null
}

export async function fetchTikTokPostStatus(accessToken: string, publishId: string): Promise<TikTokPostStatus> {
  const data = await apiPost(accessToken, '/v2/post/publish/status/fetch/', { publish_id: publishId })
  // TikTok's own spelling.
  const ids = Array.isArray(data.publicaly_available_post_id) ? data.publicaly_available_post_id : []
  return {
    state: data.status === 'PUBLISH_COMPLETE' ? 'published' : data.status === 'FAILED' ? 'failed' : 'processing',
    failReason: typeof data.fail_reason === 'string' ? data.fail_reason : null,
    postId: ids.length > 0 ? String(ids[0]) : null,
  }
}
