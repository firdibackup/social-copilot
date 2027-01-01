/**
 * Google Gemini VPS's remaining usage credits for Admin › Saluran gambar, and how many images they are still good for.
 * Pure: the worker reads `GET /carousely/usage` (`scripts/gemini-vps/serve.py`, the same numbers as gemini.google.com's
 * Usage limits) every few minutes and folds each reading into the stored one here.
 *
 * Google counts credits per 5-hour and weekly window, not images. What one image costs is learned from consecutive
 * readings: credits used since the last measurement divided by the images Google Gemini VPS drew meanwhile
 * (`image_channel_uses`), so text answers and failed tries that also cost credits are spread over the images.
 */

export type GeminiWindowKey = '5h' | 'weekly'

export interface GeminiUsageWindow {
  key: GeminiWindowKey
  /** Credits left. */
  remaining: number
  /** The window's credits, when Google's numbers give it. */
  total: number | null
  resetAt: string | null
}

export interface GeminiUsage {
  checkedAt: string
  /** Google's plan, e.g. FREE. */
  plan: string | null
  windows: GeminiUsageWindow[]
  /** Credits one image takes: measured on this account, else the starting guess. */
  perImage: number
  measured: boolean
  /** Credits used and images drawn since the last measurement, until there are enough images to measure. */
  pendingUsed: number
  pendingImages: number
}

/** 2026-12-25 on the owner's Google account (plan PLUS): 1,200 credits per 5 hours, 26–38 credits an image (about 30). */
export const GEMINI_CREDITS_PER_IMAGE = 30
/** Fewer images than this between readings is too few to divide by: they are added up first. */
const MIN_IMAGES = 3
/** Weight of a new measurement against the stored one. */
const LEARNING = 0.4

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

const SOURCE_WINDOWS: [string, GeminiWindowKey][] = [
  ['current_5h', '5h'],
  ['weekly', 'weekly'],
]

/** A Unix time (seconds) or ISO string as ISO, or null. */
function isoTime(value: unknown): string | null {
  const seconds = finite(value)
  if (seconds !== null && seconds > 0) return new Date(seconds * 1000).toISOString()
  if (typeof value !== 'string') return null
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString()
}

/**
 * Reads `/carousely/usage`: `{ accounts: [{ signed_in, usage: { tier: { label }, current_5h, weekly }, quotas: [...] }] }`,
 * where a window is `{ remaining_credits, usage_level (0–1 used), reset_at }` and a quota `{ remaining, total, window }`
 * (used as the total only when it can hold the credits left).
 * The first signed-in account; null when none is or it gave no window.
 */
export function parseGeminiUsage(body: unknown): Pick<GeminiUsage, 'plan' | 'windows'> | null {
  const accounts = isObject(body) && Array.isArray(body.accounts) ? body.accounts : []
  const account = accounts.find((entry): entry is Json => isObject(entry) && entry.signed_in === true && isObject(entry.usage))
  if (!account) return null
  const usage = account.usage as Json
  const quotas = Array.isArray(account.quotas) ? account.quotas.filter(isObject) : []
  const windows: GeminiUsageWindow[] = []
  for (const [source, key] of SOURCE_WINDOWS) {
    const metric = usage[source]
    if (!isObject(metric)) continue
    const remaining = finite(metric.remaining_credits)
    if (remaining === null) continue
    const level = finite(metric.usage_level)
    // A quota counted in another unit (14 of 15 beside 1,200 credits, 2026-12-26) is not the window's credits.
    const quotaTotal = finite(quotas.find((quota) => quota.window === source)?.total)
    const creditTotal = quotaTotal !== null && quotaTotal >= remaining ? quotaTotal : null
    const total = creditTotal ?? (level !== null && level >= 0 && level < 1 ? Math.round(remaining / (1 - level)) : null)
    windows.push({ key, remaining, total, resetAt: isoTime(metric.reset_at) })
  }
  if (windows.length === 0) return null
  const plan = isObject(usage.tier) && typeof usage.tier.label === 'string' ? usage.tier.label : null
  return { plan, windows }
}

/** The window that measures an image best: the 5-hour one, which moves first. */
const measuringWindow = (windows: GeminiUsageWindow[]) => windows.find((window) => window.key === '5h') ?? windows[0]

/**
 * The new stored usage from a reading and the images drawn since the previous one. A window that reset meanwhile
 * (a later reset time, or more credits left) measures nothing and drops what was pending.
 */
export function nextGeminiUsage(previous: GeminiUsage | null, reading: Pick<GeminiUsage, 'plan' | 'windows'>, images: number, checkedAt: string): GeminiUsage {
  let perImage = previous?.perImage ?? GEMINI_CREDITS_PER_IMAGE
  let measured = previous?.measured ?? false
  let pendingUsed = 0
  let pendingImages = 0
  const now = measuringWindow(reading.windows)
  const before = previous && measuringWindow(previous.windows)
  if (previous && before && now.key === before.key && now.resetAt === before.resetAt && now.remaining <= before.remaining) {
    pendingUsed = previous.pendingUsed + (before.remaining - now.remaining)
    pendingImages = previous.pendingImages + Math.max(0, images)
    if (pendingImages >= MIN_IMAGES && pendingUsed > 0) {
      const sample = pendingUsed / pendingImages
      perImage = measured ? perImage * (1 - LEARNING) + sample * LEARNING : sample
      measured = true
      pendingUsed = 0
      pendingImages = 0
    }
  }
  return { checkedAt, plan: reading.plan, windows: reading.windows, perImage: Math.round(perImage * 10) / 10, measured, pendingUsed, pendingImages }
}

/** Images the credits left are still good for: the tightest window decides. */
export function geminiImagesLeft(usage: GeminiUsage): { images: number; rough: boolean } {
  const perImage = Math.max(1, usage.perImage)
  const images = Math.min(...usage.windows.map((window) => Math.floor(Math.max(0, window.remaining) / perImage)))
  return { images, rough: !usage.measured }
}

/** A stored usage read back from the database, or null when it isn't one. */
export function readGeminiUsage(value: unknown): GeminiUsage | null {
  if (!isObject(value) || typeof value.checkedAt !== 'string' || !Array.isArray(value.windows)) return null
  const windows = value.windows.filter(
    (window): window is GeminiUsageWindow => isObject(window) && (window.key === '5h' || window.key === 'weekly') && finite(window.remaining) !== null,
  )
  const perImage = finite(value.perImage)
  if (windows.length === 0 || perImage === null) return null
  return {
    checkedAt: value.checkedAt,
    plan: typeof value.plan === 'string' ? value.plan : null,
    windows,
    perImage,
    measured: value.measured === true,
    pendingUsed: finite(value.pendingUsed) ?? 0,
    pendingImages: finite(value.pendingImages) ?? 0,
  }
}
