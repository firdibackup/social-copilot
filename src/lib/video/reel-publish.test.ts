import { afterEach, expect, it, vi } from 'vitest'
import { getAppSettings, type AppSettings } from '../app-settings'
import { getPostVideoPath } from './reel-post'
import { isReelHeld, mayPublishReels } from './reel-publish'

const emails: Record<string, string> = { admin: 'admin@uji.test', uji: 'kopi@uji.test', biasa: 'lain@uji.test' }
vi.mock('next/navigation', () => ({ notFound: vi.fn() }))
vi.mock('../app-settings', () => ({ getAppSettings: vi.fn() }))
vi.mock('../auth', () => ({ isAdmin: (user: { email: string }) => user.email === 'admin@uji.test' }))
vi.mock('../supabase', () => ({ db: () => ({ auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: emails[id] } }, error: null }) } } }) }))
vi.mock('./reel-post', () => ({ getPostVideoPath: vi.fn() }))
afterEach(() => vi.unstubAllEnvs())

const set = (reelPublish: AppSettings['reelPublish']) => vi.mocked(getAppSettings).mockResolvedValue({ videoAccess: 'all', reelPublish } as AppSettings)
const who = () => Promise.all(Object.keys(emails).map(mayPublishReels))

it('opens Instagram to the ones the switch names, whoever may use the editor', async () => {
  vi.stubEnv('VIDEO_TEST_EMAILS', 'kopi@uji.test')
  set('test')
  expect(await who()).toEqual([true, true, false])
  set('off')
  expect(await who()).toEqual([false, false, false])
  set('all')
  expect(await who()).toEqual([true, true, true])
})

it('holds a post with a video, never one of photos', async () => {
  set('off')
  vi.mocked(getPostVideoPath).mockResolvedValue('u/video.mp4')
  expect(await isReelHeld('biasa', 'p1')).toBe(true)
  vi.mocked(getPostVideoPath).mockResolvedValue(null)
  expect(await isReelHeld('biasa', 'p1')).toBe(false)
})
