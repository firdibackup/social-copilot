import { beforeEach, expect, it, vi } from 'vitest'
import { createAsset } from '@/lib/assets'
import { getPost, savePost } from '@/lib/posts'
import { deleteUnused, finishAutoLayers, ownsAssets } from '@/lib/slide-layers'
import { hasSlidesInProgress } from '@/lib/slides'
import { templateSlidesAction } from './template-actions'

vi.mock('@/lib/auth', () => ({ requireAccount: async () => ({ userId: 'user', accountId: 'account' }) }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'id', getTranslations: async () => (key: string) => key }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/assets', async original => ({ ...await original<typeof import('@/lib/assets')>(), createAsset: vi.fn() }))
vi.mock('@/lib/posts', async original => ({ ...await original<typeof import('@/lib/posts')>(), getPost: vi.fn(), savePost: vi.fn() }))
vi.mock('@/lib/slides', () => ({ hasSlidesInProgress: vi.fn() }))
vi.mock('@/lib/slide-layers', async original => ({ ...await original<typeof import('@/lib/slide-layers')>(),
  deleteUnused: vi.fn(), finishAutoLayers: vi.fn(), ownsAssets: vi.fn() }))

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const doc = (photo?: string) => ({ v: 1, width: 1080, height: 1350, layers: photo
  ? [{ id: 'f1', kind: 'frame', shape: 'rect', x: 0, y: 0, w: 500, h: 500, color: '#D9DCE3', radius: 0, strokeColor: '#000000', strokeWidth: 0, assetId: photo }] : [] })
function slides(docs: unknown[], postId?: string) {
  const form = new FormData()
  for (const value of docs) {
    form.append('full', new Blob(['full']))
    form.append('background', new Blob(['background']))
    form.append('doc', JSON.stringify(value))
  }
  if (postId) form.set('postId', postId)
  return form
}
let next = 100
beforeEach(() => {
  vi.clearAllMocks()
  next = 100
  vi.mocked(createAsset).mockImplementation(async () => ({ id: id(next++) }) as never)
  vi.mocked(savePost).mockResolvedValue(id(50))
  vi.mocked(ownsAssets).mockResolvedValue(true)
  vi.mocked(hasSlidesInProgress).mockResolvedValue(false)
  vi.mocked(getPost).mockResolvedValue({ id: id(50), status: 'draft', isLocked: false, caption: 'Halo', scheduledAt: null, media: [{ assetId: id(9) }] } as never)
})

it('makes a draft whose slides show the page and edit as layers over its background', async () => {
  expect(await templateSlidesAction(slides([doc(id(7)), doc()]))).toEqual({ postId: id(50), assetIds: [id(100), id(102)] })
  expect(ownsAssets).toHaveBeenCalledWith('user', 'account', [id(7)])
  expect(createAsset).toHaveBeenNthCalledWith(2, 'user', expect.any(Blob), 1080, 1350, expect.objectContaining({ layer: true }))
  expect(savePost).toHaveBeenCalledWith('user', { id: null, caption: '', status: 'draft', scheduledAt: null, assetIds: [id(100), id(102)] }, 'id')
  expect(vi.mocked(finishAutoLayers).mock.calls.map(([, input]) => [input.assetId, input.baseAssetId])).toEqual([[id(100), id(101)], [id(102), id(103)]])
  expect(vi.mocked(finishAutoLayers).mock.calls[0][1].doc.layers).toHaveLength(1)
})

it('appends to a post after its slides, keeping its caption', async () => {
  expect(await templateSlidesAction(slides([doc()], id(50)))).toEqual({ postId: id(50), assetIds: [id(100)] })
  expect(getPost).toHaveBeenCalledWith('user', id(50), 'account')
  expect(savePost).toHaveBeenCalledWith('user', expect.objectContaining({ id: id(50), caption: 'Halo', assetIds: [id(9), id(100)] }), 'id')
})

it('refuses foreign photos, bad docs, mixed sizes and posts that would pass ten slides, storing nothing', async () => {
  vi.mocked(ownsAssets).mockResolvedValueOnce(false)
  expect(await templateSlidesAction(slides([doc(id(7))]))).toEqual({ error: 'badImage' })
  expect(await templateSlidesAction(slides([{ ...doc(), extra: 1 }]))).toEqual({ error: 'badDoc' })
  expect(await templateSlidesAction(slides([doc(), { ...doc(), height: 1080 }]))).toEqual({ error: 'badDoc' })
  expect(await templateSlidesAction(slides([]))).toEqual({ error: 'invalid' })
  vi.mocked(getPost).mockResolvedValueOnce({ status: 'draft', isLocked: false, media: Array.from({ length: 9 }, (_, n) => ({ assetId: id(n) })) } as never)
  expect(await templateSlidesAction(slides([doc(), doc()], id(50)))).toEqual({ error: 'tooManySlides' })
  vi.mocked(getPost).mockResolvedValueOnce({ status: 'published', isLocked: false, media: [] } as never)
  expect(await templateSlidesAction(slides([doc()], id(50)))).toEqual({ error: 'locked' })
  expect(createAsset).not.toHaveBeenCalled()
})

it('removes the stored images when the post fails to save, and keeps a flat slide when its layers fail', async () => {
  vi.mocked(savePost).mockRejectedValueOnce(new Error('db'))
  expect(await templateSlidesAction(slides([doc()]))).toEqual({ error: 'saveFailed' })
  expect(deleteUnused).toHaveBeenCalledWith('user', [id(100), id(101)])
  vi.mocked(deleteUnused).mockClear()
  vi.mocked(finishAutoLayers).mockRejectedValueOnce(new Error('layers'))
  expect(await templateSlidesAction(slides([doc()]))).toEqual({ postId: id(50), assetIds: [id(102)] })
  expect(deleteUnused).toHaveBeenCalledWith('user', [id(103)])
})
