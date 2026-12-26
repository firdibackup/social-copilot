import 'server-only'
import {
  allKeysDown, apifyNoticeMessage, CHECK_EVERY_MS, isLeftOut, keysInTurn, keysToNotify, parseApifyUsage,
  REJECTED_SKIP_MS, statusFromUsage, tokenHint, type ApifyKeyInfo, type ApifyKeySlot, type ApifyKeyStatus,
} from './apify-key-options'
import { decryptToken, encryptToken } from './crypto'
import { describeError } from './errors'
import { formatShortDateTime } from './format'
import { db, unwrap } from './supabase'
import { notifyOwner } from './telegram'

/**
 * Admin › Apify's keys (`apify_keys`, migration 20261227000000_storage_apify.sql): stored encrypted, read by every
 * process through a 30 s copy, taken in turn by `apify.ts`. The worker's `syncApifyKeys` reads each key's usage every
 * 10 minutes and tells the owner on Telegram when a key's status changes. Tokens are never logged or sent to the browser.
 */

interface Row {
  slot: ApifyKeySlot
  token_encrypted: string
  token_hint: string
  active: boolean
  status: ApifyKeyStatus
  last_error: string | null
  skip_until: string | null
  last_used_at: string | null
  usage: ApifyKeyInfo['usage']
  checked_at: string | null
  notified_status: string | null
}

export type StoredApifyKey = ApifyKeyInfo & { notifiedStatus: string | null }

const toInfo = (row: Row): StoredApifyKey => ({
  slot: row.slot, hint: row.token_hint, active: row.active, status: row.status, lastError: row.last_error, skipUntil: row.skip_until,
  lastUsedAt: row.last_used_at, usage: row.usage, checkedAt: row.checked_at, notifiedStatus: row.notified_status,
})

async function readRows(): Promise<Row[]> {
  return unwrap(await db().from('apify_keys').select('*').order('slot')) as Row[]
}

/** The saved keys without their tokens, for Admin › Apify and the credit report. */
export async function listApifyKeys(): Promise<StoredApifyKey[]> {
  return (await readRows()).map(toInfo)
}

const CACHE_MS = 30_000
let cache: { at: number; keys: (StoredApifyKey & { token: string })[]; saved: number } | null = null
/** Left out in this process after a failed run, before the next read of the table shows it. */
const skips = new Map<number, string>()
let turn = 0

function decrypt(row: Row): (StoredApifyKey & { token: string }) | null {
  try {
    return { ...toInfo(row), token: decryptToken(row.token_encrypted) }
  } catch (error) {
    console.error(`[apify] kunci ${row.slot} tidak bisa dibuka:`, describeError(error))
    return null
  }
}

export interface ApifyTurnKey {
  /** 0 is APIFY_TOKEN from the env, used only while no key is saved. */
  slot: number
  token: string
  status: ApifyKeyStatus | null
  cycleEnd: string | null
}

/** The tokens to try for one run, in turn. Before the migration, or with no key saved, APIFY_TOKEN alone. */
export async function apifyKeysInTurn(now = Date.now()): Promise<ApifyTurnKey[]> {
  if (!cache || now - cache.at > CACHE_MS) {
    try {
      const rows = await readRows()
      cache = { at: now, keys: rows.map(decrypt).filter((key) => key !== null), saved: rows.length }
    } catch (error) {
      console.warn('[apify] kunci tersimpan tidak terbaca:', describeError(error))
      cache = { at: now, keys: cache?.keys ?? [], saved: cache?.saved ?? 0 }
    }
  }
  if (cache.saved === 0) {
    const token = process.env.APIFY_TOKEN?.trim()
    return token ? [{ slot: 0, token, status: null, cycleEnd: null }] : []
  }
  const keys = cache.keys.map((key) => {
    const skip = skips.get(key.slot)
    return skip && (!key.skipUntil || skip > key.skipUntil) ? { ...key, skipUntil: skip } : key
  })
  return keysInTurn(keys, turn++, now).map((key) => ({ slot: key.slot, token: key.token, status: key.status, cycleEnd: key.usage?.cycleEnd ?? null }))
}

/** Best effort: a status write that fails never fails the run it describes. */
const quietly = (what: string, work: () => PromiseLike<unknown>) =>
  Promise.resolve().then(work).catch((error: unknown) => console.warn(`[apify] ${what} gagal disimpan:`, describeError(error)))

/** A run on this key worked; a key that was marked spent or rejected is healthy again. */
export function markApifyKeyUsed(key: ApifyTurnKey): Promise<unknown> {
  if (key.slot === 0) return Promise.resolve()
  skips.delete(key.slot)
  const healed = key.status === 'habis' || key.status === 'ditolak' || key.status === 'limit' || key.status === 'error'
  return quietly('pemakaian kunci', () => db().from('apify_keys').update({
    last_used_at: new Date().toISOString(),
    ...(healed ? { status: 'sehat', skip_until: null, last_error: null } : {}),
  }).eq('slot', key.slot).then(unwrap))
}

/** A run on this key failed for a reason that is the key's: leave it out and try the next one. */
export function markApifyKeyFailed(key: ApifyTurnKey, failure: { status: ApifyKeyStatus; skipUntil: string }, message: string): Promise<unknown> {
  if (key.slot === 0) return Promise.resolve()
  skips.set(key.slot, failure.skipUntil)
  console.warn(`[apify] kunci ${key.slot} dilewati (${failure.status}) sampai ${failure.skipUntil}`)
  return quietly('status kunci', () => db().from('apify_keys').update({
    status: failure.status, skip_until: failure.skipUntil, last_error: message.slice(0, 300),
  }).eq('slot', key.slot).then(unwrap))
}

/** Reads one key's usage from Apify and what it means for the row; never throws. */
async function checkRow(row: Row, token: string, now: number): Promise<Partial<Row>> {
  const checked = { checked_at: new Date(now).toISOString() }
  try {
    const response = await fetch('https://api.apify.com/v2/users/me/limits', {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const message = (body as { error?: { message?: unknown } } | null)?.error?.message
      const text = typeof message === 'string' && message ? message.slice(0, 300) : `HTTP ${response.status}`
      const failure = response.status === 401 || response.status === 403
        ? { status: 'ditolak' as const, skipUntil: new Date(now + REJECTED_SKIP_MS).toISOString() }
        : null
      return failure ? { ...checked, status: failure.status, skip_until: failure.skipUntil, last_error: text } : { ...checked, last_error: text }
    }
    const usage = parseApifyUsage(body)
    if (!usage) return { ...checked, last_error: 'Jawaban pemakaian Apify tidak terbaca' }
    // A run that Apify refused as spent wins over a reading that still shows room, until its time is up.
    if (row.status === 'habis' && isLeftOut({ skipUntil: row.skip_until }, now)) return { ...checked, usage }
    const next = statusFromUsage(usage, now)
    return { ...checked, usage, status: next.status, skip_until: next.skipUntil, last_error: null }
  } catch (error) {
    return { ...checked, last_error: `Apify tidak bisa dihubungi (${describeError(error)})`.slice(0, 300) }
  }
}

async function checkAndStore(rows: Row[], now: number): Promise<void> {
  await Promise.all(rows.map(async (row) => {
    let token: string
    try {
      token = decryptToken(row.token_encrypted)
    } catch {
      unwrap(await db().from('apify_keys').update({ status: 'ditolak', last_error: 'Kunci tidak bisa dibuka; simpan ulang kuncinya' }).eq('slot', row.slot))
      return
    }
    const patch = await checkRow(row, token, now)
    unwrap(await db().from('apify_keys').update(patch).eq('slot', row.slot))
    if (patch.status) skips.delete(row.slot)
  }))
}

const formatDate = (iso: string) => formatShortDateTime(new Date(iso))

/**
 * The worker's minute: reads the usage of active keys not read for 10 minutes (and those just saved), then tells the
 * owner about keys whose status changed. A Telegram message that fails is tried again next minute.
 */
export async function syncApifyKeys(now = Date.now()): Promise<void> {
  const rows = await readRows()
  const due = rows.filter((row) => row.active && (!row.checked_at || now - Date.parse(row.checked_at) >= CHECK_EVERY_MS
    || (row.skip_until !== null && Date.parse(row.skip_until) <= now && (row.status === 'habis' || row.status === 'ditolak'))))
  if (due.length) await checkAndStore(due, now)
  const keys = due.length ? await listApifyKeys() : rows.map(toInfo)
  const changed = keysToNotify(keys)
  if (!changed.length) return
  const sent = await notifyOwner(apifyNoticeMessage(changed, keys, allKeysDown(keys, now), formatDate))
  if (!sent) return
  await Promise.all(changed.map(async (key) =>
    unwrap(await db().from('apify_keys').update({ notified_status: key.status }).eq('slot', key.slot))))
}

/** Cek sekarang on Admin › Apify: reads every active key's usage at once. */
export async function checkApifyKeysNow(): Promise<void> {
  await checkAndStore((await readRows()).filter((row) => row.active), Date.now())
  cache = null
}

/** A new or replaced key in a slot; it is checked at once, and the worker tells the owner how it went. */
export async function saveApifyKey(adminId: string, slot: ApifyKeySlot, token: string): Promise<void> {
  const now = new Date().toISOString()
  unwrap(await db().from('apify_keys').upsert({
    slot, token_encrypted: encryptToken(token), token_hint: tokenHint(token), active: true, status: 'belum_dicek', last_error: null,
    skip_until: null, last_used_at: null, usage: null, checked_at: null, notified_status: null, updated_at: now, updated_by: adminId,
  }))
  skips.delete(slot)
  cache = null
  const rows = (await readRows()).filter((row) => row.slot === slot)
  await checkAndStore(rows, Date.now())
}

export async function setApifyKeyActive(adminId: string, slot: ApifyKeySlot, active: boolean): Promise<void> {
  unwrap(await db().from('apify_keys').update({ active, updated_at: new Date().toISOString(), updated_by: adminId }).eq('slot', slot))
  cache = null
}

export async function deleteApifyKey(slot: ApifyKeySlot): Promise<void> {
  unwrap(await db().from('apify_keys').delete().eq('slot', slot))
  skips.delete(slot)
  cache = null
}
