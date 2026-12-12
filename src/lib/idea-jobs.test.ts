import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadAccountBrandContext } from './ai'
import { loadScriptSources, suggestIdeas } from './content-ai'
import { processIdeaJob } from './idea-jobs'
import { addIdeas, recentTitles } from './ideas'
import { RouterApiError } from './nine-router'

vi.mock('server-only', () => ({}))

/** What the code wrote to idea_jobs. */
const store = vi.hoisted(() => ({ updates: [] as Record<string, unknown>[] }))
vi.mock('./supabase', () => {
  const builder = (update?: Record<string, unknown>) => {
    const chain: Record<string, unknown> = {}
    for (const method of ['select', 'eq', 'in', 'limit']) chain[method] = () => chain
    chain.update = (values: Record<string, unknown>) => builder(values)
    chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
      if (update) store.updates.push(update)
      return Promise.resolve({ data: null, error: null }).then(resolve, reject)
    }
    return chain
  }
  return { db: () => ({ from: () => builder() }), unwrap: (result: { data: unknown }) => result.data }
})
vi.mock('./ai', async (original) => ({ ...(await original<typeof import('./ai')>()), loadAccountBrandContext: vi.fn() }))
vi.mock('./content-ai', () => ({ loadScriptSources: vi.fn(), suggestIdeas: vi.fn() }))
vi.mock('./ideas', () => ({ addIdeas: vi.fn(), recentTitles: vi.fn() }))

const job = { id: 'job-1', user_id: 'user-1', account_id: 'ig-1', language: 'en' as const, status: 'running' as const, error: null }
const brand = { name: 'Kopi Senja' } as Awaited<ReturnType<typeof loadAccountBrandContext>>
const sources = { assets: [], accountId: 'ig-1' }

beforeEach(() => {
  store.updates.length = 0
  vi.mocked(loadAccountBrandContext).mockReset().mockResolvedValue(brand)
  vi.mocked(recentTitles).mockReset().mockResolvedValue(['Promo Senin'])
  vi.mocked(loadScriptSources).mockReset().mockResolvedValue(sources)
  vi.mocked(addIdeas).mockReset().mockResolvedValue()
  vi.mocked(suggestIdeas).mockReset().mockImplementation(async (_user, _brand, _recent, save) => {
    await save([])
    return []
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('processIdeaJob', () => {
  it("finds ideas for the job's account in its language, stores them in its list and ends the job", async () => {
    await processIdeaJob(job)

    expect(loadAccountBrandContext).toHaveBeenCalledWith('user-1', 'ig-1')
    expect(suggestIdeas).toHaveBeenCalledWith('user-1', brand, ['Promo Senin'], expect.any(Function), 'en', sources)
    expect(addIdeas).toHaveBeenCalledWith('user-1', 'ig-1', [])
    expect(store.updates.at(-1)).toMatchObject({ status: 'done' })
  })

  it('fails with what the owner should do when the brand is not filled in, without asking the AI', async () => {
    vi.mocked(loadAccountBrandContext).mockResolvedValue(null)
    await processIdeaJob(job)

    expect(suggestIdeas).not.toHaveBeenCalled()
    expect(store.updates.at(-1)).toMatchObject({ status: 'failed', error: expect.stringContaining('Lengkapi Brand') })
  })

  it('ends the job as failed with the AI error text, and never throws', async () => {
    vi.mocked(suggestIdeas).mockRejectedValue(new RouterApiError('busy', 429))
    await expect(processIdeaJob(job)).resolves.toBeUndefined()

    expect(store.updates.at(-1)).toMatchObject({ status: 'failed', error: 'Kuota AI sedang habis. Coba lagi beberapa menit lagi.' })
  })
})
