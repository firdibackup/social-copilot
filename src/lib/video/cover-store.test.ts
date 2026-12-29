import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyDoc, newClip } from './defaults'
import type { VideoDoc } from './doc'

const files = vi.hoisted(() => ({ storeVideoPicture: vi.fn(), removeVideoFiles: vi.fn(async () => undefined), signVideoPaths: vi.fn(async (paths: string[]) => new Map(paths.map((path) => [path, `https://toko.test/${path}`]))) }))
const table = vi.hoisted(() => ({ cover: null as object | null, missing: false, saved: [] as unknown[] }))
vi.mock('./storage', () => files)
vi.mock('../supabase', () => {
  const query = (rows: () => unknown) => {
    const chain = { eq: () => chain, select: () => chain, maybeSingle: async () => ({ data: rows(), error: null }), then: (done: (value: unknown) => void) => done({ data: table.missing ? [] : [{ id: 'p' }], error: null }) }
    return chain
  }
  return {
    unwrap: ({ data }: { data: unknown }) => data,
    db: () => ({ from: () => ({ select: () => query(() => table.missing ? null : { cover: table.cover }), update: (row: { cover: unknown }) => { table.saved.push(row.cover); return query(() => null) } }) }),
  }
})
const { readCoverChoice, saveCover, removeCover } = await import('./cover-store')
const { openingPicture } = await import('./cover-auto')

const scope = { userId: 'u1', accountId: 'ig1' }
const picture = { assetId: '00000000-0000-4000-8000-000000000001', atMs: 1200, focus: { x: 0.5, y: 0.4 } }
const choice = { slug: 'kabar-terkini', words: { title: 'Kopi naik', label: '', support: '', number: '' }, picture, brand: true }
const jpeg = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#884422' } }).jpeg().toBuffer()

beforeEach(() => { vi.clearAllMocks(); table.cover = null; table.missing = false; table.saved = [] })

describe('the stored cover', () => {
  it('reads what a cover was made from and refuses anything else', () => {
    expect(readCoverChoice(JSON.stringify({ ...choice, path: 'u2/orang-lain.jpg', by: 'auto' }))).toEqual(choice)
    expect(readCoverChoice(JSON.stringify({ ...choice, picture: null })).picture).toBeNull()
    for (const wrong of [null, 'bukan json', '[]', JSON.stringify({ ...choice, slug: 'constructor' }), JSON.stringify({ ...choice, picture: { ...picture, assetId: '../x' } }),
      JSON.stringify({ ...choice, picture: { ...picture, focus: { x: 2, y: 0 } } }), JSON.stringify({ ...choice, picture: { ...picture, atMs: -1 } })]) {
      expect(() => readCoverChoice(wrong)).toThrow('invalid_media')
    }
  })

  it('stores a cover under its owner and removes the one before', async () => {
    table.cover = { path: 'u1/cover/lama.jpg' }
    const saved = await saveCover(scope, 'p', choice, await jpeg(1080, 1920))
    const path = files.storeVideoPicture.mock.calls[0][0] as string
    expect(path).toMatch(/^u1\/cover\/[0-9a-f-]{36}\.jpg$/)
    expect(table.saved).toEqual([{ ...choice, path, by: 'owner' }])
    expect(saved).toEqual({ ...choice, by: 'owner', url: `https://toko.test/${path}` })
    expect(files.removeVideoFiles).toHaveBeenCalledWith(['u1/cover/lama.jpg'])
  })

  it('takes only a JPEG of 1080×1920, for a project that is there', async () => {
    await expect(saveCover(scope, 'p', choice, await jpeg(1080, 1350))).rejects.toThrow('bad_file')
    await expect(saveCover(scope, 'p', choice, Buffer.from('<svg/>'))).rejects.toThrow('bad_file')
    await expect(saveCover(scope, 'p', choice, await sharp(await jpeg(1080, 1920)).png().toBuffer())).rejects.toThrow('bad_file')
    table.missing = true
    await expect(saveCover(scope, 'p', choice, await jpeg(1080, 1920))).rejects.toThrow('project_missing')
    expect(files.storeVideoPicture).not.toHaveBeenCalled()
  })

  it('goes back to a frame of the video', async () => {
    table.cover = { path: 'u1/cover/lama.jpg' }
    await removeCover(scope, 'p')
    expect(table.saved).toEqual([null])
    expect(files.removeVideoFiles).toHaveBeenCalledWith(['u1/cover/lama.jpg'])
  })
})

describe('the first cover of a new Reels', () => {
  const doc = (...clips: VideoDoc['clips']): VideoDoc => ({ ...emptyDoc(), clips })
  it('opens with the first picture, a film halfway its clip, and says what is an illustration', () => {
    const card = newClip({ kind: 'color', color: '#112233' })
    const film = { ...newClip({ kind: 'video', assetId: 'film', trimStartMs: 2000, speed: 0.5, volume: 0 }), durationMs: 4000, focus: { x: 0.3, y: 0.5 }, credit: 'Ilustrasi. Video: Ana / CC BY', sourceUrl: 'https://commons.test/x' }
    expect(openingPicture(doc(card, film))).toEqual({ picture: { assetId: 'film', atMs: 3000, focus: { x: 0.3, y: 0.5 } }, film: true, sourceUrl: 'https://commons.test/x', mark: 'Ilustrasi' })
    expect(openingPicture(doc(card))).toBeNull()
  })
})
