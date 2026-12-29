import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoostStory } from '../boost-script'
import { writerCompletion } from '../content-ai'
import type { JobContext } from './job-runner'
import { searchMedia, SearchBusy } from './media-search'
import type { MediaHit, ReelScene } from './options'
import { generateImage, imageChannelsOpenIn } from '../nine-router'
import { hasQr } from './qr'
import { buildReelDoc, type SceneVisuals } from './reel-doc'
import { isTwin } from './picture-twin'
import { silentCopy } from './ffmpeg'
import { createVideoAsset } from './media'
import { VideoError } from './error'
import type { ReelHit, TikTok } from './tiktok'
import { crowdedCards, findReelVisuals, tolerable, type NewsPhoto, type Revise } from './reel-visuals'

const thumb = vi.hoisted(() => ({ bytes: Buffer.alloc(0) }))
vi.mock('../ai', async (original) => ({ ...await original<typeof import('../ai')>(), runLogged: (_user: string, _task: string, _input: unknown, ask: () => unknown) => ask() }))
vi.mock('../app-settings', () => ({ writerModel: () => 'uji' }))
vi.mock('../content-ai', () => ({ writerCompletion: vi.fn() }))
vi.mock('../nine-router', () => ({
  generateImage: vi.fn(async () => thumb.bytes.toString('base64')),
  imageChannelsOpenIn: vi.fn(async () => 0),
  isRefusedPrompt: (error: Error) => error.message.includes('ditolak'),
}))
// A wait passes at once, on the clock too.
vi.mock('./pause', () => ({ pause: vi.fn(async (ms: number) => { vi.setSystemTime(Date.now() + ms) }) }))
// Every picture here has the same bytes.
vi.mock('./picture-twin', () => ({ lookOf: async (path: string) => path, isTwin: vi.fn(() => false) }))
vi.mock('../boost-visual', async (original) => ({ ...await original<typeof import('../boost-visual')>(), downloadThumb: async () => thumb.bytes, contactSheet: async () => 'data:,' }))
vi.mock('./engine/server', () => ({ focusPoint: async () => ({ x: 0.5, y: 0.5 }), wideFit: async () => ({ fill: true }) }))
vi.mock('./reel-frames', () => ({ reelFrames: async (_doc: unknown, _files: unknown, moments: number[]) => moments.map(() => thumb.bytes) }))
vi.mock('./qr', () => ({ hasQr: vi.fn(async () => false) }))
vi.mock('./media', () => ({ createVideoAsset: vi.fn(async () => {}) }))
vi.mock('./prepare', () => ({ prepareFile: async (_user: string, _id: string, _source: string, _dir: string, { wanted }: { wanted: string }) => ({ kind: wanted, duration_ms: wanted === 'video' ? 20_000 : 0 }) }))
vi.mock('./ffmpeg', () => ({
  silentCopy: vi.fn(async (_source: string, out: string) => { await writeFile(out, 'film') }),
  probe: async () => ({ kind: 'video', durationMs: 20_000 }),
  poster: async (_video: string, out: string) => { await writeFile(out, thumb.bytes) },
}))
vi.mock('./media-search', async () => {
  const { VideoError } = await import('./error')
  return { searchMedia: vi.fn(), SearchBusy: class extends VideoError { constructor(readonly waitMs = 0) { super('source_failed') } } }
})
vi.mock('./fetch-hit', () => ({
  hitCredit: (hit: MediaHit) => `Foto: ${hit.title} / CC0`,
  fetchHit: async (_hit: unknown, dir: string, _signal: unknown, id: string) => { await writeFile(join(dir, id), thumb.bytes); return join(dir, id) },
}))

const story: BoostStory = { title: 'Judul', summary: 'Ringkas', url: 'https://berita.test/x', source: 'Berita Uji', date: '26 Desember 2026', article: '' }
const scene = (query: string, more: Partial<ReelScene> = {}): ReelScene => ({ id: query, voice: `Kalimat ${query}`, say: '', onScreen: `Fakta ${query}`, queries: [query], scene: '', picture: 'commons_foto', motion: 'zoomIn', transition: 'fade', ...more })
const SUBJECTS = ['teapot', 'suitcase', 'bed', 'lantern', 'bicycle', 'kettle', 'umbrella', 'basket', 'drum']
type Rows = (round: number) => unknown[]
const row = (no: number, more = {}) => ({ no, isi: `gambar ${no}`, cocok: 9, sama: [], cacat: '', terlarang: '', ...more })
interface Told { product?: string; crime?: boolean; mayDraw?: boolean; gambar?: unknown[]; photo?: Buffer; photos?: NewsPhoto[]; steps?: string[]; revise?: Revise; tiktok?: TikTok; topics?: string; clean?: string; review?: Rows; plan?: (wanted: number[], round: number) => unknown[]; more?: Record<number, Partial<ReelScene>> }
const draws = (wanted: number[], round = 0) => wanted.map((no) => ({ no, subject: SUBJECTS[(no - 1 + round * 4) % 9], kind: SUBJECTS[(no - 1 + round * 4) % 9], distance: 'close', angle: 'top', picture: 'On a table.' }))
/** Answers as the model does: which pictures fit, what to draw, and how the finished frames look: fine, unless `review` says otherwise. */
function answers(picks: () => string, { review = () => [], plan = draws, topics = '{"adegan":[]}', clean = 'semua' }: Pick<Told, 'review' | 'plan' | 'topics' | 'clean'> = {}) {
  let plans = 0
  let reviews = 0
  vi.mocked(writerCompletion).mockImplementation(async ([system, user]) => {
    const asked = Array.isArray(user.content) ? user.content.map((part) => ('text' in part ? part.text : '')).join() : String(user.content)
    if (String(system.content).startsWith('Kamu penata ilustrasi')) {
      const wanted = [...asked.match(/Buat gambar untuk adegan (.*)\./)![1].matchAll(/\d+/g)].map(Number)
      return JSON.stringify({ adegan: plan(wanted, plans++) })
    }
    if (String(system.content).startsWith('Kamu pencari klip')) return topics
    if (String(system.content).startsWith('Kamu penyaring klip')) return clean
    if (!String(system.content).startsWith('Kamu pemeriksa terakhir')) return picks()
    const said = review(reviews++) as { no: number }[]
    return JSON.stringify({ gambar: Array.from({ length: Number(asked.match(/Terlampir (\d+) bingkai/)![1]) }, (_, at) => said.find(({ no }) => no === at + 1) ?? row(at + 1)) })
  })
}
const job = async () => ({ scope: { userId: 'u', accountId: 'a' }, job: { project_id: 'p' }, dir: await mkdtemp(join(tmpdir(), 'reel-')), signal: new AbortController().signal, check: async () => {} }) as unknown as JobContext
const assemble = (scenes: readonly ReelScene[], spanMs: number) => (visuals: SceneVisuals[]) => buildReelDoc(
  scenes.map((line, index) => ({ scene: line, voice: { assetId: 'suara', durationMs: spanMs - 250, words: [] }, visuals: visuals[index] })),
  { voiceName: 'ardi', ratePct: 0, calm: false, source: '', look: { colors: [], locale: 'id' } })
/** What the reel shows, by picture title: "kartu" for a designed card. */
async function shown(count: number, adegan: unknown[], sensitive: boolean, spanMs = 4000, told: Told = {}) {
  answers(() => JSON.stringify({ gambar: told.gambar ?? [], adegan }), told)
  const scenes = Array.from({ length: count }, (_, index) => scene(`g${index + 1}`, told.more?.[index]))
  return (await findReelVisuals(await job(), story, { scenes, sensitive, crime: told.crime ?? false, mayDraw: told.mayDraw ?? !sensitive, product: told.product }, scenes.map(() => spanMs), told.photo ? [{ bytes: told.photo, label: 'Foto: Berita Uji', pageUrl: story.url, main: true, caption: '' }] : told.photos ?? [], assemble(scenes, spanMs), (_done, step) => { told.steps?.push(step) }, 'id', told.revise, told.tiktok))
    .map(({ card, shots }) => (card ? 'kartu' : shots.map((shot) => shot.credit.replace(/^.*Foto: | \/ CC0$/g, '')).join('+')))
}
/** Grain all over: neither flat nor dark, as a real picture. */
const grain = (low: number, high: number, width = 90, height = 160) => sharp(Buffer.from(Array.from({ length: width * height * 3 }, (_, at) => (Math.floor(at / 3) % 7 > 3 ? low : high))), { raw: { width, height, channels: 3 } }).png().toBuffer()

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  thumb.bytes = await grain(60, 220)
  vi.mocked(imageChannelsOpenIn).mockReset().mockResolvedValue(0)
  vi.mocked(isTwin).mockReset().mockReturnValue(false)
  vi.mocked(generateImage).mockReset().mockImplementation(async () => thumb.bytes.toString('base64'))
  // One picture per keyword, numbered as the scenes are.
  vi.mocked(searchMedia).mockImplementation(async (query, kind) => (kind === 'image'
    ? [{ key: query, provider: 'commons', kind: 'image', title: query, thumbUrl: 'https://x.test/t', pageUrl: 'https://x.test/p', license: 'CC0' } as unknown as MediaHit] : []))
})
const one = (no: number) => ({ benda: [], gambar: [{ no, cocok: 9 }] })
const empty = { benda: [], gambar: [] }

const AI = 'Ilustrasi AI'

describe('findReelVisuals', () => {
  it('shows both things a sentence names, and never one of them alone', async () => {
    const both = { benda: ['Android', 'iOS'], gambar: [{ no: 2, cocok: 9, benda: ['Android'] }, { no: 4, cocok: 8, benda: ['iOS'] }] }
    expect(await shown(4, [one(1), both, one(3), empty], false)).toEqual(['g1', 'g2+g4', 'g3', AI])
    const half = { ...both, gambar: [both.gambar[0]] }
    expect((await shown(3, [one(1), half, one(3)], false))[1]).toBe(AI)
    // Two places are no rivals: the station's own photo beats a drawing of neither.
    const near = { benda: ['Malioboro', 'Stasiun Tugu'], tempat: 'Stasiun Tugu', gambar: [{ no: 2, cocok: 9, benda: ['Stasiun Tugu'] }] }
    expect((await shown(3, [one(1), near, one(3)], false))[1]).toBe('g2')
  })

  it('shows no picture in two scenes, save the photo of a sad story, once more and not right away', async () => {
    const same = Array.from({ length: 5 }, () => one(1))
    expect(await shown(5, same, false, 4000, { photo: thumb.bytes })).toEqual(['Berita Uji', AI, AI, AI, AI])
    expect(await shown(5, [one(1), empty, one(1), one(3), one(1)], true, 4000, { photo: thumb.bytes })).toEqual(['Berita Uji', 'kartu', 'Berita Uji', 'g2', 'kartu'])
  })

  it('puts no photo of strangers under the name and age of a victim', async () => {
    const victim = { 1: { voice: 'Korbannya Budi, 56 tahun, warga Mayangan.' } }
    expect(await shown(4, [one(1), one(2), one(3), one(4)], true, 4000, { more: victim })).toEqual(['g1', 'kartu', 'g3', 'g4'])
    expect(await shown(4, [one(1), one(2), one(3), one(4)], false, 4000, { more: victim })).toEqual(['g1', 'g2', 'g3', 'g4'])
  })

  it('makes cards of at most half the scenes and never three in a row, else no reel', async () => {
    expect(crowdedCards([true, true, false, false])).toEqual([])
    expect(crowdedCards([true, true, true, false, false, false])).toEqual([1])
    expect(crowdedCards([true, false, true, true, false])).toEqual([0, 2, 3])
    expect(await shown(6, [one(1), empty, empty, one(4), one(5), empty], true)).toEqual(['g1', 'kartu', 'kartu', 'g4', 'g5', 'kartu'])
    await expect(shown(6, [one(1), empty, empty, empty, one(5), one(6)], true)).rejects.toMatchObject({ code: 'no_pictures' })
  })

  it('draws every scene with its own subject and view, knowing what the ones before it show', async () => {
    expect(await shown(4, Array.from({ length: 4 }, () => empty), false)).toEqual(Array(4).fill(AI))
    const prompts = vi.mocked(generateImage).mock.calls.map(([{ prompt }]) => prompt)
    expect(prompts).toHaveLength(4)
    expect(new Set(prompts.map((prompt) => prompt.split('\n')[2])).size).toBe(4)
    expect(prompts[2]).toContain('teapot; suitcase')
  })

  it('keeps a card for numbers that changed and for the script\'s other wish, and draws when there is no room', async () => {
    const card = { picture: 'kartu_teks' as const }
    const more = { 1: { ...card, voice: 'Harganya naik dari 23.000 rupiah jadi 26.000 rupiah.' }, 3: card, 4: card }
    expect(await shown(6, [one(1), one(2), one(3), empty, empty, empty], false, 4000, { more })).toEqual(['g1', 'kartu', 'g6', 'kartu', AI, AI])
  })

  it('shows a named product only as itself: no drawing and no similar one', async () => {
    const more = { 1: { product: 'Le City' }, 2: { product: 'Amazona' } }
    const similar = { benda: [], gambar: [{ no: 3, cocok: 8, umum: true }] }
    expect(await shown(4, [one(1), one(2), similar, one(4)], false, 4000, { more })).toEqual(['g1', 'g2', 'kartu', 'g4'])
  })

  it('shows a story about one product only by the news photo, a photo of exactly it, or cards', async () => {
    // Scene 2 names nothing, scene 3 wanted a drawing: neither gets another motorbike or a drawn one.
    const more = { 0: { queries: ['Honda CT125 merah'] }, 1: { queries: ['Honda CT110'] }, 2: { picture: 'gambar_ai' as const }, 3: { queries: ['Honda CT125 biru'] } }
    const all = Array.from({ length: 4 }, () => ({ benda: [], gambar: Array.from({ length: 8 }, (_, at) => ({ no: at + 1, cocok: 9 })) }))
    const result = await shown(4, all, false, 4000, { more, product: 'Honda CT125' })
    expect(new Set(result)).toEqual(new Set(['Honda CT125', 'Honda CT125 merah', 'Honda CT125 biru', 'kartu']))
    expect(generateImage).not.toHaveBeenCalled()
  })

  it('brings the news photos of a story about one product back rather than cancel the reel', async () => {
    const photos = ['Depan', 'Samping'].map((label, index): NewsPhoto => ({ bytes: thumb.bytes, label, pageUrl: 'https://berita.test/x', main: !index, caption: '' }))
    const told = { product: 'Huawei MatePad Air Z' }
    const all = [one(1), empty, empty, empty, empty, empty, empty]
    const result = await shown(7, all, false, 4000, { ...told, photos })
    for (const label of ['Depan', 'Samping']) {
      const at = result.flatMap((title, scene) => (title === label ? [scene] : []))
      expect(at).toHaveLength(2)
      expect(at[1] - at[0]).toBeGreaterThan(1)
    }
    expect(result.filter((title) => title === 'kartu')).toHaveLength(3)
    // A refused one stays out, and one photo alone can't carry seven scenes.
    await expect(shown(7, all, false, 4000, { ...told, photos, gambar: [{ no: 2, tolak: true }] })).rejects.toMatchObject({ code: 'no_pictures' })
    // Unless its caption says that somebody holds exactly this product.
    const held = photos.with(1, { ...photos[1], caption: 'Edy menggenggam Huawei MatePad Air Z' })
    expect((await shown(7, all, false, 4000, { ...told, photos: held, gambar: [{ no: 2, tolak: true }] })).filter((title) => title === 'Samping')).toHaveLength(2)
    expect(generateImage).not.toHaveBeenCalled()
  })

  it('turns down a picture that contradicts its sentence, before and after it is in the reel', async () => {
    const modern = { benda: [], gambar: [{ no: 2, cocok: 9, lawan: 'mesin modern' }] }
    expect(await shown(3, [one(1), modern, one(3)], false)).toEqual(['g1', AI, 'g3'])
    const review = (round: number) => (round ? [] : [row(2, { lawan: 'mesin modern' })])
    expect(await shown(3, [one(1), one(2), one(3)], false, 4000, { review })).toEqual(['g1', AI, 'g3'])
  })

  it('opens and closes with the brightest picture that fits, never with a dark one', async () => {
    const dim = await grain(40, 110)
    const light = thumb.bytes
    let served = 0
    // g1, the first one fetched, is dim; the drawing for it has to be bright.
    const bytes = vi.spyOn(thumb, 'bytes', 'get').mockImplementation(() => (served++ === 0 ? dim : light))
    const all = await shown(3, [{ benda: [], gambar: [{ no: 1, cocok: 9 }, { no: 2, cocok: 8 }] }, empty, one(3)], false)
    bytes.mockRestore()
    expect(all[0]).toBe('g2')
    expect(all).not.toContain('g1')
  })

  it('hides a title that tells nothing, but not one with a number, a name or the opening one', async () => {
    const context = await job()
    const scenes = [scene('g1', { onScreen: 'Pagi di jalan' }), scene('g2', { onScreen: 'Motor adventure di jalan' }), scene('g3', { onScreen: 'Naik 3 persen' })]
    answers(() => JSON.stringify({ gambar: [], adegan: [one(1), one(2), one(3)] }), { review: () => [1, 2, 3].map((no) => row(no, { judul_kosong: true })) })
    const found = await findReelVisuals(context, story, { scenes, sensitive: false, crime: false, mayDraw: true }, scenes.map(() => 4000), [], assemble(scenes, 4000), () => {})
    expect(found.map(({ shots }) => shots[0].untitled ?? false)).toEqual([false, true, false])
  })

  it('shows another hospital in a sad story without the title that names the real one', async () => {
    const context = await job()
    const scenes = [scene('g1', { onScreen: 'Kabar duka' }), scene('g2', { onScreen: 'RSUD Cilegon' }), scene('g3', { onScreen: 'Evakuasi' })]
    const hospital = { benda: [], khusus: { jenis: 'tempat', nama: ['RSUD Cilegon'] }, gambar: [{ no: 2, cocok: 7, umum: true }] }
    answers(() => JSON.stringify({ gambar: [], adegan: [one(1), hospital, one(3)] }))
    const found = await findReelVisuals(context, story, { scenes, sensitive: true, crime: false, mayDraw: false }, scenes.map(() => 4000), [], assemble(scenes, 4000), () => {})
    expect(found.map(({ shots }) => shots[0]?.untitled ?? false)).toEqual([false, true, false])
    expect(found[1].shots).toHaveLength(1)
  })

  it('takes the director\'s card, but asks for a picture when the reel is full of cards', async () => {
    const plan = (wanted: number[], round: number) => (round ? draws(wanted) : wanted.map((no) => ({ no, kartu: true })))
    expect(await shown(4, [one(1), empty, one(3), one(4)], false, 4000, { plan })).toEqual(['g1', 'kartu', 'g3', 'g4'])
    const result = await shown(4, [one(1), empty, empty, empty], false, 4000, { plan })
    expect(result.filter((one) => one === 'kartu')).toHaveLength(2)
    expect(result).toContain(AI)
  })

  it('draws an empty, dark or failed picture once more, and then leaves the scene to a card', async () => {
    const flat = (await sharp({ create: { width: 90, height: 160, channels: 3, background: '#ddd' } }).png().toBuffer()).toString('base64')
    vi.mocked(generateImage).mockRejectedValueOnce(new Error('sibuk'))
    expect(await shown(3, [one(1), empty, one(3)], false)).toEqual(['g1', AI, 'g3'])
    expect(generateImage).toHaveBeenCalledTimes(2)
    vi.mocked(generateImage).mockResolvedValue(flat)
    expect(await shown(3, [one(1), empty, one(3)], false)).toEqual(['g1', 'kartu', 'g3'])
    expect(generateImage).toHaveBeenCalledTimes(4)
  })

  it('looks for a free picture for a scene that could not be drawn before the reel gets too many cards', async () => {
    vi.mocked(generateImage).mockRejectedValue(new Error('tidak ada saluran'))
    const context = await job()
    const drawn = { picture: 'gambar_ai' as const }
    const scenes = [scene('g1'), scene('g2', drawn), scene('g3', drawn), scene('g4', drawn)]
    const picks = [[one(1), empty, empty, empty], [one(1), one(2), one(3)]]
    answers(() => JSON.stringify({ gambar: [], adegan: picks.shift() }))
    const found = await findReelVisuals(context, story, { scenes, sensitive: false, crime: false, mayDraw: true }, scenes.map(() => 4000), [], assemble(scenes, 4000), () => {})
    expect(found.map(({ shots }) => shots[0].credit)).toEqual(['g1', 'g2', 'g3', 'g4'].map((title) => `Foto: ${title} / CC0`))
  })

  it('sends the plan of the drawings back until every picture shows another thing', async () => {
    const asked: number[][] = []
    const plan = (wanted: number[], round: number) => {
      asked.push(wanted)
      return wanted.map((no) => ({ no, subject: round || no < 3 ? ['ship at sea', 'white ferry', 'wooden chair', 'life jacket'][round ? no : 0] : 'passenger boat', kind: round ? ['x', 'x', 'chair', 'jacket'][no] : 'ship', picture: 'In the sun.' }))
    }
    expect(await shown(4, [one(1), empty, empty, one(4)], false, 4000, { plan })).toEqual(['g1', AI, AI, 'g4'])
    expect(asked).toEqual([[2, 3], [3]])
  })

  it('replaces what is off its sentence or looks like another, by a drawing that is looked at too', async () => {
    // The bread for a sentence about a latte goes; so does the second ship, not the first.
    const review = (round: number) => (round ? [] : [row(2, { cocok: 4 }), row(4, { sama: [3] })])
    const plan = (wanted: number[], round: number) => draws(wanted, round)
    expect(await shown(5, [one(1), one(2), empty, empty, one(5)], false, 4000, { review, plan })).toEqual(['g1', AI, AI, AI, 'g5'])
    expect(generateImage).toHaveBeenCalledTimes(4)
  })

  it('never keeps a picture that is still wrong after the last look', async () => {
    const wrong = () => [row(2, { cocok: 4 })]
    expect(await shown(4, [one(1), one(2), one(3), one(4)], false, 4000, { review: wrong })).toEqual(['g1', 'kartu', 'g3', 'g4'])
    expect(await shown(3, [one(1), one(2), one(3)], true, 4000, { review: (round) => (round ? [] : wrong()) })).toEqual(['g1', 'kartu', 'g3'])
    // Nor when it can't be replaced.
    vi.mocked(generateImage).mockRejectedValue(new Error('tidak ada saluran'))
    expect(await shown(4, [one(1), one(2), one(3), one(4)], false, 4000, { review: (round) => (round ? [] : [row(2, { cacat: 'layar kosong' })]) })).toEqual(['g1', 'kartu', 'g3', 'g4'])
  })

  it('still looks at the finished frames when searching took all the time, and takes out what is wrong', async () => {
    const start = Date.now()
    let asked = 0
    const review = () => {
      if (!asked++) {
        vi.setSystemTime(start + 11.95 * 60_000)
        throw new Error('sibuk')
      }
      return [row(2, { cocok: 3 })]
    }
    expect(await shown(4, [one(1), one(2), one(3), one(4)], true, 4000, { review })).toEqual(['g1', 'kartu', 'g3', 'g4'])
    expect(asked).toBeGreaterThan(1)
  })

  it('looks for another picture after the last look too when its cards would cancel the reel, and does so only then', async () => {
    const late = (rows: number[]) => (round: number) => (round < 3 ? [row(1 + round, { cocok: 4 })] : round === 3 ? rows.map((no) => row(no, { cocok: 4 })) : [])
    expect(await shown(4, [one(1), one(2), one(3), one(4)], false, 4000, { review: late([2, 3, 4]) })).toEqual([AI, AI, AI, AI])
    expect(await shown(4, [one(1), one(2), one(3), one(4)], false, 4000, { review: late([4]) })).toEqual([AI, AI, AI, 'kartu'])
  })

  it('keeps a picture that passed when a later look marks it a point lower, but not when that look finds a flaw', async () => {
    const later = (more: object): Rows => (round) => (round ? [row(1, more)] : [row(2, { cocok: 3 })])
    expect((await shown(4, [one(1), one(2), one(3), one(4)], false, 4000, { review: later({ cocok: 6 }) }))[0]).toBe('g1')
    expect((await shown(4, [one(1), one(2), one(3), one(4)], false, 4000, { review: later({ cacat: 'ada coretan' }) }))[0]).not.toBe('g1')
  })

  it('makes a card of a drawing nobody could look at', async () => {
    const context = await job()
    const scenes = ['g1', 'g2', 'g3'].map((query) => scene(query))
    answers(() => JSON.stringify({ gambar: [], adegan: [one(1), empty, one(3)] }))
    const answer = vi.mocked(writerCompletion).getMockImplementation()!
    vi.mocked(writerCompletion).mockImplementation(async (messages, ...rest) => {
      if (String(messages[0].content).startsWith('Kamu pemeriksa terakhir')) throw new Error('sibuk')
      return answer(messages, ...rest)
    })
    const found = await findReelVisuals(context, story, { scenes, sensitive: false, crime: false, mayDraw: true }, scenes.map(() => 4000), [], assemble(scenes, 4000), () => {})
    expect(found.map(({ card }) => Boolean(card))).toEqual([false, true, false])
  })

  it('gives a long scene a second picture of its own and drops it when it is off', async () => {
    const two = { benda: [], gambar: [{ no: 2, cocok: 9 }, { no: 4, cocok: 8 }] }
    expect(await shown(4, [one(1), two, one(3), empty], false, 6000)).toEqual(['g1', 'g2+g4', 'g3', AI])
    expect(await shown(4, [one(1), two, one(3), empty], false, 6000, { review: (round) => (round ? [] : [row(3, { cocok: 4 })]) })).toEqual(['g1', 'g2', 'g3', AI])
  })

  it('takes out a drawing with money and a photo that passes for the named product', async () => {
    const review = (terlarang: string, ...scenes: number[]) => () => scenes.map((no) => row(no, { terlarang }))
    // Real money may be in a photo, not in a drawing.
    expect(await shown(3, [one(1), empty, one(3)], false, 4000, { review: review('uang', 1, 2, 3) })).toEqual(['g1', 'kartu', 'g3'])
    expect(await shown(4, [one(1), one(2), one(3), one(4)], false, 4000, { review: review('merek', 3) })).toEqual(['g1', 'g2', 'kartu', 'g4'])
  })

  it('leaves out free pictures too dark to see on a phone, except in a sad story', async () => {
    const light = thumb.bytes
    vi.mocked(generateImage).mockImplementation(async () => light.toString('base64'))
    thumb.bytes = await grain(10, 90)
    expect(await shown(3, [one(1), one(2), one(3)], false)).toEqual([AI, AI, AI])
    expect(await shown(3, [one(1), one(2), one(3)], true)).toEqual(['g1', 'g2', 'g3'])
  })

  it('asks once more when the answer about the pictures cannot be read', async () => {
    vi.mocked(writerCompletion).mockResolvedValueOnce('{"gambar":[{"no":1,"isi":"sebuah "warung""}')
    expect(await shown(4, [one(1), one(2), one(3), one(4)], false)).toEqual(['g1', 'g2', 'g3', 'g4'])
  })

  it('says on every found picture of a sad story that it is not a photo of the event', async () => {
    const scenes = [scene('g1')]
    answers(() => JSON.stringify({ gambar: [], adegan: [one(1)] }))
    const [first] = await findReelVisuals(await job(), story, { scenes, sensitive: true, crime: false, mayDraw: false }, [4000], [], assemble(scenes, 4000), () => {})
    expect(first.shots[0].credit).toBe('Ilustrasi, bukan foto kejadian. Foto: g1 / CC0')
    expect(vi.mocked(writerCompletion).mock.calls.some(([[system]]) => String(system.content).includes('BERITA INI TENTANG KEJADIAN NYATA'))).toBe(true)
    // The last look goes by the same rule as the choosing.
    const looks = vi.mocked(writerCompletion).mock.calls.filter(([[system]]) => String(system.content).startsWith('Kamu pemeriksa terakhir'))
    expect(looks.at(-1)![0][0].content).toContain('Berita ini kejadian sensitif')
  })

  it('takes the photo from the place of the news before one of another place, and never titles that one with the name', async () => {
    const titled = async (titles: string[], gambar: unknown[]) => {
      vi.mocked(searchMedia).mockImplementation(async (query, kind) => (kind === 'image' ? titles.map((title) => ({ key: title, provider: 'commons', kind: 'image', title, thumbUrl: 'https://x.test/t', pageUrl: 'https://x.test/p', license: 'CC0' }) as unknown as MediaHit) : []))
      const scenes = [scene('kebun teh', { onScreen: 'Kebun Teh Kaligua' })]
      let seen: SceneVisuals[] = []
      const made = assemble(scenes, 4000)
      answers(() => JSON.stringify({ gambar: [], adegan: [{ benda: [], gambar }] }))
      const [first] = await findReelVisuals(await job(), { ...story, article: 'Kebakaran melanda pabrik di Kaligua, Brebes.' }, { scenes, sensitive: true, crime: false, mayDraw: false }, [4000], [], (visuals) => { seen = visuals; return made(visuals) }, () => {})
      return [first.shots[0].credit.replace(/^.*Foto: | \/ CC0$/g, ''), made(seen).texts.some(({ text }) => text === 'Kebun Teh Kaligua')]
    }
    // The one from Kaligua comes to the front of the sheet, and wins from one that fits as well.
    expect(await titled(['Teh Ciwidey', 'Teh Malang', 'Kebun Teh Kaligua Brebes'], [{ no: 2, cocok: 8 }, { no: 1, cocok: 8 }])).toEqual(['Kebun Teh Kaligua Brebes', true])
    expect(vi.mocked(searchMedia).mock.calls[0][0]).toBe('kebun teh Kaligua')
    expect(await titled(['Teh Ciwidey'], [{ no: 1, cocok: 8 }])).toEqual(['Teh Ciwidey', false])
  })

  it('never shows a football match for the news of a concert in the same stadium, only for football', async () => {
    const credit = async (article: string) => {
      vi.mocked(searchMedia).mockImplementation(async (query, kind) => (kind === 'image' ? [{ key: 'gbk', provider: 'commons', kind: 'image', title: 'Stadion GBK', about: 'Stadion GBK saat final FIFA ASEAN Cup 2026', thumbUrl: 'https://x.test/t', pageUrl: 'https://x.test/p', license: 'CC0' } as unknown as MediaHit] : []))
      const scenes = [scene('stadion GBK')]
      answers(() => JSON.stringify({ gambar: [], adegan: [{ benda: [], gambar: [{ no: 1, cocok: 9 }], khusus: { jenis: 'tempat', nama: ['GBK'] } }] }))
      const [first] = await findReelVisuals(await job(), { ...story, article }, { scenes, sensitive: false, crime: false, mayDraw: true }, [4000], [], assemble(scenes, 4000), () => {})
      return first.shots[0].credit
    }
    expect(await credit('BTS menggelar konser di Stadion GBK.')).not.toContain('Stadion GBK')
    expect(await credit('Final sepak bola digelar di Stadion GBK.')).toContain('Stadion GBK')
  })

  it('shows no recognisable shop or person with a crime, save in the story\'s own photo, and may draw instead', async () => {
    const gambar = [{ no: 1, dikenali: true }, { no: 2, dikenali: true }, { no: 3, dikenali: false }]
    const adegan = [one(1), one(2), one(3), empty]
    expect(await shown(4, adegan, false, 4000, { gambar })).toEqual(['g1', 'g2', 'g3', AI])
    expect(await shown(4, adegan, false, 4000, { gambar, crime: true })).toEqual(['Ilustrasi AI', 'Ilustrasi AI', 'g3', 'Ilustrasi AI'])
    expect(vi.mocked(writerCompletion).mock.calls.some(([[system]]) => String(system.content).includes('BERITA INI TENTANG PENIPUAN'))).toBe(true)
    expect(await shown(3, [one(1), one(2), one(4)], true, 4000, { gambar, crime: true, mayDraw: true, photo: thumb.bytes })).toEqual(['Berita Uji', 'Ilustrasi AI', 'g3'])
  })

  it('leaves out a picture with a QR code that can be scanned', async () => {
    vi.mocked(hasQr).mockResolvedValueOnce(true)
    expect((await shown(3, [one(1), one(2), one(3)], false)).filter((credit) => credit === 'Ilustrasi AI')).toHaveLength(1)
  })
})

const hitFor = (query: string) => [{ key: query, provider: 'commons', kind: 'image', title: query, thumbUrl: 'https://x.test/t', pageUrl: 'https://x.test/p', license: 'CC0' } as unknown as MediaHit]
const MINUTE = 60_000

describe('findReelVisuals with services that are busy', () => {
  const four = [one(1), one(2), one(3), one(4)]
  const none = [empty, empty, empty, empty]
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('waits as long as a busy source asks and then finds its pictures, saying so meanwhile', async () => {
    let asked = 0
    vi.mocked(searchMedia).mockImplementation(async (query, kind) => {
      if (++asked <= 2) throw new SearchBusy(20_000)
      return kind === 'image' ? hitFor(query) : []
    })
    const steps: string[] = []
    const start = Date.now()
    expect(await shown(4, four, false, 4000, { steps })).toEqual(['g1', 'g2', 'g3', 'g4'])
    expect(Date.now() - start).toBeGreaterThanOrEqual(40_000)
    expect(steps).toContain('visuals_waiting')
    // The same words are never asked twice once they were answered.
    const words = vi.mocked(searchMedia).mock.calls.slice(2).map(([query, kind]) => `${kind} ${query}`)
    expect(new Set(words).size).toBe(words.length)
  })

  it('comes back to a source that was silent for the whole first round', async () => {
    const start = Date.now()
    vi.mocked(searchMedia).mockImplementation(async (query, kind) => {
      if (Date.now() - start < 3 * MINUTE) throw new SearchBusy(0)
      return kind === 'image' ? hitFor(query) : []
    })
    vi.mocked(generateImage).mockRejectedValue(new Error('tidak ada saluran'))
    expect(await shown(4, four, false)).toEqual(['g1', 'g2', 'g3', 'g4'])
  })

  it('asks for every scene\'s photos before any film or third keyword, and keeps what it had when time runs out', async () => {
    const start = Date.now()
    vi.mocked(searchMedia).mockImplementation(async (query, kind) => {
      if (vi.mocked(searchMedia).mock.calls.length > 8 && Date.now() - start < 11 * MINUTE) throw new SearchBusy(0)
      return kind === 'image' ? hitFor(query) : []
    })
    vi.mocked(searchMedia).mockClear()
    const more = Object.fromEntries([1, 2, 3, 4].map((no) => [no - 1, { queries: [`g${no}`, `b${no}`, `c${no}`] }]))
    expect(await shown(4, four, false, 4000, { more })).toEqual(['g1', 'g2', 'g3', 'g4'])
    expect(vi.mocked(searchMedia).mock.calls.slice(0, 9).map(([query, kind]) => `${kind} ${query}`))
      .toEqual([...['g1', 'g2', 'g3', 'g4', 'b1', 'b2', 'b3', 'b4'].map((query) => `image ${query}`), 'video g1'])
  })

  it('goes back to a busy source too when the look at the frames takes the pictures away', async () => {
    const start = Date.now()
    vi.mocked(searchMedia).mockImplementation(async (query, kind) => {
      if (/g[34]/.test(query) && Date.now() - start < 3 * MINUTE) throw new SearchBusy(0)
      return kind === 'image' ? hitFor(query) : []
    })
    const scenes = ['g1', 'g2', 'g3', 'g4'].map((query) => scene(query))
    let looked = 0
    answers(() => JSON.stringify({ gambar: [], adegan: looked++ ? [empty, empty, one(1), one(2)] : [one(1), one(2), empty, empty] }),
      { review: (round) => (round ? [] : [row(1, { cocok: 4 }), row(2, { cocok: 4 })]) })
    const found = await findReelVisuals(await job(), story, { scenes, sensitive: true, crime: false, mayDraw: false }, scenes.map(() => 4000), [], assemble(scenes, 4000), () => {})
    expect(found.map(({ card, shots }) => (card ? 'kartu' : shots[0].credit.replace(/^.*Foto: | \/ CC0$/g, '')))).toEqual(['kartu', 'kartu', 'g3', 'g4'])
  })

  it('doesn\'t wait for keywords of scenes that have their picture', async () => {
    const start = Date.now()
    vi.mocked(searchMedia).mockImplementation(async (query, kind) => {
      if (/^b[12]/.test(query)) throw new SearchBusy(0)
      return kind === 'image' && /^g[12]/.test(query) ? hitFor(query) : []
    })
    const scenes = [1, 2, 3, 4, 5].map((no) => scene(`g${no}`, { queries: [`g${no}`, `b${no}`] }))
    answers(() => JSON.stringify({ gambar: [], adegan: [one(1), one(2), empty, empty, empty] }))
    await expect(findReelVisuals(await job(), story, { scenes, sensitive: true, crime: false, mayDraw: false }, scenes.map(() => 4000), [], assemble(scenes, 4000), () => {}))
      .rejects.toMatchObject({ code: 'no_pictures' })
    expect(Date.now() - start).toBeLessThan(5 * MINUTE)
  })

  it('keeps drawing after two failures', async () => {
    vi.mocked(generateImage).mockRejectedValueOnce(new Error('sibuk')).mockRejectedValueOnce(new Error('sibuk'))
    expect(await shown(4, none, false)).toEqual([AI, AI, AI, AI])
    expect(generateImage).toHaveBeenCalledTimes(6)
  })

  it('waits for the quota of the image channels when that comes back in time', async () => {
    const start = Date.now()
    vi.mocked(imageChannelsOpenIn).mockImplementation(async () => Math.max(0, start + 4 * MINUTE - Date.now()))
    vi.mocked(generateImage).mockImplementation(async () => {
      if (Date.now() - start < 4 * MINUTE) throw new Error('kuota habis')
      return thumb.bytes.toString('base64')
    })
    expect(await shown(4, none, false)).toEqual([AI, AI, AI, AI])
    // Asked once, then left alone until the time it named.
    expect(generateImage).toHaveBeenCalledTimes(5)
  })

  it('does without AI images, and doesn\'t wait, when their quota is spent for days', async () => {
    vi.mocked(imageChannelsOpenIn).mockResolvedValue(48 * 60 * MINUTE)
    vi.mocked(generateImage).mockRejectedValue(new Error('kuota habis'))
    const start = Date.now()
    expect(await shown(4, [one(1), one(2), one(3), empty], false)).toEqual(['g1', 'g2', 'g3', 'kartu'])
    expect(Date.now() - start).toBeLessThan(MINUTE)
  })

  it('blames the services when every one of them is down, within the twelve minutes', async () => {
    vi.mocked(searchMedia).mockImplementation(async () => { throw new SearchBusy(0) })
    vi.mocked(generateImage).mockRejectedValue(new Error('tidak ada saluran'))
    const start = Date.now()
    await expect(shown(4, four, false)).rejects.toMatchObject({ code: 'pictures_busy' })
    expect(Date.now() - start).toBeLessThanOrEqual(12 * MINUTE)
    expect(Date.now() - start).toBeGreaterThan(3 * MINUTE)
  })

  it('blames the services too when nobody could look at the pictures', async () => {
    vi.mocked(writerCompletion).mockReset().mockRejectedValue(new Error('sibuk'))
    const context = await job()
    const scenes = ['g1', 'g2', 'g3', 'g4'].map((query) => scene(query))
    const start = Date.now()
    await expect(findReelVisuals(context, story, { scenes, sensitive: true, crime: false, mayDraw: false }, scenes.map(() => 4000), [], assemble(scenes, 4000), () => {}))
      .rejects.toMatchObject({ code: 'pictures_busy' })
    expect(Date.now() - start).toBeLessThanOrEqual(12 * MINUTE)
  })

  it('blames the services when the sentences nobody searched for were written again', async () => {
    vi.mocked(searchMedia).mockImplementation(async (query) => { if (query.startsWith('g')) throw new SearchBusy(0); return [] })
    const scenes = ['g1', 'g2', 'g3', 'g4'].map((query) => scene(query))
    let current = scenes
    const revise = vi.fn<Revise>(async () => {
      current = ['baru1', 'baru2', 'baru3', 'baru4'].map((query) => scene(query))
      return { scenes: current, spansMs: current.map(() => 4000), from: [null, null, null, null] }
    })
    await expect(findReelVisuals(await job(), story, { scenes, sensitive: true, crime: false, mayDraw: false }, scenes.map(() => 4000), [], (visuals) => assemble(current, 4000)(visuals), () => {}, 'id', revise))
      .rejects.toMatchObject({ code: 'pictures_busy' })
    expect(revise).toHaveBeenCalled()
  })

  it('blames the story only when everybody answered', async () => {
    await expect(shown(4, none, true)).rejects.toMatchObject({ code: 'no_pictures' })
  })
})

describe('findReelVisuals with the pictures there are', () => {
  it('uses the photos in the article too, each in one scene', async () => {
    const photo = (main: boolean, caption: string): NewsPhoto => ({ bytes: thumb.bytes, label: `Foto: ${caption}`, pageUrl: story.url, main, caption })
    vi.mocked(searchMedia).mockResolvedValue([])
    expect(await shown(4, [one(1), one(2), one(3), empty], false, 4000, { photos: [photo(true, 'Utama'), photo(false, 'Dalam satu'), photo(false, 'Dalam dua')] })).toEqual(['Utama', 'Dalam satu', 'Dalam dua', AI].map((name) => (name === AI ? AI : `Foto: ${name}`).replace(/^Foto: /, '')))
  })

  it('never shows the same photo twice, not even from another address', async () => {
    // Picture 4 is the photo of scene 1 once more.
    const ids: string[] = []
    vi.mocked(isTwin).mockImplementation((mine, other) => {
      for (const path of [other, mine] as unknown as string[]) if (!ids.includes(path)) ids.push(path)
      return ids.indexOf(mine as unknown as string) === 3 && ids.indexOf(other as unknown as string) === 0
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await shown(4, [one(1), one(2), one(3), one(4)], false)
    expect(result.filter((one) => one === AI)).toHaveLength(1)
    expect(result.filter((one) => one !== AI)).toHaveLength(3)
  })

  it('writes the empty scenes again once, around what the unused pictures show, and only them', async () => {
    const scenes = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'].map((query) => scene(query))
    let current = scenes
    const gambar = Array.from({ length: 6 }, (_, index) => ({ no: index + 1, isi: `isi ${index + 1}` }))
    const first = JSON.stringify({ gambar, adegan: [one(1), one(2), empty, empty, empty, empty] })
    // Of the four pictures left over the first fits the new scene.
    const after = JSON.stringify({ gambar: [], adegan: [one(1)] })
    let looked = 0
    answers(() => (looked++ ? after : first))
    const revise = vi.fn<Revise>(async () => {
      current = [scenes[0], scenes[1], scene('baru'), scenes[5]]
      return { scenes: current, spansMs: current.map(() => 4000), from: [0, 1, null, 5] }
    })
    const found = await findReelVisuals(await job(), story, { scenes, sensitive: true, crime: false, mayDraw: false }, scenes.map(() => 4000), [], (visuals) => assemble(current, 4000)(visuals), () => {}, 'id', revise)
    expect(found.map(({ card, shots }) => (card ? 'kartu' : shots[0].credit.replace(/^.*Foto: | \/ CC0$/g, '')))).toEqual(['g1', 'g2', 'g3', 'kartu'])
    expect(revise).toHaveBeenCalledTimes(1)
    expect(revise.mock.calls[0]).toEqual([[2, 3, 4, 5], ['isi 3 / g3', 'isi 4 / g4', 'isi 5 / g5', 'isi 6 / g6']])
  })

  it('looks for free pictures with the keywords of a sentence that was written again', async () => {
    const scenes = ['g1', 'g2', 'g3', 'g4'].map((query) => scene(query))
    let current = scenes
    let looked = 0
    // Nothing left over fits the new sentence; the first picture its own keyword brings does.
    answers(() => JSON.stringify({ gambar: [], adegan: vi.mocked(searchMedia).mock.calls.some(([query]) => query === 'baru') ? [empty, one(1)] : looked++ ? [empty, empty, empty] : [one(1), empty, empty, empty] }))
    const revise: Revise = async () => {
      current = [scenes[0], scene('lama'), scene('baru'), scenes[3]]
      return { scenes: current, spansMs: current.map(() => 4000), from: [0, null, null, 3] }
    }
    const found = await findReelVisuals(await job(), story, { scenes, sensitive: true, crime: false, mayDraw: false }, scenes.map(() => 4000), [], (visuals) => assemble(current, 4000)(visuals), () => {}, 'id', revise)
    expect(found.map(({ card, shots }) => (card ? 'kartu' : shots[0].credit.replace(/^.*Foto: | \/ CC0$/g, '')))).toEqual(['g1', 'kartu', 'lama', 'kartu'])
  })

  it('writes a sentence again that no picture suited twice, before the last looks are spent on it', async () => {
    const scenes = ['g1', 'g2', 'g3', 'g4'].map((query) => scene(query))
    let current = scenes
    // Whatever scenes 2 to 4 show misses their sentence, until they are written again.
    answers(() => JSON.stringify({ gambar: [], adegan: [one(1), empty, empty, empty] }), { review: () => (current === scenes ? [2, 3, 4].map((no) => row(no, { cocok: 4 })) : []) })
    let looks = 0
    const revise = vi.fn<Revise>(async () => {
      looks = vi.mocked(writerCompletion).mock.calls.filter(([[system]]) => String(system.content).startsWith('Kamu pemeriksa terakhir')).length
      current = [scenes[0], scene('baru dua'), scene('baru tiga'), scene('baru empat')]
      return { scenes: current, spansMs: current.map(() => 4000), from: [0, null, null, null] }
    })
    vi.mocked(writerCompletion).mockClear()
    const found = await findReelVisuals(await job(), story, { scenes, sensitive: false, crime: false, mayDraw: true }, scenes.map(() => 4000), [], (visuals) => assemble(current, 4000)(visuals), () => {}, 'id', revise)
    expect(revise).toHaveBeenCalledTimes(1)
    expect(looks).toBe(2)
    expect(found.filter(({ card }) => card)).toHaveLength(0)
  })

  it('leaves out one middle scene without a picture rather than cancel the reel, one with a number last', async () => {
    const scenes = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7'].map((query, index) => scene(query, { voice: index === 5 ? 'Api padam pukul 20.42.' : 'Pabriknya terbakar.' }))
    let current = scenes
    answers(() => JSON.stringify({ gambar: [], adegan: [empty, one(2), one(3), empty, one(5), empty, empty] }))
    const revise = vi.fn<Revise>(async (bare, pictures) => {
      if (pictures) return null
      const from = scenes.flatMap((_, index) => (bare.includes(index) ? [] : [index]))
      current = from.map((index) => scenes[index])
      return { scenes: current, spansMs: current.map(() => 4000), from }
    })
    const found = await findReelVisuals(await job(), story, { scenes, sensitive: true, crime: false, mayDraw: false }, scenes.map(() => 4000), [], (visuals) => assemble(current, 4000)(visuals), () => {}, 'id', revise)
    expect(revise.mock.calls.at(-1)).toEqual([[3], null])
    expect(found.map(({ card, shots }) => (card ? 'kartu' : shots[0].credit.replace(/^.*Foto: | \/ CC0$/g, '')))).toEqual(['kartu', 'g2', 'g3', 'g5', 'kartu', 'kartu'])
  })

  it('leaves the script alone when the cards fit, and ends when the writer has nothing better', async () => {
    const revise = vi.fn<Revise>(async () => null)
    expect(await shown(4, [one(1), empty, one(3), empty], true, 4000, { revise })).toEqual(['g1', 'kartu', 'g3', 'kartu'])
    expect(revise).not.toHaveBeenCalled()
    await expect(shown(4, [one(1), empty, empty, empty], true, 4000, { revise })).rejects.toMatchObject({ code: 'no_pictures' })
    expect(revise.mock.calls.filter(([, pictures]) => pictures)).toHaveLength(1)
  })

  it('never draws the real work a sentence is about', async () => {
    const mural = { ...empty, khusus: { nama: ['mural Kampung Warna'], jenis: 'karya' } }
    expect(await shown(4, [one(1), mural, one(3), empty], false)).toEqual(['g1', 'kartu', 'g3', AI])
  })
})

describe('tolerable', () => {
  const kinds = (...list: string[]) => list.map((kind) => (kind ? { kind: kind as 'angka' } : null))
  it('takes half the scenes as cards, or up to 60 per cent behind an opening picture and never two alike in a row', () => {
    expect(tolerable(kinds('', 'angka', '', 'angka'))).toBe(true)
    expect(tolerable(kinds('', 'angka', 'kalimat', '', 'angka'))).toBe(true)
    expect(tolerable(kinds('angka', 'kalimat', '', 'angka', ''))).toBe(false)
    expect(tolerable(kinds('', 'angka', 'angka', '', 'nama'))).toBe(false)
    expect(tolerable(kinds('', 'angka', 'kalimat', 'nama', '', ''))).toBe(false)
    expect(tolerable(kinds('', 'angka', 'nama', '', 'angka', 'nama', ''))).toBe(true)
    expect(tolerable(kinds('', 'angka', 'nama', '', 'angka', 'nama'))).toBe(false)
  })
})

describe('a reel that may use TikTok', () => {
  /** One film per keyword; `save` fails for the topics in `broken`. */
  const tiktok = (topics: readonly string[], broken: readonly string[] = []): TikTok => ({
    search: vi.fn(async (topic: string) => (topics.includes(topic)
      ? [{ key: `tiktok:${topic}`, provider: 'tiktok', kind: 'video', title: `film ${topic}`, thumbUrl: 'https://x.test/t', fileUrl: '', pageUrl: `https://www.tiktok.com/@u/video/${topic}`, author: '@u', license: 'TikTok', width: 0, height: 0, durationMs: 0 } satisfies ReelHit] : [])),
    save: vi.fn(async (hit: ReelHit, path: string) => {
      if (broken.some((topic) => hit.key.endsWith(topic))) throw new VideoError('source_failed', 'HTTP 403')
      await writeFile(path, 'film')
    }),
  })
  // The sheets show the films first: film n is picture n, photo n comes after all of them.
  const both = (no: number, films: number) => ({ benda: [], gambar: [{ no: films + no, cocok: 9 }, { no, cocok: 7 }] })

  it('takes a film that fits before a better photo, until four fifths of the reel is film', async () => {
    const names = ['g1', 'g2', 'g3', 'g4', 'g5']
    const found = await shown(5, names.map((_, at) => both(at + 1, 5)), false, 4000, { tiktok: tiktok(names) })
    expect(found.filter((title) => title.startsWith('film'))).toHaveLength(4)
    expect(found.filter((title) => !title.startsWith('film'))).toEqual([expect.stringMatching(/^g\d$/)])
  })

  it('never keeps the sound, and stores whose film it is', async () => {
    vi.mocked(silentCopy).mockClear()
    vi.mocked(createVideoAsset).mockClear()
    await shown(3, [both(1, 1), one(3), one(4)], false, 4000, { tiktok: tiktok(['g1']) })
    expect(silentCopy).toHaveBeenCalledTimes(1)
    expect(createVideoAsset).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ origin: 'link', license: 'TikTok', sourceUrl: 'https://www.tiktok.com/@u/video/g1', kind: 'video' }), expect.anything())
  })

  it('looks on TikTok for the topics people film under, and for the script\'s keywords when it gets none', async () => {
    const looking = async (topics: string) => {
      const films = tiktok(['kebun teh'])
      const found = await shown(3, [both(1, 1), one(3), one(4)], false, 4000, { tiktok: films, topics })
      return { asked: vi.mocked(films.search).mock.calls.map(([topic]) => topic), found }
    }
    const { asked, found } = await looking('{"adegan":[["kebun teh","gbk"],["GBK",7,"12"],["army bomb","gbk","lagi","keempat"]]}')
    // The topic three scenes wait for comes first.
    expect(asked).toEqual(['gbk', 'kebun teh', 'army bomb', 'lagi'])
    expect(found[0]).toBe('film kebun teh')
    expect((await looking('tidak tahu')).asked).toEqual(['g1', 'g2', 'g3'])
  })

  it('goes on with photos when TikTok hands out nothing', async () => {
    const names = ['g1', 'g2', 'g3']
    expect(await shown(3, names.map((_, at) => both(at + 1, 3)), false, 4000, { tiktok: tiktok(names, names) })).toEqual(names)
    expect(await shown(3, [one(1), one(2), one(3)], false, 4000, { tiktok: tiktok([]) })).toEqual(names)
  })

  it('tells whoever looks last which frames are film, and lets a dim concert open the reel', async () => {
    thumb.bytes = await grain(20, 75)
    vi.mocked(writerCompletion).mockClear()
    expect((await shown(3, [one(1), one(2), one(3)], false, 4000, { tiktok: tiktok(['g1', 'g2', 'g3']) }))[0]).toBe('film g1')
    const looks = vi.mocked(writerCompletion).mock.calls.map(([messages]) => JSON.stringify(messages)).filter((messages) => messages.includes('Kamu pemeriksa terakhir'))
    expect(looks[0]).toContain('1. adegan 1 (pembuka), klip TikTok')
    expect(looks[0]).toContain('Bingkai bertanda \\"klip TikTok\\"')
  })

  it('tells the judge which films are pieces of the video the reel is about', async () => {
    vi.mocked(writerCompletion).mockClear()
    const films = tiktok(['g1', 'g2', 'g3'])
    const search: TikTok['search'] = async (...asked) => (await films.search(...asked)).map((hit) => (hit.key === 'tiktok:g1' ? { ...hit, key: 'tiktok:123:0' } : hit))
    await shown(3, [one(1), one(2), one(3)], false, 4000, { tiktok: { ...films, search } })
    const asked = vi.mocked(writerCompletion).mock.calls.map(([messages]) => JSON.stringify(messages)).find((messages) => messages.includes('VIDEO INI DIBUAT'))
    expect(asked).toContain('1. [video sumber] film g1')
    expect(asked).toContain('2. [video] film g2')
  })

  it('puts a film of the event that nobody took on an empty scene, never one that belongs to a sentence', async () => {
    const films = (umum: boolean) => shown(3, [{ benda: [], gambar: [{ no: 1, cocok: 9 }, { no: 2, cocok: 8, umum }] }, one(3), empty], false, 4000, { tiktok: tiktok(['g1', 'g2', 'g3']) })
    expect(await films(true)).toEqual(['film g1', 'film g3', 'film g2'])
    expect(await films(false)).toEqual(['film g1', 'film g3', AI])
  })

  it('gives a scene whose film is turned down one that is left, before a drawing', async () => {
    const adegan = [{ benda: [], gambar: [{ no: 1, cocok: 9 }, { no: 2, cocok: 8, umum: true }] }, one(3), one(4)]
    const films = (review?: Rows) => shown(3, adegan, false, 4000, { review, tiktok: tiktok(['g1', 'g2', 'g3']) })
    expect(await films()).toEqual(['film g1', 'film g3', 'g1'])
    expect(await films((round) => (round ? [] : [row(2, { cocok: 4 })]))).toEqual(['film g1', 'film g2', 'g1'])
  })

  it('shows another moment of a film in a scene further on, never next to it, and takes it from TikTok once', async () => {
    const crowd = { benda: [], gambar: [{ no: 1, cocok: 8, umum: true }] }
    const films = tiktok(['g1'])
    vi.mocked(silentCopy).mockClear()
    expect(await shown(4, [crowd, one(2), empty, empty], false, 4000, { tiktok: films })).toEqual(['film g1', 'g1', 'film g1', AI])
    expect(films.save).toHaveBeenCalledTimes(1)
    expect(vi.mocked(silentCopy).mock.calls.map((call) => call[5] ?? 0)).toEqual([0, 10_000])
    expect(await shown(3, [crowd, empty, one(3)], false, 4000, { tiktok: tiktok(['g1']) })).toEqual(['film g1', AI, 'g2'])
  })

  it('keeps a film that passed a look when a later one only marks it lower, not when it finds a flaw', async () => {
    const films = (late: object) => shown(3, [one(1), one(2), one(3)], false, 4000, { review: (round) => (round ? [row(2, late)] : [row(3, { cocok: 4 })]), tiktok: tiktok(['g1', 'g2', 'g3']) })
    expect((await films({ cocok: 4 }))[1]).toBe('film g2')
    expect((await films({ cacat: 'wajah' }))[1]).not.toBe('film g2')
  })

  it('shows the judge only the clean covers, and all of them when nobody could sift', async () => {
    const films = (clean?: string) => shown(3, [one(1), one(2), one(3)], false, 4000, { clean, tiktok: tiktok(['g1', 'g2', 'g3']) })
    expect(await films('{"bersih":[2, 3, 99, "x"]}')).toEqual(['film g2', 'film g3', 'g1'])
    expect(await films()).toEqual(['film g1', 'film g2', 'film g3'])
  })

  it('refuses a film with a QR code in it', async () => {
    vi.mocked(hasQr).mockImplementation(async (_path, kind) => kind === 'video')
    expect(await shown(3, [both(1, 1), one(3), one(4)], false, 4000, { tiktok: tiktok(['g1']) })).toEqual(['g1', 'g2', 'g3'])
    vi.mocked(hasQr).mockReset().mockResolvedValue(false)
  })

  it('looks for film where the script wanted a card, but keeps the card of a number that changed', async () => {
    const card = { picture: 'kartu_teks' as const }
    const more = { 1: card, 2: { ...card, voice: 'Harganya naik dari 23.000 rupiah jadi 26.000 rupiah.' } }
    const films = tiktok(['g2', 'g3'])
    const found = await shown(4, [one(2), one(1), empty, one(4)], false, 4000, { more, tiktok: films })
    expect(found[1]).toBe('film g2')
    expect(found[2]).toBe('kartu')
    expect(vi.mocked(films.search).mock.calls.map(([topic]) => topic)).not.toContain('g3')
  })
})
