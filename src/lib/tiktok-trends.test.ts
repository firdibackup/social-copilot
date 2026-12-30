import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseMatches, withTitles } from './tiktok-trend-ai'
import { likesPerHour, postedAt, TIKTOK_TOPICS, topicsOf } from './tiktok-trend-options'
import { collectTikTokTrends, worthJudging, type ReadFilm } from './tiktok-trends'
import { searchTikTok, type TikTokHit } from './video/tiktok'

const { rows, unread } = vi.hoisted(() => ({ rows: [] as { table: string; verb: string; value: unknown }[], unread: [] as Record<string, unknown>[] }))
vi.mock('./nine-router', () => ({ chatCompletion: vi.fn(async () => JSON.stringify({ items: [{ i: 0, keep: true, score: 80, category: 'kuliner', summary: 'Cromboloni ramai.', angle: 'Cerita dapur.', title: 'Cromboloni lagi ramai' }] })) }))
vi.mock('./video/tiktok', () => ({ searchTikTok: vi.fn() }))
vi.mock('./supabase', () => ({
  unwrap: ({ data }: { data: unknown }) => data,
  db: () => ({ from: (table: string) => {
    const chain: Record<string, unknown> = { then: (done: (answer: unknown) => void) => done({ data: verbs[0] === 'insert' ? { id: 'run' } : verbs.includes('is') ? unread : [] }) }
    const verbs: string[] = []
    for (const verb of ['insert', 'upsert', 'update', 'delete', 'select', 'eq', 'in', 'is', 'lt', 'gte', 'order', 'limit', 'single']) {
      chain[verb] = (value: unknown) => { verbs.push(verb); if (['insert', 'upsert', 'update'].includes(verb)) rows.push({ table, verb, value }); return chain }
    }
    return chain
  } }),
}))

const NOW = Date.UTC(2026, 11, 29, 12)
const HOUR = 3_600_000
const idAt = (ms: number) => String((BigInt(Math.floor(ms / 1000)) << BigInt(32)) + BigInt(7))
const hit = (hoursAgo: number, likes: number | null): TikTokHit => {
  const id = idAt(NOW - hoursAgo * HOUR)
  const url = `https://www.tiktok.com/@rina/video/${id}`
  return { key: `tiktok:${id}`, provider: 'tiktok', kind: 'video', title: 'Cromboloni', thumbUrl: 'https://p16.tiktokcdn.com/a', fileUrl: url, pageUrl: url, author: '@rina', license: 'TikTok', width: 0, height: 0, durationMs: 0, likes, comments: null }
}
const film = (id: string, read_tries = 0) => ({ id, video_id: id, maker: 'rina', posted_at: new Date(NOW).toISOString(), read_tries })
const read = vi.fn<ReadFilm>()
beforeEach(() => { read.mockReset(); rows.length = 0; unread.length = 0; vi.mocked(searchTikTok).mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('what counts as viral', () => {
  it('reads the posting time from the id and refuses one that is no date', () => {
    expect(postedAt(idAt(NOW - HOUR), NOW)?.getTime()).toBe(NOW - HOUR)
    expect([postedAt(idAt(NOW + 5 * HOUR), NOW), postedAt('123456789012345', NOW), postedAt('abc', NOW)]).toEqual([null, null, null])
  })

  it('measures likes an hour up to the reading, never by less than an hour', () => {
    const at = (hours: number) => new Date(NOW - hours * HOUR).toISOString()
    expect(likesPerHour({ likes: 5000, postedAt: at(10), seenAt: at(0) })).toBe(500)
    expect(likesPerHour({ likes: 5000, postedAt: at(0.1), seenAt: at(0) })).toBe(5000)
  })

  it('keeps recent films with enough known likes, the fastest first, each once', () => {
    const slow = hit(100, 20_000), fast = hit(5, 9000)
    expect(worthJudging([slow, fast, fast, hit(2, 999), hit(3, null), hit(8 * 24, 900_000)], NOW).map(({ key }) => key)).toEqual([fast.key, slow.key])
  })

  it('comes past every topic before it starts again', () => {
    expect(new Set(Array.from({ length: 3 }, (_, run) => topicsOf(run, 7)).flat()).size).toBe(TIKTOK_TOPICS.length)
  })
})

describe('the answers of the AI', () => {
  it('turns down a film kept without a title', () => {
    const row = { keep: true, score: 80, category: 'umkm', summary: 'a', angle: 'b' }
    expect(withTitles(JSON.stringify({ items: [{ i: 0, title: 'Judul', ...row }, { i: 1, ...row }] }), 2).map(({ index, keep }) => [index, keep])).toEqual([[0, true], [1, false]])
  })

  it('gives every topic one match, none for a pillar that does not exist or a topic left out', () => {
    const answer = JSON.stringify({ items: [{ i: 0, pilar: 2, angle: 'Versi kita' }, { i: 1, pilar: 9, angle: 'x' }] })
    expect(parseMatches(answer, 3, [{ id: 'a' }, { id: 'b' }])).toEqual([
      { index: 0, pillarId: 'b', angle: 'Versi kita' }, { index: 1, pillarId: null, angle: '' }, { index: 2, pillarId: null, angle: '' },
    ])
  })
})

describe('one collection', () => {
  it('stops at the first refusal and still keeps what it has', async () => {
    vi.mocked(searchTikTok).mockResolvedValueOnce({ refused: false, hits: [hit(5, 9000)] }).mockResolvedValueOnce({ refused: true, hits: [] })
    expect(await collectTikTokTrends(read, new AbortController().signal, NOW)).toBe(0)
    expect(searchTikTok).toHaveBeenCalledTimes(2)
    expect(rows.find(({ verb }) => verb === 'upsert')?.value).toMatchObject([{ maker: 'rina', title: 'Cromboloni lagi ramai', likes: 9000, kept: true }])
    expect(rows.at(-1)?.value).toMatchObject({ added: 0, error: 'ditolak TikTok' })
    expect(read).not.toHaveBeenCalled()
  })

  it('offers only films with something to tell, and gives up on one that can not be read the third time', async () => {
    vi.mocked(searchTikTok).mockResolvedValue({ refused: false, hits: [] })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    unread.push(film('berisi'), film('lagu'), film('gagal'), film('gagal-terus', 2))
    const found = { material: 'Isinya.', subject: 'Roti' }
    read.mockResolvedValueOnce(found).mockResolvedValueOnce(null).mockRejectedValue(new Error('HTTP 502'))
    expect(await collectTikTokTrends(read, new AbortController().signal, NOW)).toBe(1)
    expect(rows.filter(({ table, verb }) => table === 'tiktok_trends' && verb === 'update').map(({ value }) => value)).toEqual([found, { kept: false }, { read_tries: 1 }, { kept: false }])
    expect(rows.at(-1)?.value).toMatchObject({ added: 1, error: 'Error: HTTP 502' })
  })

  it('stops after three films in a row that can not be read: then it is not the films', async () => {
    vi.mocked(searchTikTok).mockResolvedValue({ refused: false, hits: [] })
    unread.push(...['a', 'b', 'c', 'd', 'e'].map((id) => film(id)))
    read.mockRejectedValue(new Error('HTTP 502'))
    await collectTikTokTrends(read, new AbortController().signal, NOW)
    expect(read).toHaveBeenCalledTimes(3)
  })
})
