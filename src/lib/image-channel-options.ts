/**
 * The three channels an image can come from, in the order the admin sets on Admin › Saluran gambar, and how a failure
 * of each is explained. Pure, shared by the form, the worker and the tests.
 */

/** Google Gemini VPS (our own Gemini-FastAPI on the worker VPS), then 9Router's Antigravity and ChatGPT accounts. */
export const IMAGE_CHANNELS = ['gemini_vps', 'antigravity', 'chatgpt'] as const
export type ImageChannel = (typeof IMAGE_CHANNELS)[number]

/**
 * Prioritas: always start at the first channel and move on only when it can't draw. Round robin: each image starts one
 * further, except a post's slides, which all start at the post's channel (groupTurn) so one carousel keeps one look.
 */
export const CHANNEL_MODES = ['prioritas', 'round_robin'] as const
export type ChannelMode = (typeof CHANNEL_MODES)[number]

export type RouterChannel = Exclude<ImageChannel, 'gemini_vps'>

export interface ChannelConfig {
  mode: ChannelMode
  /** Every channel once. */
  order: ImageChannel[]
  enabled: Record<ImageChannel, boolean>
  /** The 9Router model id of each 9Router channel. */
  models: Record<RouterChannel, string>
}

export const ANTIGRAVITY_MODEL = 'ag/gemini-3.1-flash-image'
export const CHATGPT_MODEL = 'cx/gpt-image-2.5-sunburst'

/** Offered next to the default on Admin › Saluran gambar; 9Router doesn't list its image models. Checked live on 2026-12-29. */
export const OTHER_CHATGPT_MODELS = ['cx/gpt-image-2.6-sunburst']

const MODEL_PATTERN = /^[\w.:@/-]{1,200}$/

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const isChannel = (value: unknown): value is ImageChannel => IMAGE_CHANNELS.includes(value as ImageChannel)

/**
 * The stored setting (`app_settings.image_channels`), or the owner's funnel when there is none. `chatgptModel` is the
 * image model admins chose before channels existed, so it keeps working.
 */
export function readChannelConfig(stored: unknown, chatgptModel: string = CHATGPT_MODEL): ChannelConfig {
  const value = isObject(stored) ? stored : {}
  const listed = Array.isArray(value.order) ? value.order.filter(isChannel) : []
  const order = [...new Set([...listed, ...IMAGE_CHANNELS])]
  const enabled = isObject(value.enabled) ? value.enabled : {}
  const models = isObject(value.models) ? value.models : {}
  const model = (raw: unknown, fallback: string) => (typeof raw === 'string' && MODEL_PATTERN.test(raw) ? raw : fallback)
  return {
    mode: value.mode === 'round_robin' ? 'round_robin' : 'prioritas',
    order,
    enabled: Object.fromEntries(IMAGE_CHANNELS.map((channel) => [channel, enabled[channel] !== false])) as Record<ImageChannel, boolean>,
    models: {
      antigravity: model(models.antigravity, ANTIGRAVITY_MODEL),
      chatgpt: model(models.chatgpt, chatgptModel === ANTIGRAVITY_MODEL ? CHATGPT_MODEL : chatgptModel),
    },
  }
}

/** The form: `mode`, `order` (comma-separated), `enabled_<channel>` checkboxes and `model_<channel>`. */
export function parseChannelForm(fields: Record<string, unknown>): { config: ChannelConfig } | { error: 'mode' | 'order' | 'model' | 'none' } {
  if (!CHANNEL_MODES.includes(fields.mode as ChannelMode)) return { error: 'mode' }
  const order = String(fields.order ?? '').split(',').map((part) => part.trim())
  if (order.length !== IMAGE_CHANNELS.length || new Set(order).size !== order.length || !order.every(isChannel)) return { error: 'order' }
  // An empty field ("Pakai default") takes the channel's default model.
  const models = {
    antigravity: String(fields.model_antigravity ?? '').trim() || ANTIGRAVITY_MODEL,
    chatgpt: String(fields.model_chatgpt ?? '').trim() || CHATGPT_MODEL,
  }
  if (!MODEL_PATTERN.test(models.antigravity) || !MODEL_PATTERN.test(models.chatgpt)) return { error: 'model' }
  const enabled = Object.fromEntries(IMAGE_CHANNELS.map((channel) => [channel, fields[`enabled_${channel}`] === 'on'])) as Record<ImageChannel, boolean>
  if (!IMAGE_CHANNELS.some((channel) => enabled[channel])) return { error: 'none' }
  return { config: { mode: fields.mode as ChannelMode, order: order as ImageChannel[], enabled, models } }
}

/**
 * Round robin's turn for every image of one group (a post's slides, their retries and edits): the same in every process
 * and after a restart, so one carousel isn't drawn by two models (owner, 2026-12-26); posts spread evenly over the channels.
 */
export function groupTurn(group: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < group.length; i++) hash = Math.imul(hash ^ group.charCodeAt(i), 0x01000193)
  return hash >>> 0
}

/** The channels one image tries, in turn. `turn` counts the images this process has asked for, or is groupTurn (round robin only). */
export function channelOrder(config: ChannelConfig, turn: number): ImageChannel[] {
  const on = config.order.filter((channel) => config.enabled[channel])
  if (config.mode !== 'round_robin' || on.length === 0) return on
  const start = ((turn % on.length) + on.length) % on.length
  return [...on.slice(start), ...on.slice(0, start)]
}

/**
 * The Cookie header of gemini.google.com as the admin pasted it: the header's value, the same with `Cookie:` in front,
 * or rows copied from Chrome's cookie table (name, a tab, value). Returns `name=value; …`, or null without
 * `__Secure-1PSID` (the sign-in itself). Never echo the input back: it is a password.
 */
export function readCookieHeader(raw: string): string | null {
  const text = raw.trim().replace(/^cookie:\s*/i, '')
  const pairs = new Map<string, string>()
  if (text.includes('\t')) {
    for (const line of text.split(/\r?\n/)) {
      const [name, value] = line.split('\t')
      if (name?.trim() && value?.trim()) pairs.set(name.trim(), value.trim())
    }
  } else {
    for (const part of text.split(/;|\r?\n/)) {
      const at = part.indexOf('=')
      if (at <= 0) continue
      const name = part.slice(0, at).trim()
      const value = part.slice(at + 1).trim()
      if (name && value && /^[\w.-]+$/.test(name)) pairs.set(name, value)
    }
  }
  if (!pairs.get('__Secure-1PSID')) return null
  return [...pairs].map(([name, value]) => `${name}=${value}`).join('; ')
}

/**
 * Why a channel couldn't draw. The admin page explains each kind (`imageChannels.errors.<kind>` in admin.json).
 * - cookie_kosong: Google Gemini VPS has no cookie yet, so it runs as a guest and Google refuses images.
 * - cookie_ditolak: Google turned the cookie down (signed out, password changed, "sign out of all devices", or expired).
 * - limit_habis: the account's image limit is used up, until `until` when Google said so.
 * - ip_diblokir: Google flagged the server's address for a while.
 * - tanpa_gambar: an answer came, without an image.
 * - mati: the server couldn't be reached or didn't answer in time.
 * - belum_dipasang: the channel isn't set up on this server (no address or key).
 * - lainnya: anything else; the provider's own text is shown.
 */
export const CHANNEL_ERROR_KINDS = ['cookie_kosong', 'cookie_ditolak', 'limit_habis', 'ip_diblokir', 'tanpa_gambar', 'mati', 'belum_dipasang', 'lainnya'] as const
export type ChannelErrorKind = (typeof CHANNEL_ERROR_KINDS)[number]

export interface ChannelFailure {
  kind: ChannelErrorKind
  /** When the channel can draw again, if known. */
  until: string | null
}

const durationMs = (hours: string | undefined, minutes: string | undefined) => (Number(hours ?? 0) * 60 + Number(minutes ?? 0)) * 60_000

/**
 * A Google Gemini VPS failure, from Gemini-FastAPI's HTTP status (0: not reached) and error text. The texts are
 * gemini_webapi's: AuthError, UsageLimitExceededError (with "… resets at … (in 3h 44m)." when it knows),
 * TemporarilyBlockedError; a guest asking for an image gets "sudah masuk?" back as text.
 */
export function classifyGeminiVps(status: number, message: string, now: Date = new Date()): ChannelFailure {
  if (status === 0) return { kind: 'mati', until: null }
  if (/usage limit exceeded|quota|resource.?exhausted/i.test(message) || status === 429) {
    const reset = /\(in (\d+)h (\d+)m\)/.exec(message)
    return { kind: 'limit_habis', until: reset ? new Date(now.getTime() + durationMs(reset[1], reset[2])).toISOString() : null }
  }
  if (/temporarily flagged or blocked/i.test(message)) return { kind: 'ip_diblokir', until: null }
  if (/no longer accepts the cookies|cookie values are up to date|signed.?out|failed to initialize client|authenticat/i.test(message) || status === 401 || status === 403) {
    return { kind: 'cookie_ditolak', until: null }
  }
  // Whole words only: Gemini's own thinking text ("Design inner carousel slide") is no guest refusal.
  if (/\b(?:sudah masuk|signed in|sign in|log in|guest)\b/i.test(message)) return { kind: 'cookie_kosong', until: null }
  if (/tanpa gambar|no image/i.test(message)) return { kind: 'tanpa_gambar', until: null }
  if (status === 503 || status === 502 || status === 504) return { kind: 'mati', until: null }
  return { kind: 'lainnya', until: null }
}

/** A failure the quota reading can't speak to (an account error, say) stays on the page this long. */
export const QUOTA_KEEPS_FAILURE_MS = 15 * 60_000

/**
 * Whether the worker's quota reading taken at `readAt` may replace a 9Router channel's stored status: never one written
 * after the reading; a success, a spent limit or an unreachable 9Router (its dashboard answered) at once; any other
 * failure once it is 15 minutes old, so the page keeps showing why the last image failed.
 */
export function quotaMayReplace(
  status: { state: 'sehat' | 'gagal'; errorKind: ChannelErrorKind | null; updatedAt: string } | null,
  readAt: string,
): boolean {
  if (!status) return true
  const written = Date.parse(status.updatedAt)
  const read = Date.parse(readAt)
  if (!(written < read)) return false
  if (status.state === 'sehat' || status.errorKind === 'limit_habis' || status.errorKind === 'mati') return true
  return read - written >= QUOTA_KEEPS_FAILURE_MS
}

/**
 * How long a channel is left out after a failure, so the next slides go straight to the next channel instead of
 * waiting on the same refusal. A limit with Google's reset time is left out until then; Gemini's usage refreshes every
 * 5 hours (Google Help 16275805), so without one it is asked again after an hour.
 */
export function skipUntil(failure: ChannelFailure, now: Date = new Date()): string | null {
  if (failure.until) return failure.until
  const minutes: Partial<Record<ChannelErrorKind, number>> = { limit_habis: 60, cookie_ditolak: 15, cookie_kosong: 15, ip_diblokir: 30, mati: 2, belum_dipasang: 5 }
  const wait = minutes[failure.kind]
  return wait === undefined ? null : new Date(now.getTime() + wait * 60_000).toISOString()
}

/**
 * Where a cookie saved on Admin › Saluran gambar is: waiting for the worker (it looks every minute), applied and being
 * checked (Gemini-FastAPI restarts and signs in, up to a minute), signed in, or failed with a kind. Only a check made
 * after the cookie was applied counts. An image that failed while Gemini-FastAPI restarted can land first, so only the
 * health check's own verdicts end the wait at once, and any other failure only once it still stands `SETTLE_MS` after.
 */
export type CookieProgress =
  | { step: 'menunggu' | 'mengecek' | 'masuk' }
  | { step: 'gagal'; kind: ChannelErrorKind }

const SETTLE_MS = 150_000
const HEALTH_VERDICTS: ChannelErrorKind[] = ['cookie_kosong', 'cookie_ditolak', 'belum_dipasang']

export function cookieProgress(
  saved: number,
  cookie: { version: number; updatedAt: string; appliedVersion: number; appliedAt: string | null } | null,
  status: { state: 'sehat' | 'gagal'; errorKind: ChannelErrorKind | null; updatedAt: string } | null,
  now = Date.now(),
): CookieProgress {
  const kind = status?.state === 'gagal' ? (status.errorKind ?? 'lainnya') : null
  if (!cookie || cookie.appliedVersion < saved || !cookie.appliedAt) {
    // The worker records a missing setup instead of applying.
    return kind === 'belum_dipasang' && cookie && Date.parse(status!.updatedAt) >= Date.parse(cookie.updatedAt) ? { step: 'gagal', kind } : { step: 'menunggu' }
  }
  const appliedAt = Date.parse(cookie.appliedAt)
  if (!status || Date.parse(status.updatedAt) < appliedAt) return { step: 'mengecek' }
  if (!kind) return { step: 'masuk' }
  return HEALTH_VERDICTS.includes(kind) || now - appliedAt >= SETTLE_MS ? { step: 'gagal', kind } : { step: 'mengecek' }
}
