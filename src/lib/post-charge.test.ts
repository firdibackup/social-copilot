import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PICTURE_REFUSED } from './image-options'
import { chargePostAgain, returnPostCharge } from './post-charge'
import { reopenAsScript, slideWords } from './post-to-script'

type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}
let trialLeft = 1

/** Just enough of the query builder: eq filters, then a read, an update or a delete of the rows that match. */
vi.mock('./supabase', () => {
  const query = (table: string) => {
    const filters: [string, unknown][] = []
    let change: Row | 'delete' | null = null
    const run = () => {
      const hits = tables[table].filter((row) => filters.every(([key, value]) => row[key] === value))
      if (change === 'delete') tables[table] = tables[table].filter((row) => !hits.includes(row))
      else if (change) for (const row of hits) Object.assign(row, change)
      return hits
    }
    const api = {
      select: () => api, order: () => api,
      eq: (key: string, value: unknown) => { filters.push([key, value]); return api },
      update: (next: Row) => { change = next; return api },
      delete: () => { change = 'delete'; return api },
      maybeSingle: async () => run()[0] ?? null,
      then: (done: (rows: Row[]) => unknown) => Promise.resolve(run()).then(done),
    }
    return api
  }
  return { db: () => ({ from: query }), unwrap: (value: unknown) => value }
})
vi.mock('./ai', () => {
  class AiLimitError extends Error {}
  class TrialLimitError extends AiLimitError {}
  return { AiLimitError, TrialLimitError, quotaSpentMessage: () => 'habis', trialCredits: async () => trialLeft, remainingCredits: async () => ({ remaining: 0 }) }
})
vi.mock('./billing', () => ({ getCurrentPeriod: async () => null }))
vi.mock('./content-jobs', () => ({
  getContentJob: async () => tables.content_jobs[0],
  topicOf: async (job: Row) => ({ kind: 'script', idea_id: job.idea_id ?? 'ide-baru', payload: { language: 'id' } }),
}))
vi.mock('./ideas', () => ({
  getIdea: async (_user: string, id: string) => tables.content_ideas.find((idea) => idea.id === id) ?? null,
  saveIdeaScript: async (_user: string, id: string, script: unknown) => { tables.content_ideas.push({ id, script }) },
}))

const DOWN = 'Layanan AI sedang bermasalah. Coba lagi nanti.'
const held = () => tables.credit_reservations[0].status
const slide = (position: number, status = 'failed', error: string | null = DOWN) =>
  ({ id: `s${position}`, post_id: 'p', user_id: 'u', position, status, error, headline: `Judul ${position}\nIsi ${position}` })

beforeEach(() => {
  trialLeft = 1
  tables.post_slides = [slide(0), slide(1)]
  tables.content_jobs = [{ post_id: 'p', user_id: 'u', idea_id: null, kind: 'content', status: 'ready', payload: { charge: 'r' } }]
  tables.credit_reservations = [{ id: 'r', user_id: 'u', status: 'charged', cost: 3, cycle_start: '1970-01-01T00:00:00+00:00' }]
  tables.content_ideas = []
})

describe('the credits of a post whose pictures all failed', () => {
  it('go back once the service made none of them, and are taken once however many slides are retried', async () => {
    await returnPostCharge('u', 'p')
    expect(held()).toBe('released')
    await chargePostAgain('u', 'p')
    expect(held()).toBe('charged')
    // The next slide of the same retry: the post is paid, whatever is left of the quota.
    trialLeft = 0
    await chargePostAgain('u', 'p')
    expect(held()).toBe('charged')
  })

  it.each([
    ['one picture was made', slide(1, 'ready', null)],
    ['one is still on its way', slide(1, 'pending', DOWN)],
    ['the AI turned one down', slide(1, 'failed', PICTURE_REFUSED)],
  ])('stay spent while %s', async (_, other) => {
    tables.post_slides = [slide(0), other]
    await returnPostCharge('u', 'p')
    expect(held()).toBe('charged')
  })

  it('are not taken again without room for them', async () => {
    await returnPostCharge('u', 'p')
    trialLeft = 0
    await expect(chargePostAgain('u', 'p')).rejects.toThrow()
    expect(held()).toBe('released')
  })
})

describe('reopenAsScript', () => {
  it('puts the written slides back at their script and returns the credits', async () => {
    await expect(reopenAsScript('u', 'p')).resolves.toBe('ide-baru')
    expect(held()).toBe('released')
    expect(tables.content_jobs[0]).toMatchObject({ kind: 'script', status: 'ready', idea_id: 'ide-baru' })
    expect(tables.content_ideas[0].script).toMatchObject([{ title: 'Judul 0', body: 'Isi 0' }, { title: 'Judul 1', body: 'Isi 1' }])
    expect(tables.post_slides).toEqual([])
  })

  it('leaves a post with a finished picture alone', async () => {
    tables.post_slides = [slide(0), slide(1, 'ready', null)]
    await expect(reopenAsScript('u', 'p')).resolves.toBeNull()
    expect(tables.content_jobs[0].kind).toBe('content')
  })

  it('reads the words out of both kinds of marked slides', () => {
    expect(slideWords('# Dikirim\n# Kamis\n## Jadwal kirim jam 15.10.\n1. Hari: Kamis')).toMatchObject({ title: 'Dikirim Kamis', body: 'Jadwal kirim jam 15.10.\n1. Hari: Kamis' })
    expect(slideWords('[sistem] {"summary":"x"}\n[judul] Es kopi habis\n[isi] Cek lima tandanya.')).toMatchObject({ title: 'Es kopi habis', body: 'Cek lima tandanya.' })
  })
})
