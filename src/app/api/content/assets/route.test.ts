import { beforeEach, expect, it, vi } from 'vitest'
import { listAssets, loadAssetsByIds, type Asset } from '@/lib/assets'
import { GET } from './route'

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/auth', () => ({ requireAccount: async () => ({ userId: 'user', accountId: 'account' }) }))
vi.mock('@/lib/assets', () => ({ listAssets: vi.fn(), loadAssetsByIds: vi.fn(async () => []), withGroupNames: async (_user: string, assets: unknown) => assets }))

const ask = (query = '') => GET(new Request(`https://app.test/api/content/assets${query}`))

beforeEach(() => vi.clearAllMocks())

it('reads own photos and AI results apart, so a pile of slides cannot push the own photos out of the picker', async () => {
  vi.mocked(listAssets).mockImplementation(async (_user, _account, set) => [{ id: set, origin: set === 'ai' ? 'ai' : 'upload' } as Asset])
  const response = await ask()
  expect(await response.json()).toEqual([{ id: 'mine', origin: 'upload' }, { id: 'ai', origin: 'ai' }])
  expect(vi.mocked(listAssets).mock.calls).toEqual([['user', 'account', 'mine'], ['user', 'account', 'ai']])
  expect(response.headers.get('cache-control')).toBe('private, no-store')
})

it('adds the photos a script names that are older than the newest ones, and only asks for those', async () => {
  const [shown, older] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
  vi.mocked(listAssets).mockImplementation(async (_user, _account, set) => (set === 'mine' ? [{ id: shown } as Asset] : []))
  vi.mocked(loadAssetsByIds).mockResolvedValueOnce([{ id: older } as Asset])
  const response = await ask(`?ids=${shown},${older},attachment`)
  expect(await response.json()).toEqual([{ id: shown }, { id: older }])
  expect(vi.mocked(loadAssetsByIds)).toHaveBeenCalledWith('user', [older])
})

it('answers 500 when one of them cannot be read', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(listAssets).mockRejectedValue(new Error('db'))
  expect((await ask()).status).toBe(500)
})
