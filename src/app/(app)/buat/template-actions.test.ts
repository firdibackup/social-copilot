import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createAsset } from '@/lib/assets'
import { getPost, savePost } from '@/lib/posts'
import { deleteUnused, finishAutoLayers, ownsAssets } from '@/lib/slide-layers'
import { hasSlidesInProgress } from '@/lib/slides'
import { trialCredits } from '@/lib/ai'
import { readPhotoAttachment, removeAttachment, saveAttachment } from '@/lib/attachments'
import { enqueueContentJob, getContentJob, getContentJobByKey } from '@/lib/content-jobs'
import { addBriefedIdea, setIdeaAttachment } from '@/lib/ideas'
import { instagramLoginMessage } from '@/lib/instagram-login'
import { hasStorageRoom } from '@/lib/storage-quota'
import { startTemplateAction, templateSlidesAction } from './template-actions'

const account = vi.hoisted(() => ({ id: 'account' }))
vi.mock('@/lib/auth', () => ({ requireAccount: async () => ({ userId: 'user', accountId: account.id }) }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'id', getTranslations: async () => (key: string) => key }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/assets', async original => ({ ...await original<typeof import('@/lib/assets')>(), createAsset: vi.fn() }))
vi.mock('@/lib/posts', async original => ({ ...await original<typeof import('@/lib/posts')>(), getPost: vi.fn(), savePost: vi.fn() }))
vi.mock('@/lib/slides', () => ({ hasSlidesInProgress: vi.fn() }))
vi.mock('@/lib/ai', () => ({ trialCredits: vi.fn() }))
vi.mock('@/lib/content-jobs', () => ({ enqueueContentJob: vi.fn(), getContentJob: vi.fn(), getContentJobByKey: vi.fn(), releaseFailedScript: vi.fn() }))
vi.mock('@/lib/attachments', () => ({ readPhotoAttachment: vi.fn(async () => null), saveAttachment: vi.fn(), removeAttachment: vi.fn() }))
vi.mock('@/lib/ideas', () => ({ addBriefedIdea: vi.fn(), getIdea: vi.fn(async () => null), setIdeaAttachment: vi.fn() }))
vi.mock('@/lib/storage-quota', async original => ({ ...await original<typeof import('@/lib/storage-quota')>(), hasStorageRoom: vi.fn() }))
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
  // A finished slide is a result (Aset › Hasil AI), never one of the owner's own photos.
  expect(vi.mocked(createAsset).mock.calls.map(([, , , , options]) => [options?.origin, options?.layer ?? false]))
    .toEqual([['ai', false], ['upload', true], ['ai', false], ['upload', true]])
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

it('gives a draft made from a filled template its caption, and refuses one past the limit', async () => {
  const form = slides([doc()])
  form.set('caption', 'Caption dari AI')
  await templateSlidesAction(form)
  expect(savePost).toHaveBeenCalledWith('user', expect.objectContaining({ id: null, caption: 'Caption dari AI' }), 'id')
  form.set('caption', 'x'.repeat(2201))
  expect(await templateSlidesAction(form)).toEqual({ error: 'invalid' })
})

describe('startTemplateAction', () => {
  const ask = (patch: Record<string, unknown> = {}) => startTemplateAction({
    requestKey: id(7), ideaId: id(1), topic: '', slug: 'kabar-terkini', original: false, density: 'padat', script: null, ...patch,
  })
  beforeEach(() => {
    vi.mocked(getContentJobByKey).mockResolvedValue(null)
    vi.mocked(hasStorageRoom).mockResolvedValue(true)
    vi.mocked(trialCredits).mockResolvedValue(null)
    vi.mocked(enqueueContentJob).mockResolvedValue(id(60))
    vi.mocked(addBriefedIdea).mockResolvedValue(id(2))
    vi.mocked(readPhotoAttachment).mockResolvedValue(null)
  })

  it("queues the idea's post for the worker with the template, its colours and AI photos for the slots Aset can't fill", async () => {
    await expect(ask()).resolves.toEqual({ postId: id(60) })
    expect(vi.mocked(enqueueContentJob).mock.calls[0]).toEqual(['user', 'account', id(7), id(1), 'content',
      { template: { slug: 'kabar-terkini', original: false, aiPhotos: true }, script: undefined, density: 'padat' }, 'id'])
  })

  it('sends an attached image along as the cover photo, and drops the copy a second press saved', async () => {
    vi.mocked(readPhotoAttachment).mockResolvedValue({ bytes: new Uint8Array([1]) })
    vi.mocked(saveAttachment).mockResolvedValue('user/lampiran/a.jpg')
    vi.mocked(getContentJob).mockResolvedValue({ payload: { attachmentPath: 'user/lampiran/a.jpg' } } as never)
    await ask({ attachment: 'data:image/jpeg;base64,AA==' })
    expect(vi.mocked(enqueueContentJob).mock.calls[0][5]).toMatchObject({ attachmentPath: 'user/lampiran/a.jpg', attachmentRole: null })
    expect(setIdeaAttachment).toHaveBeenCalledWith('user', expect.any(String), { path: 'user/lampiran/a.jpg', role: null })
    expect(removeAttachment).not.toHaveBeenCalled()
    vi.mocked(getContentJob).mockResolvedValue({ payload: { attachmentPath: 'user/lampiran/lain.jpg' } } as never)
    await ask({ attachment: 'data:image/jpeg;base64,AA==' })
    expect(removeAttachment).toHaveBeenCalledWith('user/lampiran/a.jpg')
  })

  it('refuses a broken image, and keeps none for a template without a cover photo', async () => {
    vi.mocked(readPhotoAttachment).mockResolvedValue({ error: 'Gambar lampiran tidak bisa dibaca.' })
    await expect(ask({ attachment: 'x' })).resolves.toEqual({ error: 'Gambar lampiran tidak bisa dibaca.' })
    expect(enqueueContentJob).not.toHaveBeenCalled()
    await expect(ask({ slug: 'angka-bicara', attachment: 'x' })).resolves.toEqual({ postId: id(60) })
    expect(saveAttachment).not.toHaveBeenCalled()
  })

  it('makes a typed topic an idea first, its long text kept as the facts', async () => {
    await ask({ ideaId: null, topic: 'Cara aman belanja online\nPakai kartu virtual dan cek URL.' })
    expect(addBriefedIdea).toHaveBeenCalledWith('user', 'account', 'Cara aman belanja online', 'Cara aman belanja online\nPakai kartu virtual dan cek URL.')
    expect(vi.mocked(enqueueContentJob).mock.calls[0][3]).toBe(id(2))
  })

  it('returns the draft of a Buat already sent instead of a second idea', async () => {
    vi.mocked(getContentJobByKey).mockResolvedValueOnce({ post_id: id(61) } as never)
    await expect(ask({ ideaId: null, topic: 'Topik' })).resolves.toEqual({ postId: id(61) })
    expect(addBriefedIdea).not.toHaveBeenCalled()
    expect(enqueueContentJob).not.toHaveBeenCalled()
  })

  it('refuses an unknown template, an empty topic and a spent trial without queueing', async () => {
    await expect(ask({ slug: 'tidak-ada' })).resolves.toEqual({ error: 'fillMissing' })
    await expect(ask({ ideaId: null, topic: '  ' })).resolves.toEqual({ error: 'topicMissing' })
    vi.mocked(trialCredits).mockResolvedValueOnce(0)
    await expect(ask()).resolves.toHaveProperty('error')
    expect(enqueueContentJob).not.toHaveBeenCalled()
  })

  it('asks for the Instagram login in a placeholder account, saving nothing', async () => {
    account.id = 'pra-user'
    await expect(ask({ ideaId: null, topic: 'Topik' }).finally(() => { account.id = 'account' })).resolves.toEqual({ error: instagramLoginMessage('id') })
    expect(addBriefedIdea).not.toHaveBeenCalled()
    expect(enqueueContentJob).not.toHaveBeenCalled()
  })

  it("asks to wait while the idea's script is still being written", async () => {
    vi.mocked(enqueueContentJob).mockRejectedValueOnce(new Error('script_not_ready'))
    await expect(ask()).resolves.toEqual({ error: 'scriptWriting' })
  })
})
