import { createClient } from '@supabase/supabase-js'
import { beforeEach, expect, it, vi } from 'vitest'

const answer = vi.hoisted(() => vi.fn<typeof fetch>())
vi.mock('server-only', () => ({}))
vi.mock('../supabase', async (original) => ({
  ...await original<typeof import('../supabase')>(),
  db: () => createClient('https://db.test', 'key', { global: { fetch: answer } }),
}))
import { openReelProject, retryVideoJob } from './jobs'

interface Reel { id: string; kind: string; account_id: string; status: string; project_id: string | null; payload: { trendId: string } }
let reels: Reel[] = []
const retried: string[] = []

/** The table as the queries ask it: `?column=eq.value`, `in.(a,b)`, newest first. */
beforeEach(() => {
  retried.length = 0
  answer.mockReset().mockImplementation(async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rpc/retry_video_job')) {
      retried.push((JSON.parse(String(init?.body)) as { p_id: string }).p_id)
      return Response.json('queued')
    }
    const asked = (name: string) => url.searchParams.get(name)
    const one = asked('id')?.slice(3)
    if (one) return Response.json(reels.find((reel) => reel.id === one) ?? null)
    const states = asked('status')!.slice(4, -1).split(',')
    return Response.json(reels.filter((reel) => states.includes(reel.status) && `eq.${reel.account_id}` === asked('account_id')
      && `eq.${reel.payload.trendId}` === asked('payload->>trendId') && (asked('project_id') !== 'not.is.null' || reel.project_id)).slice(0, 1))
  })
})
const reel = (id: string, status: string, values: Partial<Reel> = {}): Reel => ({ id, kind: 'reel', account_id: 'x', status, project_id: `proyek-${id}`, payload: { trendId: 'a' }, ...values })
const scope = { userId: 'u', accountId: 'x' }

it.each(['pending', 'running', 'ready'])('opens the %s Reels of a story instead of making another', async (status) => {
  reels = [reel('1', status)]
  expect(await openReelProject(scope, 'a')).toBe('proyek-1')
  expect([await openReelProject(scope, 'b'), await openReelProject({ ...scope, accountId: 'y' }, 'a')]).toEqual([null, null])
})

it('lets a story be made again after its Reels failed, was cancelled or was deleted', async () => {
  reels = [reel('1', 'failed'), reel('2', 'cancelled'), reel('3', 'ready', { project_id: null })]
  expect(await openReelProject(scope, 'a')).toBeNull()
})

it('does not try a failed Reels again when the story has another one', async () => {
  reels = [reel('lama', 'failed'), reel('baru', 'ready')]
  await expect(retryVideoJob('u', 'lama')).rejects.toMatchObject({ code: 'reel_exists' })
  expect(retried).toEqual([])
  reels = [reel('lama', 'failed')]
  await retryVideoJob('u', 'lama')
  // Another kind of work has no story.
  reels = [reel('suara', 'failed', { kind: 'voice' }), reel('baru', 'ready')]
  await retryVideoJob('u', 'suara')
  expect(retried).toEqual(['lama', 'suara'])
})
