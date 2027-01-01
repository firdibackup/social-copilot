import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiOutputError } from '../ai'
import { writerCompletion } from '../content-ai'
import { RouterApiError } from '../nine-router'
import { transcribe } from './engine/node/transcribe'
import { probe } from './ffmpeg'
import { FINAL_ERRORS } from './options'
import { buildNarrationMessages } from './reel-narration'
import { reelSourceLabel } from './reel-prompt'
import type { ReelHit, TikTok } from './tiktok'
import { pieceStarts, readFilm, readTikTok } from './tiktok-source'

vi.mock('./wikipedia', () => ({ backgroundOn: vi.fn(async (subject: string) => (subject ? { title: 'Kruasan', text: 'Adonan berlapis dari Wina.' } : null)) }))
vi.mock('../content-ai', () => ({ writerCompletion: vi.fn() }))
vi.mock('../boost-visual', () => ({ contactSheet: async () => 'data:image/jpeg;base64,AA' }))
vi.mock('./engine/node/transcribe', () => ({ transcribe: vi.fn() }))
vi.mock('./heavy', () => ({ heavy: (_: AbortSignal, work: () => unknown) => work() }))
vi.mock('./ffmpeg', () => ({ probe: vi.fn(async () => ({ durationMs: 30_000, hasAudio: true })), poster: (_: string, out: string, atMs: number) => writeFile(out, `gambar ${atMs}`), silentCopy: (_: string, out: string, ...rest: unknown[]) => writeFile(out, `potongan ${rest[3]}`) }))

const trend = {
  id: 't', url: 'https://www.tiktok.com/@rina.id/video/7300000000000000001', maker: 'rina.id', caption: 'Cromboloni antre', title: 'Cromboloni lagi ramai', summary: 'Antre panjang.',
  angle: '', category: 'kuliner' as const, likes: 9000, comments: null, thumbUrl: null, postedAt: '2026-12-28T20:00:00Z', seenAt: '2026-12-29T03:00:00Z',
}
const material = 'Pembuat video menunjukkan antrean di depan toko roti. '.repeat(6).trim()
const told = { pillar: 'Di balik dapur', angle: 'Cerita adonan berlapis' }
const other = { key: 'tiktok:9' } as ReelHit
const search = vi.fn(async () => [other, { key: 'tiktok:7300000000000000001' } as ReelHit])
const save = vi.fn(async (_: ReelHit, path: string) => writeFile(path, 'film'))
const read = async (subject = '') => readTikTok({ ...trend, material, subject }, told, { search, save } as TikTok, { dir: await mkdtemp(join(tmpdir(), 'ts-')), signal: new AbortController().signal }, 'id')
const check = () => readFilm(trend, { search, save } as TikTok, new AbortController().signal)
const answer = (value: unknown) => vi.mocked(writerCompletion).mockResolvedValueOnce(JSON.stringify(value))
beforeEach(() => {
  vi.clearAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(transcribe).mockResolvedValue({ language: 'id', words: [{ text: 'antre' }, { text: 'sekali' }] } as Awaited<ReturnType<typeof transcribe>>)
})

describe('a TikTok film as the material of a reel', () => {
  it('becomes a story with the maker on screen, the background of its subject and the brand\'s pillar in the prompt', async () => {
    const { story } = await read('kruasan')
    expect(story).toMatchObject({ source: 'TikTok', article: material, date: '29 Desember 2026' })
    expect(reelSourceLabel(story, 'id')).toContain('@rina.id (TikTok)')
    const prompt = JSON.stringify(buildNarrationMessages(story, 'id', 'ringkas'))
    expect(prompt).toContain('LATAR (Kruasan)')
    expect(prompt).toContain('Di balik dapur')
    expect((await read()).story.tiktok).toEqual({ maker: 'rina.id', ...told })
  })

  it('offers pieces of its own film first, without fetching it again', async () => {
    const { tiktok } = await read()
    const hits = await tiktok.search('roti', 0)
    expect(hits.map(({ key }) => key)).toEqual([...[0, 1, 2, 3].map((no) => `tiktok:7300000000000000001:${no}`), 'tiktok:9'])
    const to = join(await mkdtemp(join(tmpdir(), 'ts-')), 'b.mp4')
    await tiktok.save(hits[1], to)
    expect([await readFile(to, 'utf8'), save.mock.calls.length]).toEqual(['potongan 7000', 1])
    expect([tiktok.cover?.(hits[1])?.toString(), tiktok.cover?.(other)]).toEqual(['gambar 11400', null])
    expect([pieceStarts(8000), pieceStarts(20_000), pieceStarts(79_000)]).toEqual([[0], [0, 11_000], [0, 10_000, 20_000, 30_000, 40_000, 50_000, 60_000, 70_000]])
  })

  it('stops handing out its own film after four pieces, never the films of others', async () => {
    vi.mocked(probe).mockResolvedValueOnce({ durationMs: 60_000, hasAudio: true } as Awaited<ReturnType<typeof probe>>)
    const { tiktok } = await read()
    const to = join(await mkdtemp(join(tmpdir(), 'ts-')), 'b.mp4')
    const hits = await tiktok.search('roti', 0)
    for (const hit of [...hits.slice(0, 4), hits[0]]) await tiktok.save(hit, to)
    await expect(tiktok.save(hits[4], to)).rejects.toThrow('sudah cukup')
    await tiktok.save(other, to)
  })

  it('can be tried again when TikTok does not hand it out, and is never read a second time', async () => {
    save.mockRejectedValueOnce(new Error('403'))
    await expect(read()).rejects.toMatchObject({ code: 'tiktok_unreadable' })
    expect(FINAL_ERRORS).not.toContain('tiktok_unreadable')
    await read()
    expect(writerCompletion).not.toHaveBeenCalled()
  })
})

describe('what a film gives a reel to tell', () => {
  it('comes from the caption, what is said and the pictures', async () => {
    answer({ layak: true, bahan: material, cari: 'kruasan' })
    expect(await check()).toEqual({ material, subject: 'kruasan' })
    expect(JSON.stringify(vi.mocked(writerCompletion).mock.calls[0][0])).toContain('antre sekali')
  })

  it.each([['says too little', { layak: true, bahan: 'pendek' }], ['is not fit for it', { layak: false, bahan: material }]])('is nothing when the film %s', async (_, value) => {
    answer(value)
    expect(await check()).toBeNull()
  })

  it('is an error, not a verdict, when the film or the AI could not be had', async () => {
    save.mockRejectedValueOnce(new Error('403'))
    await expect(check()).rejects.toThrow('403')
    vi.mocked(writerCompletion).mockRejectedValueOnce(new RouterApiError('busy', 503))
    await expect(check()).rejects.toMatchObject({ status: 503 })
    vi.mocked(writerCompletion).mockResolvedValueOnce('Maaf, saya tidak bisa.')
    await expect(check()).rejects.toBeInstanceOf(AiOutputError)
  })
})
