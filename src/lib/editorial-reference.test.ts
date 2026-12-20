import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApifyError, fetchProfileCaptions, findCompetitors, type Competitor } from './apify'
import { processEditorialReference } from './editorial-reference'
import { chatCompletion } from './nine-router'

vi.mock('server-only', () => ({}))

/** What the code wrote to editorial_references. */
const store = vi.hoisted(() => ({ updates: [] as Record<string, unknown>[] }))
vi.mock('./supabase', () => ({
  db: () => ({ from: () => ({
    update: (values: Record<string, unknown>) => {
      store.updates.push(values)
      const chain = { eq: () => chain, data: null, error: null }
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
