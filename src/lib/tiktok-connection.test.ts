import { beforeEach, describe, expect, it, vi } from 'vitest'
import { decryptToken, encryptToken } from './crypto'
import { refreshTikTokToken, TikTokApiError } from './tiktok-api'
import { getTikTokAccessToken, TikTokReconnectError } from './tiktok-connection'

type Row = Record<string, unknown>
const fake = vi.hoisted(() => ({ row: null as Record<string, unknown> | null }))

/** One stored row; an update lands only when its filters match, like the lease in the database. */
vi.mock('./supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./supabase')>()),
  db: () => ({
    from: () => {
      let values: Row | null = null
      const filters: ((row: Row) => boolean)[] = []
      const run = () => {
        if (!values) return { data: fake.row && { ...fake.row }, error: null }
        if (!fake.row || !filters.every((matches) => matches(fake.row!))) return { data: [], error: null }
        Object.assign(fake.row, values)
        return { data: [fake.row], error: null }
      }
      const query = {
        select: () => query,
        update: (next: Row) => { values = next; return query },
        eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return query },
        or: () => { filters.push((row) => !row.refreshing_at); return query },
        maybeSingle: async () => run(),
        then: (resolve: (result: unknown) => unknown) => Promise.resolve(run()).then(resolve),
      }
      return query
    },
  }),
}))
vi.mock('./tiktok-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./tiktok-api')>()),
  refreshTikTokToken: vi.fn(),
}))

const inHours = (hours: number) => new Date(Date.now() + hours * 60 * 60_000)
const noWait = async () => {}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'))
  fake.row = {
    user_id: 'user-1',
    account_id: 'ig1',
    display_name: 'Kopi Senja',
    access_token_enc: encryptToken('lama'),
    refresh_token_enc: encryptToken('refresh-lama'),
    token_expires_at: inHours(-1).toISOString(),
    refresh_expires_at: inHours(1000).toISOString(),
    refreshing_at: null,
    status: 'active',
  }
  vi.mocked(refreshTikTokToken).mockResolvedValue({
    openId: 'o',
    accessToken: 'baru',
    refreshToken: 'refresh-baru',
    scopes: ['video.publish'],
    expiresAt: inHours(2),
    refreshExpiresAt: inHours(4000),
  })
})

describe('getTikTokAccessToken', () => {
  it('uses the stored token while it lasts', async () => {
    fake.row!.token_expires_at = inHours(1).toISOString()

    expect(await getTikTokAccessToken('user-1', 'ig1', noWait)).toBe('lama')
    expect(refreshTikTokToken).not.toHaveBeenCalled()
  })

  it('refreshes an old one and stores both new tokens', async () => {
    expect(await getTikTokAccessToken('user-1', 'ig1', noWait)).toBe('baru')
    expect(refreshTikTokToken).toHaveBeenCalledWith('refresh-lama')
    expect(decryptToken(fake.row!.refresh_token_enc as string)).toBe('refresh-baru')
    expect(fake.row!.refreshing_at).toBeNull()
  })

  it('sends the refresh token once when two ask at the same time', async () => {
    const tokens = await Promise.all([getTikTokAccessToken('user-1', 'ig1', noWait), getTikTokAccessToken('user-1', 'ig1', noWait)])

    expect(tokens).toEqual(['baru', 'baru'])
    expect(refreshTikTokToken).toHaveBeenCalledTimes(1)
  })

  it('asks for a new login when TikTok says the old one is dead', async () => {
    vi.mocked(refreshTikTokToken).mockRejectedValue(new TikTokApiError('Expired', 'invalid_grant', 400))

    await expect(getTikTokAccessToken('user-1', 'ig1', noWait)).rejects.toBeInstanceOf(TikTokReconnectError)
    expect(fake.row!.status).toBe('needs_reconnect')
  })

  it('keeps the login when TikTok only had a hiccup', async () => {
    vi.mocked(refreshTikTokToken).mockRejectedValue(new TikTokApiError('HTTP 502', null, 502))

    await expect(getTikTokAccessToken('user-1', 'ig1', noWait)).rejects.toThrow('HTTP 502')
    expect(fake.row).toMatchObject({ status: 'active', refreshing_at: null })
  })

  it('never uses a login made for another Instagram account', async () => {
    await expect(getTikTokAccessToken('user-1', 'ig2', noWait)).rejects.toBeInstanceOf(TikTokReconnectError)
  })
})
