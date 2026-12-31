import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApifyError, fetchProfileCaptions, findCompetitors, type Competitor } from './apify'
import { editorialForPrompt, processEditorialReference } from './editorial-reference'
import { chatCompletion } from './nine-router'

vi.mock('server-only', () => ({}))

/** What the code wrote to editorial_references. */
const store = vi.hoisted(() => ({
  updates: [] as Record<string, unknown>[],
  filters: [] as unknown[][],
  row: null as Record<string, unknown> | null,
}))
vi.mock('./supabase', () => ({
  db: () => ({ from: () => ({
    select: () => {
      const chain = { eq: () => chain, maybeSingle: () => ({ data: store.row, error: null }) }
      return chain
    },
    update: (values: Record<string, unknown>) => {
      store.updates.push(values)
      const filter = (...args: unknown[]) => {
        store.filters.push(args)
        return chain
      }
      const chain = { eq: filter, lt: filter, data: null, error: null }
      return chain
    },
  }) }),
  unwrap: (result: { data: unknown }) => result.data,
}))
vi.mock('./ai', async (original) => ({
  ...(await original<typeof import('./ai')>()),
  runLogged: (_user: string, _task: string, _input: unknown, ask: () => Promise<unknown>) => ask(),
}))
vi.mock('./apify', async (original) => ({
  ...(await original<typeof import('./apify')>()),
  findCompetitors: vi.fn(), fetchProfileCaptions: vi.fn(),
  getCachedCompetitors: async () => null, saveCachedCompetitors: async () => undefined,
}))
vi.mock('./brand', () => ({ getBrandFields: async () => ({ name: 'Kopi Senja' }) }))
vi.mock('./connection', () => ({ getConnectedAccountId: async () => 'ig-1', getConnection: async () => null }))
vi.mock('./nine-router', async (original) => ({ ...(await original<typeof import('./nine-router')>()), chatCompletion: vi.fn() }))

const row = {
  user_id: 'user-1', account_id: 'ig-1', status: 'running', requested_username: '', username: '', followers: null, reason: '',
  candidates: [], examples: [], error: null, attempts: 1, requested_at: null, fetched_at: null,
}
const account = (username: string): Competitor => ({
  username, name: username, bio: '', followers: 1000, postsCount: 50, verified: false, avatar: null, recentPosts: [],
})
const slow = new ApifyError('Apify tidak bisa dihubungi (TimeoutError)', 0)
const CAPTION = 'Kenapa kopi susu sering terasa encer? Ini tiga hal yang biasanya terlewat saat menyeduh di rumah setiap pagi.'

beforeEach(() => {
  store.updates.length = 0
  store.filters.length = 0
  vi.mocked(findCompetitors).mockReset()
  vi.mocked(fetchProfileCaptions).mockReset().mockResolvedValue({
    followers: 1000, posts: [{ permalink: null, caption: CAPTION, likes: 90, comments: 4 }],
  })
  vi.mocked(chatCompletion).mockReset()
    .mockResolvedValueOnce(JSON.stringify({ accounts: ['kopi.a', 'kopi.b'], keywords: ['kedai kopi', 'kopi rumahan'] }))
    .mockResolvedValueOnce(JSON.stringify({ username: 'kopi.a', reason: 'Mirip', candidates: [] }))
    .mockResolvedValueOnce(JSON.stringify({ examples: [{
      post: 1, angle: 'masalah seduhan', hook: 'pertanyaan', structure: ['masalah', 'solusi'], benefit: 'rasa', cta: 'simpan', pattern: 'tanya lalu jawab',
    }] }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

const kinds = () => vi.mocked(findCompetitors).mock.calls.map(([search]) => search.kind)

describe('processEditorialReference', () => {
  it('leaves the slow keyword search alone when looking the accounts up found enough', async () => {
    vi.mocked(findCompetitors).mockResolvedValue([account('kopi.a'), account('kopi.b'), account('kopi.c')])
    await processEditorialReference(row)
    expect(kinds()).toEqual(['username'])
    expect(store.updates.at(-1)).toMatchObject({ status: 'ready', username: 'kopi.a' })
  })

  it('goes on with the accounts it has when keyword searches run out of time', async () => {
    vi.mocked(findCompetitors).mockResolvedValueOnce([account('kopi.a')]).mockRejectedValue(slow)
    await processEditorialReference(row)
    expect(kinds()).toEqual(['username', 'keyword', 'keyword'])
    expect(vi.mocked(findCompetitors).mock.calls.every(([, , , timeout]) => timeout === 90_000)).toBe(true)
    expect(store.updates.at(-1)).toMatchObject({ status: 'ready', username: 'kopi.a', error: null })
  })

  it('tries again later, then fails, when no search answered', async () => {
    vi.mocked(findCompetitors).mockRejectedValue(slow)
    await processEditorialReference(row)
    expect(store.updates.at(-1)).toMatchObject({ status: 'pending', error: expect.stringContaining('TimeoutError') })
    vi.mocked(chatCompletion).mockReset().mockResolvedValueOnce(JSON.stringify({ accounts: [], keywords: ['kopi'] }))
    await processEditorialReference({ ...row, attempts: 2 })
    expect(store.updates.at(-1)).toMatchObject({ status: 'failed' })
  })
})

describe('an AI answer that is not valid JSON', () => {
  const chosen = { ...row, requested_username: 'kopi.a' }
  const broken = '{"examples": [{"post": 1, "hook": "kata "kutip" di dalam"}]}'

  it('is asked for again', async () => {
    vi.mocked(chatCompletion).mockReset().mockResolvedValueOnce(broken).mockResolvedValueOnce(JSON.stringify({ examples: [{ post: 1, hook: 'pertanyaan', structure: ['masalah', 'solusi'], pattern: 'tanya lalu jawab' }] }))
    await processEditorialReference(chosen)
    expect(store.updates.at(-1)).toMatchObject({ status: 'ready', username: 'kopi.a' })
  })

  it('counts as a failure to try again, never as captions that are too short', async () => {
    vi.mocked(chatCompletion).mockReset().mockResolvedValue(broken)
    await processEditorialReference(chosen)
    expect(chatCompletion).toHaveBeenCalledTimes(2)
    expect(store.updates.at(-1)).toMatchObject({ status: 'pending' })
  })

  it('leaves an account without a caption worth learning from as it is', async () => {
    vi.mocked(chatCompletion).mockReset().mockResolvedValue('{"examples": []}')
    await processEditorialReference(chosen)
    expect(store.updates.at(-1)).toMatchObject({ status: 'none', username: 'kopi.a' })
  })
})

describe('editorialForPrompt', () => {
  const example = { permalink: null, likes: 90, comments: 4, lift: 2, hook: 'Pertanyaan', structure: ['Masalah', 'Solusi'], angle: 'kopi', benefit: '', cta: '', pattern: 'Jawab cepat' }

  it('gives the patterns of a ready reference, and none when every post did worse than typical', async () => {
    store.row = { ...row, status: 'ready', username: 'kopi.a', examples: [example] }
    expect(await editorialForPrompt('user-1', 'ig-1', 'kopi')).toEqual({ guide: expect.stringContaining('@kopi.a'), used: 1 })
    store.row = { ...store.row, examples: [{ ...example, lift: 0.5 }] }
    expect(await editorialForPrompt('user-1', 'ig-1', 'kopi')).toEqual({ guide: '', used: 0 })
    expect(store.updates).toEqual([])
  })

  it('queues a failed search again when the brand writes, a day after it failed', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T08:00:00Z') })
    store.row = { ...row, status: 'failed', attempts: 2 }
    expect(await editorialForPrompt('user-1', 'ig-1', 'kopi')).toEqual({ guide: '', used: 0 })
    vi.useRealTimers()
    expect(store.updates).toEqual([expect.objectContaining({ status: 'pending', attempts: 0, error: null })])
    // The database decides, so two requests at once queue it once and a fresh failure waits.
    expect(store.filters).toEqual(expect.arrayContaining([['status', 'failed'], ['updated_at', '2026-12-30T08:00:00.000Z']]))
  })
})
