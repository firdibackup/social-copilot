import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAppSettings, type AppSettings } from '../app-settings'
import { currentUser, requireAccount } from '../auth'
import { canUseVideo, requireVideo } from './access'

vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('404') } }))
vi.mock('../app-settings', () => ({ getAppSettings: vi.fn(async () => ({ videoAccess: 'test' })) }))
vi.mock('../auth', () => ({ currentUser: vi.fn(), requireAccount: vi.fn(async () => ({ userId: 'u1', accountId: 'ig1' })), isAdmin: (user: { email: string }) => user.email === 'admin@uji.test' }))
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

  it('answers 404 before anything of the account is read', async () => {
    vi.stubEnv('VIDEO_TEST_EMAILS', 'kopi@uji.test')
    vi.mocked(currentUser).mockResolvedValue({ id: 'u2', email: 'lain@uji.test' })
    await expect(requireVideo()).rejects.toThrow('404')
    expect(requireAccount).not.toHaveBeenCalled()
    vi.mocked(currentUser).mockResolvedValue({ id: 'u1', email: 'kopi@uji.test' })
    await expect(requireVideo()).resolves.toEqual({ userId: 'u1', accountId: 'ig1' })
  })
})
