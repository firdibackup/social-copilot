import 'server-only'
import type { SessionUser } from './auth'
import { decryptToken, encryptToken } from './crypto'
import { describeError } from './errors'
import { db, unwrap } from './supabase'
import { refreshTikTokToken, revokeTikTokToken, TikTokApiError, tiktokConfigured, type TikTokToken } from './tiktok-api'
import { allows, allowsId } from './video/access'

const UNIQUE_VIOLATION = '23505'
/** A token this close to its end is refreshed first, so a post under way doesn't outlive it. */
const EXPIRY_MARGIN_MS = 10 * 60_000
/** Longer than a refresh can take, so only a crashed one loses its turn. */
const REFRESH_LEASE_MS = 60_000
const REFRESH_WAIT_MS = 1_000
/** The daily round renews refresh tokens (about 180 days) this long before they end. */
const REFRESH_WINDOW_MS = 30 * 24 * 60 * 60_000

export type TikTokStatus = 'active' | 'needs_reconnect'

/** What the UI may see about the TikTok connection. The tokens never leave this module. */
export interface TikTokConnection {
  displayName: string
  connectedAt: Date
  status: TikTokStatus
}

interface ConnectionRow {
  user_id: string
  account_id: string
  display_name: string
  access_token_enc: string
  refresh_token_enc: string
  token_expires_at: string
  refresh_expires_at: string
  status: TikTokStatus
  connected_at: string
}

/** No usable TikTok login: never connected, connected for another Instagram account, expired or revoked. */
export class TikTokReconnectError extends Error {
  override name = 'TikTokReconnectError'
}

/** The TikTok account is already connected to another user of the app. */
export class TikTokTakenError extends Error {
  override name = 'TikTokTakenError'
}

/**
 * Whether this user may post to TikTok. Until TikTok approves the app only a few private accounts can use it, so it
 * stays with admins and test accounts until TIKTOK_ACCESS is `all`.
 */
export async function mayPostToTikTok(user: SessionUser | string): Promise<boolean> {
  if (!tiktokConfigured()) return false
  const access = process.env.TIKTOK_ACCESS === 'all' ? 'all' : 'test'
  return typeof user === 'string' ? allowsId(access, user) : allows(access, user)
}

const COLUMNS =
  'user_id, account_id, display_name, access_token_enc, refresh_token_enc, token_expires_at, refresh_expires_at, status, connected_at'

async function loadRow(userId: string): Promise<ConnectionRow | null> {
  return unwrap(await db().from('tiktok_connections').select(COLUMNS).eq('user_id', userId).maybeSingle()) as ConnectionRow | null
}

/** The user's TikTok connection for this Instagram account (brand); one made for another account counts as none. */
export async function getTikTokConnection(userId: string, accountId: string): Promise<TikTokConnection | null> {
  const row = await loadRow(userId)
  if (!row || row.account_id !== accountId) return null
  return { displayName: row.display_name, connectedAt: new Date(row.connected_at), status: row.status }
}

const tokenColumns = (token: TikTokToken) => ({
  access_token_enc: encryptToken(token.accessToken),
  refresh_token_enc: encryptToken(token.refreshToken),
  scopes: token.scopes,
  token_expires_at: token.expiresAt.toISOString(),
  refresh_expires_at: token.refreshExpiresAt.toISOString(),
  refreshing_at: null,
  updated_at: new Date().toISOString(),
})

export async function saveTikTokConnection(
  userId: string,
  accountId: string,
  displayName: string,
  token: TikTokToken,
): Promise<void> {
  const result = await db().from('tiktok_connections').upsert({
    user_id: userId,
    account_id: accountId,
    open_id: token.openId,
    display_name: displayName,
    status: 'active',
    connected_at: new Date().toISOString(),
    ...tokenColumns(token),
  })
  if (result.error?.code === UNIQUE_VIOLATION) throw new TikTokTakenError('Akun TikTok dipakai pengguna lain')
  unwrap(result)
}

/**
 * Removes the user's TikTok connection, all of it or only one made for another account than `keepAccountId`, and takes
 * the app's access back at TikTok. A failed revoke doesn't keep the connection: the owner can also remove it in TikTok.
 * Without keys there is nothing to revoke with, and nobody could have connected.
 */
export async function disconnectTikTok(userId: string, keepAccountId?: string): Promise<void> {
  if (!tiktokConfigured()) return
  let removal = db().from('tiktok_connections').delete().eq('user_id', userId)
  if (keepAccountId) removal = removal.neq('account_id', keepAccountId)
  const rows = unwrap(await removal.select('access_token_enc, refresh_token_enc, token_expires_at')) as
    Pick<ConnectionRow, 'access_token_enc' | 'refresh_token_enc' | 'token_expires_at'>[]
  for (const row of rows) {
    try {
      const expired = new Date(row.token_expires_at) <= new Date()
      const token = expired
        ? (await refreshTikTokToken(decryptToken(row.refresh_token_enc))).accessToken
        : decryptToken(row.access_token_enc)
      await revokeTikTokToken(token)
    } catch (error) {
      console.error('[tiktok] cabut akses gagal:', describeError(error))
    }
  }
}

export async function markTikTokNeedsReconnect(userId: string): Promise<void> {
  unwrap(
    await db()
      .from('tiktok_connections')
      .update({ status: 'needs_reconnect', refreshing_at: null, updated_at: new Date().toISOString() })
      .eq('user_id', userId),
  )
}

/** Takes the turn to refresh. Two processes sending the same refresh token would end the login for good. */
async function claimRefresh(row: ConnectionRow): Promise<boolean> {
  const cutoff = new Date(Date.now() - REFRESH_LEASE_MS).toISOString()
  const rows = unwrap(
    await db()
      .from('tiktok_connections')
      .update({ refreshing_at: new Date().toISOString() })
      .eq('user_id', row.user_id)
      .eq('refresh_token_enc', row.refresh_token_enc)
      .or(`refreshing_at.is.null,refreshing_at.lt.${cutoff}`)
      .select('user_id'),
  ) as unknown[]
  return rows.length === 1
}

/** Refreshes and stores both new tokens. Null when another process has the turn. */
async function refreshStored(row: ConnectionRow): Promise<string | null> {
  if (!(await claimRefresh(row))) return null
  try {
    const token = await refreshTikTokToken(decryptToken(row.refresh_token_enc))
    unwrap(await db().from('tiktok_connections').update(tokenColumns(token)).eq('user_id', row.user_id).eq('refresh_token_enc', row.refresh_token_enc))
    return token.accessToken
  } catch (error) {
    if (error instanceof TikTokApiError && error.isInvalidToken) {
      await markTikTokNeedsReconnect(row.user_id)
      throw new TikTokReconnectError('Login TikTok ditolak saat diperbarui')
    }
    unwrap(await db().from('tiktok_connections').update({ refreshing_at: null }).eq('user_id', row.user_id))
    throw error
  }
}

/** A usable access token for the TikTok account connected for `accountId`. Throws TikTokReconnectError without one. */
export async function getTikTokAccessToken(
  userId: string,
  accountId: string,
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<string> {
  // A refresh elsewhere takes a moment; its new token is then simply read.
  for (let turn = 0; turn <= REFRESH_LEASE_MS / REFRESH_WAIT_MS; turn++) {
    const row = await loadRow(userId)
    if (!row) throw new TikTokReconnectError('TikTok belum terhubung')
    if (row.account_id !== accountId) throw new TikTokReconnectError('TikTok terhubung untuk akun Instagram lain')
    if (row.status === 'needs_reconnect') throw new TikTokReconnectError('Login TikTok perlu diperbarui')
    if (new Date(row.token_expires_at).getTime() - Date.now() > EXPIRY_MARGIN_MS) return decryptToken(row.access_token_enc)
    if (new Date(row.refresh_expires_at).getTime() <= Date.now()) {
      await markTikTokNeedsReconnect(userId)
      throw new TikTokReconnectError('Login TikTok kedaluwarsa')
    }
    const token = await refreshStored(row)
    if (token) return token
    await wait(REFRESH_WAIT_MS)
  }
  throw new Error('Token TikTok sedang diperbarui')
}

/** The worker's daily round, so a login nobody used for months doesn't run out. Returns how many were refreshed. */
export async function refreshExpiringTikTokTokens(now = new Date()): Promise<number> {
  if (!tiktokConfigured()) return 0
  const rows = unwrap(
    await db()
      .from('tiktok_connections')
      .select(COLUMNS)
      .eq('status', 'active')
      .gt('refresh_expires_at', now.toISOString())
      .lt('refresh_expires_at', new Date(now.getTime() + REFRESH_WINDOW_MS).toISOString()),
  ) as ConnectionRow[]
  let refreshed = 0
  for (const row of rows) {
    try {
      if (await refreshStored(row)) refreshed += 1
    } catch (error) {
      console.error('[tiktok] refresh harian gagal:', describeError(error))
    }
  }
  return refreshed
}
