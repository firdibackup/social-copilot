import { beforeEach, describe, expect, it, vi } from 'vitest'
import { remainingCredits, trialStatus } from '../ai'
import { DEFAULT_TRIAL_LIMITS } from '../billing-options'
import { DEFAULT_CATALOG } from '../billing-catalog-options'
import { db } from '../supabase'
import { VideoError } from './error'
import { assertExportLength, exportCharge, exportTerms } from './export-terms'

vi.mock('../ai', () => ({ remainingCredits: vi.fn(), trialStatus: vi.fn() }))
vi.mock('../billing-catalog', () => ({ getBillingCatalog: async () => ({ version: 1, catalog: DEFAULT_CATALOG }) }))
vi.mock('../supabase', async (original) => ({ ...await original<typeof import('../supabase')>(), db: vi.fn() }))

const now = new Date('2026-12-29T12:00:00Z')
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000)

describe('exportCharge', () => {
  const ask = (values: Partial<Parameters<typeof exportCharge>[0]> = {}) => exportCharge({ last: null, repeats: 0, reel: false, trialRepeats: null, now, ...values })
  it('charges a first export and one a day later, and nothing in between', () => {
    expect([ask(), ask({ last: ago(23.9), repeats: 12 }), ask({ last: ago(24) })]).toEqual(['paid', 'repeat', 'paid'])
  })
  it('has the first export of a Reels in its price, not the ones after a day', () => {
    expect([ask({ reel: true }), ask({ reel: true, last: ago(1) }), ask({ reel: true, last: ago(30) })]).toEqual(['reel', 'repeat', 'paid'])
  })
  it('counts the repeats of a free account', () => {
    expect([ask({ trialRepeats: 3 }), ask({ trialRepeats: 3, last: ago(1), repeats: 2 }), ask({ trialRepeats: 3, last: ago(1), repeats: 3 })]).toEqual(['trial', 'repeat', 'trial'])
  })
})

/** Answers each table: the finished renders, the finished reels, the used videos of a free account, and how today's exports went. */
function database(renders: { charge: string; finished_at: string }[], used = 0, today: string[] = []) {
  vi.mocked(db).mockReturnValue({ from: (table: string) => {
    let kind = ''
    let asked = ''
    const query = {
      select: (columns: string) => { asked = columns; return query }, gt: () => query, not: () => query, order: () => query, eq: (column: string, value: string) => { if (column === 'kind') kind = value; return query },
      limit: async () => ({ data: asked === 'status' ? today.map((status) => ({ status })) : kind === 'render' ? renders : [], error: null }),
      maybeSingle: async () => ({ data: table === 'trial_usage' && used ? { used } : null, error: null }),
    }
    return query
  } } as never)
}

describe('exportTerms', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now, toFake: ['Date'] })
    vi.mocked(trialStatus).mockResolvedValue(null)
    vi.mocked(remainingCredits).mockResolvedValue({ remaining: 70, period: { plan: { id: 'max' } } } as never)
    return () => vi.useRealTimers()
  })
  const trial = () => vi.mocked(trialStatus).mockResolvedValue({ limits: DEFAULT_TRIAL_LIMITS } as never)

  it('prices a plan by its credits and its own exports a day', async () => {
    database([])
    expect(await exportTerms('u1', 'p1')).toEqual({ charge: 'paid', cost: 20, left: 70, until: null, perDay: 20, full: false, trial: null })
    database([{ charge: 'repeat', finished_at: ago(1).toISOString() }, { charge: 'paid', finished_at: ago(2).toISOString() }])
    expect(await exportTerms('u1', 'p1')).toMatchObject({ charge: 'repeat', cost: 0, until: ago(-22).toISOString() })
  })

  it('says when the day has no export left, as the queue counts it', async () => {
    vi.mocked(remainingCredits).mockResolvedValue({ remaining: 70, period: { plan: { id: 'lite' } } } as never)
    const full = async (today: string[]) => { database([], 0, today); return (await exportTerms('u1', 'p1')).full }
    const made = (count: number, status = 'ready') => Array<string>(count).fill(status)
    expect([await full(made(4)), await full(made(5)), await full([...made(4), ...made(9, 'cancelled')]), await full(made(30, 'failed'))]).toEqual([false, true, false, true])
  })

  it('gives a free account one video, its repeats, and the day it is deleted', async () => {
    trial()
    database([])
    expect(await exportTerms('u1', 'p1')).toMatchObject({ charge: 'trial', cost: 1, left: 1, trial: { maxSeconds: 60, repeats: 3, days: 7, deleteAt: null } })
    database([{ charge: 'repeat', finished_at: ago(1).toISOString() }, { charge: 'trial', finished_at: ago(2).toISOString() }], 1)
    expect(await exportTerms('u1', 'p1')).toMatchObject({ charge: 'repeat', cost: 0, left: 0, trial: { repeats: 2, deleteAt: ago(1 - 7 * 24).toISOString() } })
    database([], 1)
    expect(await exportTerms('u1', 'p2')).toMatchObject({ charge: 'trial', cost: 1, left: 0 })
  })

  it('never announces the end of a video that was paid for', async () => {
    trial()
    database([{ charge: 'trial', finished_at: ago(1).toISOString() }, { charge: 'paid', finished_at: ago(900).toISOString() }], 1)
    expect((await exportTerms('u1', 'p1')).trial?.deleteAt).toBeNull()
  })

  it('refuses a free video over its length, and nothing of a plan', async () => {
    database([])
    const paid = await exportTerms('u1', 'p1')
    trial()
    const free = await exportTerms('u1', 'p1')
    expect(() => assertExportLength(paid, 90_000)).not.toThrow()
    expect(() => assertExportLength(free, 60_000)).not.toThrow()
    expect(() => assertExportLength(free, 60_001)).toThrow(new VideoError('trial_length'))
  })
})
