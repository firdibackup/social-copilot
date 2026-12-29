import { afterEach, expect, it, vi } from 'vitest'
import { dailyLimit } from './jobs'
import { DAILY_LIMITS } from './options'

afterEach(() => { vi.unstubAllEnvs() })

it('gives more work a day only where the environment says so, and never less', () => {
  vi.stubEnv('VIDEO_DAILY_LIMIT', undefined)
  expect([dailyLimit('reel'), dailyLimit('voice')]).toEqual([DAILY_LIMITS.reel, DAILY_LIMITS.voice])
  vi.stubEnv('VIDEO_DAILY_LIMIT', '200')
  expect([dailyLimit('reel'), dailyLimit('voice')]).toEqual([200, 300])
  vi.stubEnv('VIDEO_DAILY_LIMIT', 'banyak')
  expect(dailyLimit('reel')).toBe(20)
  expect(dailyLimit('render', 5)).toBe(5)
})
