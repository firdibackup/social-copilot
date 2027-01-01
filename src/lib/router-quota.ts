import 'server-only'
import { describeError } from './errors'
import { GEMINI_IMAGE_MODEL } from './app-settings'
import { env } from './env'
import { imageQuotaSpentUntil } from './nine-router'
import { imageCounts, parseUsage, quotaConnections, readAccount, readGeminiAccount, readSnapshot, type QuotaSnapshot, type RouterConnection } from './router-quota-options'
import { db } from './supabase'

/**
 * Reads 9Router's dashboard API for the provider quota shown in Admin. That API takes the dashboard
 * password (`ROUTER_DASHBOARD_PASSWORD`), not the API key, so only the worker reads it and stores a
 * snapshot in `router_quota`. GET requests only: the usage routes have reset endpoints beside them.
 */

const REQUEST_TIMEOUT_MS = 30_000
/** Image costs are learned from readings at least this far apart, though the worker reads every minute. */
const LEARN_EVERY_MS = 5 * 60_000

let session: string | null = null

/** The dashboard lives at the API's origin: an absolute path drops the `/v1`. */
const dashboardUrl = (path: string) => new URL(path, env('ROUTER_API_BASE_URL'))

export function quotaConfigured(): boolean {
  return Boolean(process.env.ROUTER_DASHBOARD_PASSWORD?.trim())
}

async function login(): Promise<string> {
  const response = await fetch(dashboardUrl('/api/auth/login'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: process.env.ROUTER_DASHBOARD_PASSWORD?.trim() }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith('auth_token='))
  if (!response.ok || !cookie) throw new Error(`login dasbor 9Router gagal (HTTP ${response.status})`)
  return cookie.split(';')[0]
}

/** One dashboard GET; logs in again once when the session has expired. */
async function dashboardGet(path: string): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt++) {
    session ??= await login()
    const response = await fetch(dashboardUrl(path), { headers: { cookie: session }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    if (response.status === 401 && attempt === 0) {
      session = null
      continue
    }
    if (!response.ok) throw new Error(`${path.split('?')[0]} HTTP ${response.status}`)
    return response.json()
  }
  throw new Error('sesi dasbor 9Router ditolak')
}

/** The latest snapshot for Admin, or null before the worker has read one. */
export async function getRouterQuota(): Promise<QuotaSnapshot | null> {
  const { data, error } = await db().from('router_quota').select('snapshot').eq('id', 1).maybeSingle()
  if (error) throw error
  return readSnapshot(data?.snapshot)
}

/** Reads every account's quota once and stores the new snapshot, which it returns. */
export async function refreshRouterQuota(): Promise<QuotaSnapshot> {
  const [providers, stats, weekStats, previous] = await Promise.all([
    dashboardGet('/api/providers'),
    dashboardGet('/api/usage/stats?period=all'),
    dashboardGet('/api/usage/stats?period=7d'),
    getRouterQuota(),
  ])
  const list = typeof providers === 'object' && providers !== null && Array.isArray((providers as { connections?: unknown }).connections)
    ? ((providers as { connections: RouterConnection[] }).connections)
    : []
  const counts = imageCounts(stats)
  const weekCounts = imageCounts(weekStats)
  // Counted by the worker that makes the images: this loop runs in the same process.
  const geminiSpentUntil = imageQuotaSpentUntil(GEMINI_IMAGE_MODEL)
  const checkedAt = new Date().toISOString()
  const ratesAt = previous?.ratesAt ?? previous?.checkedAt
  const learn = !ratesAt || Date.parse(checkedAt) - Date.parse(ratesAt) >= LEARN_EVERY_MS
  const accounts = []
  for (const connection of quotaConnections(list)) {
    if (connection.provider === 'antigravity') {
      accounts.push(readGeminiAccount(connection, counts.get(connection.id) ?? 0, weekCounts.get(connection.id) ?? 0, geminiSpentUntil))
      continue
    }
    let usage = null
    try {
      usage = parseUsage(connection.provider, await dashboardGet(`/api/usage/${encodeURIComponent(connection.id)}`))
    } catch (error) {
      console.warn(`[kuota] ${connection.provider} ${connection.number} tidak terbaca:`, describeError(error))
    }
    const before = previous?.accounts.find((account) => account.id === connection.id)
    accounts.push(readAccount(connection, usage, counts.get(connection.id) ?? 0, before, learn))
  }
  const snapshot: QuotaSnapshot = { checkedAt, ratesAt: learn ? checkedAt : ratesAt, accounts }
  const { error } = await db().from('router_quota').upsert({ id: 1, snapshot, updated_at: snapshot.checkedAt })
  if (error) throw error
  return snapshot
}
