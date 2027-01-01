import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAppSettings, type AppSettings } from '../app-settings'
import { currentUser, requireAccount } from '../auth'
import { canMakeReels, canUseVideo, mayUseTikTok } from './access'
import { requireVideo } from './require-video'

vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('404') } }))
vi.mock('../app-settings', () => ({ getAppSettings: vi.fn(async () => ({ videoAccess: 'test' })) }))
const emails: Record<string, string> = { admin: 'admin@uji.test', uji: 'kopi@uji.test', biasa: 'lain@uji.test' }
vi.mock('../supabase', () => ({ db: () => ({ auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: emails[id] } }, error: null }) } } }) }))
vi.mock('../auth', () => ({ currentUser: vi.fn(), requireAccount: vi.fn(async () => ({ userId: 'u1', accountId: 'ig1' })) }))
beforeEach(() => vi.stubEnv('ADMIN_EMAILS', 'admin@uji.test'))
const who = (...emails: string[]) => Promise.all(emails.map((email) => canUseVideo({ id: 'u1', email })))
afterEach(() => vi.unstubAllEnvs())

describe('video access', () => {
  it('is for admins and the listed test accounts only', async () => {
    vi.stubEnv('VIDEO_TEST_EMAILS', ' Kopi@Uji.test , ')
    expect(await who('admin@uji.test', 'kopi@uji.test', 'lain@uji.test', '')).toEqual([true, true, false, false])
    vi.stubEnv('VIDEO_TEST_EMAILS', '')
    expect(await who('kopi@uji.test')).toEqual([false])
  })

  it('follows the switch in Admin › Pengaturan: off for admins too, or on for everyone', async () => {
    vi.stubEnv('VIDEO_TEST_EMAILS', 'kopi@uji.test')
    vi.mocked(getAppSettings).mockResolvedValue({ videoAccess: 'off' } as AppSettings)
    expect(await who('admin@uji.test', 'kopi@uji.test', 'lain@uji.test')).toEqual([false, false, false])
    vi.mocked(getAppSettings).mockResolvedValue({ videoAccess: 'all' } as AppSettings)
    expect(await who('admin@uji.test', 'kopi@uji.test', 'lain@uji.test')).toEqual([true, true, true])
    vi.mocked(getAppSettings).mockResolvedValue({ videoAccess: 'test' } as AppSettings)
  })

  it.each([
    ['all', 'test', [true, true, false]],
    ['all', 'off', [false, false, false]],
    ['all', 'all', [true, true, true]],
    ['test', 'all', [true, true, false]],
    ['off', 'all', [false, false, false]],
  ] as const)('with the editor on %s and Reels from a story on %s', async (videoAccess, reelAccess, expected) => {
    vi.stubEnv('VIDEO_TEST_EMAILS', 'kopi@uji.test')
    vi.mocked(getAppSettings).mockResolvedValue({ videoAccess, reelAccess } as AppSettings)
    expect(await Promise.all(Object.entries(emails).map(([id, email]) => canMakeReels({ id, email })))).toEqual(expected)
    expect(await Promise.all(Object.keys(emails).map((id) => canMakeReels(id)))).toEqual(expected)
    expect(await Promise.all(Object.keys(emails).map((id) => mayUseTikTok(id)))).toEqual(expected)
    vi.mocked(getAppSettings).mockResolvedValue({ videoAccess: 'test' } as AppSettings)
  })

  it('answers 404 before anything of the account is read', async () => {
    vi.stubEnv('VIDEO_TEST_EMAILS', 'kopi@uji.test')
    vi.mocked(currentUser).mockResolvedValue({ id: 'u2', email: 'lain@uji.test' })
    await expect(requireVideo()).rejects.toThrow('404')
    expect(requireAccount).not.toHaveBeenCalled()
    vi.mocked(currentUser).mockResolvedValue({ id: 'u1', email: 'kopi@uji.test' })
    await expect(requireVideo()).resolves.toEqual({ userId: 'u1', accountId: 'ig1' })
  })
})
