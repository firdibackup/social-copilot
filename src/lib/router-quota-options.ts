/**
 * Remaining 9Router provider quota for Admin, and how many images it is still good for. Pure: the worker
 * reads 9Router's dashboard (`router-quota.ts`) and folds each reading into the stored snapshot here.
 *
 * 9Router reports quota as percent used per window (Codex: 5-hour session and week; Antigravity: per model
 * and week; Claude: 5 hours and week), not in images. The cost of one image is learned per account and
 * window from consecutive readings: percent used since the last reading divided by the images 9Router
 * counted on that account since then (its usage stats, so images that fell back to the other model count
 * where they were really made). Gemini accounts are counted instead (`readGeminiAccount`): 9Router reads
 * their quota as untouched even while Google refuses every image.
 */

export type QuotaProvider = 'codex' | 'antigravity' | 'claude'

export const QUOTA_PROVIDERS: readonly QuotaProvider[] = ['antigravity', 'codex', 'claude']

/** Providers whose accounts draw Carousely's images. */
export const IMAGE_PROVIDERS: readonly QuotaProvider[] = ['antigravity', 'codex']

export interface QuotaWindow {
  /** 9Router's key, e.g. `weekly`, `session (5h)`, `gemini-3.1-flash-image`. */
  key: string
  /** Percent left, 0–100. */
  remaining: number
  resetAt: string | null
}

/** What one account's image cost is known to be, per window. */
export interface QuotaRate {
  /** Percent of the window one image takes, or null while unknown. */
  perImage: number | null
  /** True while `perImage` is the starting guess, not measured on this account. */
  seeded: boolean
  lastUsed: number
  lastImages: number
  /** Percent used and images counted since the last measurement. */
  pendingUsed: number
  pendingImages: number
}

export interface QuotaAccount {
  id: string
  provider: QuotaProvider
  /** Position among the provider's accounts, from 1, for "Gemini 2". Never the account's email or name. */
  number: number
  plan: string | null
  /** False when 9Router gave no quota for it (e.g. Claude API keys without admin rights). */
  available: boolean
  windows: QuotaWindow[]
  /** Images 9Router has made on this account since it started counting. */
  images: number
  rates: Record<string, QuotaRate>
}

export interface QuotaSnapshot {
  checkedAt: string
  /** The reading the learned rates last took in; the worker reads every minute but learns every 5. */
  ratesAt?: string
  accounts: QuotaAccount[]
}

/** A connection from 9Router's `/api/providers`. */
export interface RouterConnection {
  id: string
  provider: string
  isActive?: boolean
  priority?: number
}

/** Gemini's free weekly image allowance per account: each of three accounts stopped after 8 or 9 images on 2026-12-23. */
export const GEMINI_WEEKLY_IMAGES = 8
const GEMINI_WINDOW = 'gemini-3.1-flash-image'

/** A measurement needs enough images and percent to beat the 1-point rounding of Codex and Claude. */
const MIN_IMAGES = 3
const MIN_USED = 2
/** Weight of a new measurement against the stored one. */
const LEARNING = 0.4

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const clampPercent = (value: number) => Math.min(100, Math.max(0, value))

export function isQuotaProvider(value: string): value is QuotaProvider {
  return (QUOTA_PROVIDERS as readonly string[]).includes(value)
}

/** The windows worth showing: Codex's session and week, all of Claude's. */
export function showsWindow(provider: QuotaProvider, key: string): boolean {
  return provider !== 'codex' || key === 'session' || key === 'weekly'
}

/** Percent left of one 9Router quota entry, or null when it says nothing usable. */
function remainingPercent(quota: Record<string, unknown>): number | null {
  if (quota.unlimited === true) return 100
  const percentage = finite(quota.remainingPercentage)
  if (percentage !== null) return clampPercent(percentage)
  const total = finite(quota.total)
  if (total === null || total <= 0) return null
  const remaining = finite(quota.remaining)
  if (remaining !== null) return clampPercent((remaining / total) * 100)
  const used = finite(quota.used)
  return used === null ? null : clampPercent(((total - used) / total) * 100)
}

/** Reads `/api/usage/{id}`: `{ plan?, quotas: { key: { used, total, remaining?, remainingPercentage?, resetAt } } }`. */
export function parseUsage(provider: QuotaProvider, body: unknown): { plan: string | null; windows: QuotaWindow[] } {
  const plan = isObject(body) && typeof body.plan === 'string' ? body.plan : null
  const quotas = isObject(body) && isObject(body.quotas) ? body.quotas : {}
  const windows: QuotaWindow[] = []
  for (const [key, quota] of Object.entries(quotas)) {
    if (!isObject(quota) || !showsWindow(provider, key)) continue
    const remaining = remainingPercent(quota)
    if (remaining === null) continue
    windows.push({ key, remaining: Math.round(remaining * 10) / 10, resetAt: typeof quota.resetAt === 'string' ? quota.resetAt : null })
  }
  return { plan, windows }
}

/**
 * Images per connection from `/api/usage/stats?period=all`: `byAccount` holds one entry per model and
 * account with `{ rawModel, connectionId, requests }`.
 */
export function imageCounts(stats: unknown): Map<string, number> {
  const counts = new Map<string, number>()
  const byAccount = isObject(stats) && isObject(stats.byAccount) ? stats.byAccount : {}
  for (const entry of Object.values(byAccount)) {
    if (!isObject(entry) || typeof entry.connectionId !== 'string' || typeof entry.rawModel !== 'string') continue
    if (!/image/i.test(entry.rawModel)) continue
    counts.set(entry.connectionId, (counts.get(entry.connectionId) ?? 0) + (finite(entry.requests) ?? 0))
  }
  return counts
}

/** Active connections of the quota providers, numbered per provider in 9Router's priority order. */
export function quotaConnections(connections: RouterConnection[]): (RouterConnection & { provider: QuotaProvider; number: number })[] {
  const active = connections
    .filter((connection): connection is RouterConnection & { provider: QuotaProvider } => connection.isActive !== false && isQuotaProvider(connection.provider))
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
  const seen = new Map<QuotaProvider, number>()
  return active.map((connection) => {
    const number = (seen.get(connection.provider) ?? 0) + 1
    seen.set(connection.provider, number)
    return { ...connection, number }
  })
}

/** Folds one new reading of a window into what the account knew about its image cost. */
export function nextRate(previous: QuotaRate | undefined, remaining: number, images: number): QuotaRate {
  const used = 100 - remaining
  if (!previous) return { perImage: null, seeded: false, lastUsed: used, lastImages: images, pendingUsed: 0, pendingImages: 0 }
  const addedUsed = used - previous.lastUsed
  const addedImages = images - previous.lastImages
  let { pendingUsed, pendingImages } = previous
  if (addedUsed < 0 || addedImages < 0) {
    // The window was reset (or 9Router's counts were): the images in between straddle it, so start over.
    pendingUsed = 0
    pendingImages = 0
  } else if (addedImages > 0 && previous.lastUsed < 100) {
    // Readings without images are text use on the same account, and an exhausted window counts refused requests.
    pendingUsed += addedUsed
    pendingImages += addedImages
  }
  let { perImage, seeded } = previous
  if (pendingImages >= MIN_IMAGES && pendingUsed >= MIN_USED) {
    const measured = pendingUsed / pendingImages
    perImage = perImage === null || seeded ? measured : perImage * (1 - LEARNING) + measured * LEARNING
    seeded = false
    pendingUsed = 0
    pendingImages = 0
  }
  return { perImage, seeded, lastUsed: used, lastImages: images, pendingUsed, pendingImages }
}

/**
 * One account's new reading, carrying its learned rates over from the previous snapshot. With `learn` false the rates
 * stay as they were, so a reading a minute after the last one doesn't lose a percent that 9Router shows late.
 */
export function readAccount(
  connection: { id: string; provider: QuotaProvider; number: number },
  usage: { plan: string | null; windows: QuotaWindow[] } | null,
  images: number,
  previous: QuotaAccount | undefined,
  learn = true,
): QuotaAccount {
  const windows = usage?.windows ?? []
  // A failed reading keeps what the account learned; it only has nothing to show this time.
  const rates: Record<string, QuotaRate> = usage && learn ? {} : { ...previous?.rates }
  if (learn && IMAGE_PROVIDERS.includes(connection.provider)) {
    for (const window of windows) rates[window.key] = nextRate(previous?.rates[window.key], window.remaining, images)
  }
  return {
    id: connection.id,
    provider: connection.provider,
    number: connection.number,
    plan: usage?.plan ?? null,
    available: windows.length > 0,
    windows,
    images,
    rates,
  }
}

/**
 * A Gemini account, counted rather than read: 9Router reports Antigravity's quota as untouched (used 0, reset a week from
 * the reading) even while Google refuses every image with QUOTA_EXHAUSTED (2026-12-23). What is left is the weekly
 * allowance minus the images 9Router made on the account in the last 7 days, marked as an estimate; nothing, with
 * Google's reset time, while the image model last answered that its quota is spent (`spentUntil`).
 */
export function readGeminiAccount(
  connection: { id: string; provider: QuotaProvider; number: number },
  images: number,
  weekImages: number,
  spentUntil: string | null,
): QuotaAccount {
  const left = spentUntil ? 0 : Math.max(0, GEMINI_WEEKLY_IMAGES - weekImages)
  const perImage = 100 / GEMINI_WEEKLY_IMAGES
  return {
    id: connection.id,
    provider: connection.provider,
    number: connection.number,
    plan: null,
    available: true,
    windows: [{ key: GEMINI_WINDOW, remaining: left * perImage, resetAt: spentUntil }],
    images,
    rates: { [GEMINI_WINDOW]: { perImage, seeded: true, lastUsed: 100 - left * perImage, lastImages: images, pendingUsed: 0, pendingImages: 0 } },
  }
}

export interface ImageEstimate {
  /** Images left before one of the account's windows runs out, or null while the cost is unknown. */
  images: number | null
  /** True when any rate behind it is still the starting guess. */
  rough: boolean
}

/** Images an account can still make: the tightest of its windows. A window at 0 % means none. */
export function estimateImages(account: QuotaAccount): ImageEstimate {
  if (!IMAGE_PROVIDERS.includes(account.provider) || account.windows.length === 0) return { images: null, rough: false }
  if (account.windows.some((window) => window.remaining <= 0)) return { images: 0, rough: false }
  let images: number | null = null
  let rough = false
  for (const window of account.windows) {
    const rate = account.rates[window.key]
    if (!rate || rate.perImage === null || rate.perImage <= 0) continue
    // The epsilon keeps 50 / (100 / 12) at 6, not 5.999….
    const left = Math.floor(window.remaining / rate.perImage + 1e-9)
    images = images === null ? left : Math.min(images, left)
    rough ||= rate.seeded
  }
  return { images, rough }
}

/** All accounts of one provider together, as 9Router spreads requests over them. */
export function estimateProvider(accounts: QuotaAccount[]): ImageEstimate & { accounts: number; remaining: number | null } {
  const own = accounts.filter((account) => account.available)
  const estimates = own.map(estimateImages)
  // One account with quota left and no known cost makes the total unknown, not too low.
  const unknown = own.length === 0 || estimates.some((estimate) => estimate.images === null)
  const tightest = own.map((account) => Math.min(...account.windows.map((window) => window.remaining)))
  return {
    accounts: own.length,
    images: unknown ? null : estimates.reduce((sum, estimate) => sum + (estimate.images ?? 0), 0),
    rough: estimates.some((estimate) => estimate.rough),
    remaining: tightest.length === 0 ? null : Math.round(tightest.reduce((sum, value) => sum + value, 0) / tightest.length),
  }
}

/** Reads a stored snapshot back, dropping anything malformed. */
export function readSnapshot(value: unknown): QuotaSnapshot | null {
  if (!isObject(value) || typeof value.checkedAt !== 'string' || !Array.isArray(value.accounts)) return null
  const accounts = value.accounts.filter(
    (account): account is QuotaAccount =>
      isObject(account) && typeof account.id === 'string' && typeof account.provider === 'string' && isQuotaProvider(account.provider) && Array.isArray(account.windows),
  )
  return { checkedAt: value.checkedAt, ...(typeof value.ratesAt === 'string' && { ratesAt: value.ratesAt }), accounts }
}

/**
 * Whether 9Router can still draw on a provider's accounts, from one snapshot: open while any account has every window
 * above 0 %, else spent until the first account recovers (the latest reset among its empty windows; null when no reset
 * is known). Null when no account of the provider was read.
 */
export function providerQuota(accounts: QuotaAccount[], provider: QuotaProvider): { open: boolean; until: string | null } | null {
  const read = accounts.filter((account) => account.provider === provider && account.available && account.windows.length > 0)
  if (read.length === 0) return null
  if (read.some((account) => account.windows.every((window) => window.remaining > 0))) return { open: true, until: null }
  const recoveries = read.flatMap((account) => {
    const resets = account.windows.filter((window) => window.remaining <= 0).map((window) => Date.parse(window.resetAt ?? ''))
    return resets.some(Number.isNaN) ? [] : [Math.max(...resets)]
  })
  return { open: false, until: recoveries.length > 0 ? new Date(Math.min(...recoveries)).toISOString() : null }
}
