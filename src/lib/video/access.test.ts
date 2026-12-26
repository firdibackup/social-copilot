import { afterEach, describe, expect, it, vi } from 'vitest'
import { currentUser, requireAccount } from '../auth'
import { canUseVideo, requireVideo } from './access'

vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('404') } }))
vi.mock('../auth', () => ({ currentUser: vi.fn(), requireAccount: vi.fn(async () => ({ userId: 'u1', accountId: 'ig1' })), isAdmin: (user: { email: string }) => user.email === 'admin@uji.test' }))
afterEach(() => vi.unstubAllEnvs())

describe('video access', () => {
  it('is for admins and the listed test accounts only', () => {
    vi.stubEnv('VIDEO_TEST_EMAILS', ' Kopi@Uji.test , ')
    expect(['admin@uji.test', 'kopi@uji.test', 'lain@uji.test', ''].map((email) => canUseVideo({ id: 'u1', email }))).toEqual([true, true, false, false])
    vi.stubEnv('VIDEO_TEST_EMAILS', '')
    expect(canUseVideo({ id: 'u1', email: 'kopi@uji.test' })).toBe(false)
    vi.stubEnv('VIDEO_TEST_EMAILS', '*')
    expect(canUseVideo({ id: 'u1', email: 'lain@uji.test' })).toBe(true)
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
