import { beforeEach, expect, it, vi } from 'vitest'
import { listAssets, type Asset } from '@/lib/assets'
import { GET } from './route'

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/auth', () => ({ requireAccount: async () => ({ userId: 'user', accountId: 'account' }) }))
vi.mock('@/lib/assets', () => ({ listAssets: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

it('reads own photos and AI results apart, so a pile of slides cannot push the own photos out of the picker', async () => {
  vi.mocked(listAssets).mockImplementation(async (_user, _account, set) => [{ id: set, origin: set === 'ai' ? 'ai' : 'upload' } as Asset])
  const response = await GET()
  expect(await response.json()).toEqual([{ id: 'mine', origin: 'upload' }, { id: 'ai', origin: 'ai' }])
  expect(vi.mocked(listAssets).mock.calls).toEqual([['user', 'account', 'mine'], ['user', 'account', 'ai']])
  expect(response.headers.get('cache-control')).toBe('private, no-store')
})

it('answers 500 when one of them cannot be read', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(listAssets).mockRejectedValue(new Error('db'))
  expect((await GET()).status).toBe(500)
})
