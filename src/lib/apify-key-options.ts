/**
 * Kunci Apify (owner, 2026-12-26): up to three keys of free Apify accounts, set in Admin › Apify, taken in turn, with a
 * spent or rejected key left out until it can work again. Pure; `apify-keys.ts` stores them and `apify.ts` runs with them.
 */

export const APIFY_KEY_SLOTS = [1, 2, 3] as const
export type ApifyKeySlot = (typeof APIFY_KEY_SLOTS)[number]

export const APIFY_KEY_STATUSES = ['belum_dicek', 'sehat', 'hampir_habis', 'habis', 'ditolak', 'limit', 'error'] as const
export type ApifyKeyStatus = (typeof APIFY_KEY_STATUSES)[number]

/** From Apify's GET /v2/users/me/limits: the month's usage in USD against the account's limit. */
export interface ApifyUsage {
  usedUsd: number
  limitUsd: number
  cycleEnd: string | null
}

/** One saved key as the admin page and the report see it: never the token itself. */
export interface ApifyKeyInfo {
  slot: ApifyKeySlot
  hint: string
  active: boolean
  status: ApifyKeyStatus
  lastError: string | null
  skipUntil: string | null
  lastUsedAt: string | null
  usage: ApifyUsage | null
  checkedAt: string | null
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** A rejected key is asked again this often, so a key fixed on Apify's side comes back by itself. */
export const REJECTED_SKIP_MS = HOUR
/** A spent key without a known cycle end is asked again after this. */
export const SPENT_SKIP_MS = 6 * HOUR
const RATE_LIMIT_SKIP_MS = MINUTE
/** Share of the month's limit at which a key is reported as nearly spent. */
export const NEARLY_SPENT = 0.8
/** The worker reads each key's usage this often. */
export const CHECK_EVERY_MS = 10 * MINUTE

/** A token as Apify issues it (apify_api_…), trimmed; null for anything else. */
export function readApifyToken(value: string): string | null {
  const token = value.trim()
  return /^[A-Za-z0-9_-]{20,200}$/.test(token) ? token : null
}

/** What the page shows of a token: its last 4 characters. */
export const tokenHint = (token: string) => token.slice(-4)

export function parseApifyUsage(body: unknown): ApifyUsage | null {
  const data = (body as { data?: Record<string, Record<string, unknown> | undefined> } | null)?.data
  const used = data?.current?.monthlyUsageUsd
  const limit = data?.limits?.maxMonthlyUsageUsd
  if (typeof used !== 'number' || typeof limit !== 'number' || !Number.isFinite(used) || !Number.isFinite(limit)) return null
  const end = data?.monthlyUsageCycle?.endAt
  return { usedUsd: used, limitUsd: limit, cycleEnd: typeof end === 'string' && !Number.isNaN(Date.parse(end)) ? end : null }
}

/** The status a usage reading means, and until when a spent key is left out. */
export function statusFromUsage(usage: ApifyUsage, now: number): { status: ApifyKeyStatus; skipUntil: string | null } {
  if (usage.limitUsd > 0 && usage.usedUsd >= usage.limitUsd) {
    return { status: 'habis', skipUntil: usage.cycleEnd ?? new Date(now + SPENT_SKIP_MS).toISOString() }
  }
  if (usage.limitUsd > 0 && usage.usedUsd >= usage.limitUsd * NEARLY_SPENT) return { status: 'hampir_habis', skipUntil: null }
  return { status: 'sehat', skipUntil: null }
}

/**
 * What an Apify error says about the key, or null when it says nothing about it (a timeout, a bad input, Apify down):
 * those are not tried on the next key, because the next key would fail the same way and a timed-out run may be paid.
 */
export function classifyApifyFailure(
  status: number,
  message: string,
  now: number,
  cycleEnd: string | null = null,
): { status: ApifyKeyStatus; skipUntil: string } | null {
  const spent = { status: 'habis' as const, skipUntil: cycleEnd && Date.parse(cycleEnd) > now ? cycleEnd : new Date(now + SPENT_SKIP_MS).toISOString() }
  if (status === 402) return spent
  if (status === 403 && /usage|limit|credit|exceed|balance|plan/i.test(message)) return spent
  if (status === 401 || status === 403) return { status: 'ditolak', skipUntil: new Date(now + REJECTED_SKIP_MS).toISOString() }
  if (status === 429) return { status: 'limit', skipUntil: new Date(now + RATE_LIMIT_SKIP_MS).toISOString() }
  return null
}

/** Whether a key can't serve now: left out by status until `skipUntil`. */
export const isLeftOut = (key: Pick<ApifyKeyInfo, 'skipUntil'>, now: number) => Boolean(key.skipUntil && Date.parse(key.skipUntil) > now)

/**
 * The order to try active keys in for one run: round robin from `turn` over those that can serve, then the left-out
 * ones as a last resort (a spent key fails fast, and its cycle may have reset since).
 */
export function keysInTurn<T extends Pick<ApifyKeyInfo, 'slot' | 'active' | 'skipUntil'>>(keys: T[], turn: number, now: number): T[] {
  const active = keys.filter((key) => key.active).sort((a, b) => a.slot - b.slot)
  const ready = active.filter((key) => !isLeftOut(key, now))
  const start = ready.length ? turn % ready.length : 0
  return [...ready.slice(start), ...ready.slice(0, start), ...active.filter((key) => isLeftOut(key, now))]
}

const usd = (value: number) => `$${value.toFixed(2)}`
const STATUS_TEXT: Record<ApifyKeyStatus, string> = {
  belum_dicek: '⚪ Belum dicek',
  sehat: '🟢 Sehat',
  hampir_habis: '🟡 Hampir habis',
  habis: '🔴 Kuota bulan ini habis',
  ditolak: '🔴 Kunci ditolak Apify',
  limit: '🟡 Kena batas permintaan',
  error: '⚪ Apify tidak menjawab',
}

/** "Kunci 2 (…abcd): 🟢 Sehat · $1.20 dari $5.00 (24%)". */
export function keyLine(key: ApifyKeyInfo, formatDate: (iso: string) => string): string {
  const head = `Kunci ${key.slot} (…${key.hint})`
  if (!key.active) return `${head}: ⚪ Nonaktif`
  const usage = key.usage && key.usage.limitUsd > 0
    ? ` · ${usd(key.usage.usedUsd)} dari ${usd(key.usage.limitUsd)} (${Math.round((key.usage.usedUsd / key.usage.limitUsd) * 100)}%)`
    : ''
  const back = key.status === 'habis' && key.skipUntil ? ` · pulih ${formatDate(key.skipUntil)}` : ''
  return `${head}: ${STATUS_TEXT[key.status]}${usage}${back}`
}

/** Whether every saved key is off, spent or rejected: Apify features then stop. */
export const allKeysDown = (keys: ApifyKeyInfo[], now: number) =>
  keys.length > 0 && keys.every((key) => !key.active || ((key.status === 'habis' || key.status === 'ditolak') && isLeftOut(key, now)))

/** Statuses worth a Telegram message when a key reaches them; a brief rate limit or network error is not. */
const NOTIFIED: ApifyKeyStatus[] = ['sehat', 'hampir_habis', 'habis', 'ditolak']

/** Keys whose status changed since the owner was last told, with the status to record as told. */
export function keysToNotify(keys: (ApifyKeyInfo & { notifiedStatus: string | null })[]): ApifyKeyInfo[] {
  return keys.filter((key) => key.active && NOTIFIED.includes(key.status) && key.status !== key.notifiedStatus
    // A first reading that is simply healthy is news only for a key that was just saved, which has no told status.
    && !(key.status === 'sehat' && key.notifiedStatus === 'hampir_habis'))
}

/** The Telegram message for keys that changed; `down` adds that Apify features stopped. */
export function apifyNoticeMessage(changed: ApifyKeyInfo[], all: ApifyKeyInfo[], down: boolean, formatDate: (iso: string) => string): string {
  return [
    '🔑 STATUS KUNCI APIFY',
    ...changed.map((key) => keyLine(key, formatDate)),
    ...(down ? ['', '⚠️ Semua kunci Apify tidak bisa dipakai. Intel Kompetitor, referensi dari akun lain dan cek username saat onboarding berhenti sampai ada kunci yang pulih atau diganti di Admin › Apify.'] : []),
    ...(all.length > changed.length ? ['', 'Semua kunci:', ...all.map((key) => keyLine(key, formatDate))] : []),
  ].join('\n')
}
