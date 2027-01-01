import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'

const answer = vi.hoisted(() => vi.fn<typeof fetch>())
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase', async (original) => ({
  ...await original<typeof import('@/lib/supabase')>(),
  db: () => createClient('https://db.test', 'key', { global: { fetch: answer } }),
}))
import { reelsMade } from './reels-made'

it('opens the newest Reels of a story, with an address that does not grow with the stories', async () => {
  answer.mockResolvedValue(Response.json([{ project_id: 'baru', trend: 'a' }, { project_id: 'b1', trend: 'b' }, { project_id: 'lama', trend: 'a' }]))
  expect(await reelsMade({ userId: 'u', accountId: 'x' })).toEqual({ a: 'baru', b: 'b1' })
  expect(String(answer.mock.calls[0][0]).length).toBeLessThan(1000)
})
