import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoostStory } from '../boost-script'
import { writerCompletion } from '../content-ai'
import type { JobContext } from './job-runner'
import { searchMedia } from './media-search'
import type { MediaHit, ReelScene } from './options'
import { generateImage } from '../nine-router'
import { findReelVisuals } from './reel-visuals'

const thumb = vi.hoisted(() => ({ bytes: Buffer.alloc(0) }))
vi.mock('../ai', async (original) => ({ ...await original<typeof import('../ai')>(), runLogged: (_user: string, _task: string, _input: unknown, ask: () => unknown) => ask() }))
vi.mock('../app-settings', () => ({ writerModel: () => 'uji' }))
vi.mock('../content-ai', () => ({ writerCompletion: vi.fn() }))
vi.mock('../nine-router', () => ({ generateImage: vi.fn(async () => thumb.bytes.toString('base64')) }))
vi.mock('../boost-visual', async (original) => ({ ...await original<typeof import('../boost-visual')>(), downloadThumb: async () => thumb.bytes, contactSheet: async () => 'data:,' }))
vi.mock('./engine/server', () => ({ focusPoint: async () => ({ x: 0.5, y: 0.5 }) }))
vi.mock('./media', () => ({ createVideoAsset: async () => {} }))
vi.mock('./prepare', () => ({ prepareFile: async () => ({ kind: 'image', duration_ms: 0 }) }))
vi.mock('./media-search', () => ({ searchMedia: vi.fn() }))
vi.mock('./fetch-hit', () => ({
  hitCredit: (hit: MediaHit) => `Foto: ${hit.title} / CC0`,
  fetchHit: async (_hit: unknown, dir: string, _signal: unknown, id: string) => { await writeFile(join(dir, id), thumb.bytes); return join(dir, id) },
}))

const story: BoostStory = { title: 'Judul', summary: 'Ringkas', url: 'https://berita.test/x', source: 'Berita Uji', date: '26 Desember 2026', article: '' }
const scene = (query: string): ReelScene => ({ id: query, voice: `Kalimat ${query}`, say: '', onScreen: `Fakta ${query}`, queries: [query], scene: '', picture: 'commons_foto', motion: 'zoomIn', transition: 'fade' })
/** What the reel shows, by picture title: "kartu" for words over a blurred picture. */
async function shown(count: number, adegan: unknown[], sensitive: boolean, spanMs = 4000) {
  vi.mocked(writerCompletion).mockResolvedValue(JSON.stringify({ gambar: [], adegan }))
  const context = { scope: { userId: 'u', accountId: 'a' }, job: { project_id: 'p' }, dir: await mkdtemp(join(tmpdir(), 'reel-')), signal: new AbortController().signal, check: async () => {} } as unknown as JobContext
  const scenes = Array.from({ length: count }, (_, index) => scene(`g${index + 1}`))
  return (await findReelVisuals(context, story, { scenes, sensitive }, scenes.map(() => spanMs), null, () => {}))
    .map(({ card, shots }) => (card ? 'kartu' : shots.map((shot) => shot.credit.replace(/^.*Foto: | \/ CC0$/g, '')).join('+')))
}

beforeEach(async () => {
  thumb.bytes = await sharp({ create: { width: 90, height: 160, channels: 3, background: '#888' } }).jpeg().toBuffer()
  // One picture per keyword, numbered as the scenes are.
  vi.mocked(searchMedia).mockImplementation(async (query, kind) => (kind === 'image'
    ? [{ key: query, provider: 'commons', kind: 'image', title: query, thumbUrl: 'https://x.test/t', pageUrl: 'https://x.test/p', license: 'CC0' } as unknown as MediaHit] : []))
})
const one = (no: number) => ({ benda: [], gambar: [{ no, cocok: 9 }] })
const empty = { benda: [], gambar: [] }

describe('findReelVisuals', () => {
  it('shows both things a sentence names, and never one of them alone', async () => {
    const both = { benda: ['Android', 'iOS'], gambar: [{ no: 2, cocok: 9, benda: ['Android'] }, { no: 4, cocok: 8, benda: ['iOS'] }] }
    expect(await shown(4, [one(1), both, one(3), empty], false)).toEqual(['g1', 'g2+g4', 'g3', 'g1'])
    const half = { ...both, gambar: [both.gambar[0]] }
    expect((await shown(3, [one(1), half, one(3)], false))[1]).toBe('Ilustrasi AI')
  })

  it('gives a sad story at most three cards, never side by side, and else a picture of the same story', async () => {
    const result = await shown(8, [one(1), empty, empty, empty, empty, empty, one(7), one(8)], true)
    expect(result).toEqual(['g1', 'kartu', 'g1', 'kartu', 'g7', 'kartu', 'g7', 'g8'])
  })

  it('stops instead of making a reel of cards when the story has too few pictures', async () => {
    await expect(shown(6, Array.from({ length: 6 }, () => empty), true)).rejects.toMatchObject({ code: 'no_pictures' })
    // An ordinary story has drawings to turn to; each is tried twice, and after two scenes the channels count as down.
    vi.mocked(generateImage).mockClear().mockRejectedValue(new Error('tidak ada saluran'))
    await expect(shown(4, Array.from({ length: 4 }, () => empty), false)).rejects.toMatchObject({ code: 'no_pictures' })
    expect(generateImage).toHaveBeenCalledTimes(4)
    vi.mocked(generateImage).mockImplementation(async () => thumb.bytes.toString('base64'))
    expect(await shown(4, Array.from({ length: 4 }, () => empty), false)).toEqual(Array(4).fill('Ilustrasi AI'))
  })

  it('allows an ordinary story two cards that are not side by side', async () => {
    vi.mocked(generateImage).mockRejectedValue(new Error('tidak ada saluran'))
    expect(await shown(6, [one(1), empty, one(3), one(4), empty, one(6)], false)).toEqual(['g1', 'kartu', 'g3', 'g4', 'kartu', 'g6'])
    await expect(shown(6, [one(1), empty, empty, one(4), one(5), one(6)], false)).rejects.toMatchObject({ code: 'no_pictures' })
    await expect(shown(7, [one(1), empty, one(3), empty, one(5), empty, one(7)], false)).rejects.toMatchObject({ code: 'no_pictures' })
    vi.mocked(generateImage).mockImplementation(async () => thumb.bytes.toString('base64'))
  })

  it('asks a failed drawing once more, and then looks for a free picture before giving up', async () => {
    vi.mocked(generateImage).mockClear().mockRejectedValueOnce(new Error('sibuk'))
    expect(await shown(3, [one(1), empty, one(3)], false)).toEqual(['g1', 'Ilustrasi AI', 'g3'])
    expect(generateImage).toHaveBeenCalledTimes(2)

    vi.mocked(generateImage).mockRejectedValue(new Error('tidak ada saluran'))
    vi.mocked(searchMedia).mockImplementation(async (query, kind) => (kind === 'image' ? [1, 2].map((no) => (
      { key: `${query}-${no}`, provider: 'commons', kind: 'image', title: `${query}-${no}`, thumbUrl: 'https://x.test/t', pageUrl: 'https://x.test/p', license: 'CC0' } as unknown as MediaHit)) : []))
    const context = { scope: { userId: 'u', accountId: 'a' }, job: { project_id: 'p' }, dir: await mkdtemp(join(tmpdir(), 'reel-')), signal: new AbortController().signal, check: async () => {} } as unknown as JobContext
    const scenes = [scene('g1'), { ...scene('g2'), picture: 'gambar_ai' as const }, scene('g3')]
    // The scene to be drawn was never searched, so its pictures are only on the second sheet.
    vi.mocked(writerCompletion).mockResolvedValueOnce(JSON.stringify({ gambar: [], adegan: [one(1), empty, one(2)] }))
      .mockResolvedValueOnce(JSON.stringify({ gambar: [], adegan: [one(2)] }))
    const found = await findReelVisuals(context, story, { scenes, sensitive: false }, [4000, 4000, 4000], null, () => {})
    expect(found.map(({ card, shots }) => [card, shots[0].credit])).toEqual([[false, 'Foto: g1-1 / CC0'], [false, 'Foto: g2-2 / CC0'], [false, 'Foto: g3-1 / CC0']])
    vi.mocked(generateImage).mockImplementation(async () => thumb.bytes.toString('base64'))
  })

  it('says on every found picture of a sad story that it is not a photo of the event', async () => {
    const context = { scope: { userId: 'u', accountId: 'a' }, job: { project_id: 'p' }, dir: await mkdtemp(join(tmpdir(), 'reel-')), signal: new AbortController().signal, check: async () => {} } as unknown as JobContext
    vi.mocked(writerCompletion).mockResolvedValue(JSON.stringify({ gambar: [], adegan: [one(1)] }))
    const [first] = await findReelVisuals(context, story, { scenes: [scene('g1')], sensitive: true }, [4000], null, () => {})
    expect(first.shots[0].credit).toBe('Ilustrasi, bukan foto kejadian. Foto: g1 / CC0')
    const [director] = vi.mocked(writerCompletion).mock.lastCall![0]
    expect(director.content).toContain('BERITA INI TENTANG KEJADIAN NYATA')
  })
})
