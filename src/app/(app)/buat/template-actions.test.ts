import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createAsset } from '@/lib/assets'
import { getPost, savePost } from '@/lib/posts'
import { deleteUnused, finishAutoLayers, ownsAssets } from '@/lib/slide-layers'
import { hasSlidesInProgress } from '@/lib/slides'
import { getAccountIdea, getIdeaBrief } from '@/lib/ideas'
import { fillTemplateText } from '@/lib/template-fill-ai'
import { fillTemplateAction, templateSlidesAction } from './template-actions'

vi.mock('@/lib/auth', () => ({ requireAccount: async () => ({ userId: 'user', accountId: 'account' }) }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'id', getTranslations: async () => (key: string) => key }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/assets', async original => ({ ...await original<typeof import('@/lib/assets')>(), createAsset: vi.fn() }))
vi.mock('@/lib/posts', async original => ({ ...await original<typeof import('@/lib/posts')>(), getPost: vi.fn(), savePost: vi.fn() }))
vi.mock('@/lib/slides', () => ({ hasSlidesInProgress: vi.fn() }))
vi.mock('@/lib/ai', () => ({ aiErrorMessage: () => 'AI gagal', loadAccountBrandContext: async () => ({ name: 'Toko Rina' }) }))
vi.mock('@/lib/connection', () => ({ getConnection: async () => ({ username: 'tokorina' }) }))
vi.mock('@/lib/ideas', () => ({ getAccountIdea: vi.fn(), getIdeaBrief: vi.fn() }))
vi.mock('@/lib/template-fill-ai', () => ({ TEMPLATE_CAPTION_MAX: 2200, fillTemplateText: vi.fn() }))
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

it('gives a draft made from a filled template its caption, and refuses one past the limit', async () => {
  const form = slides([doc()])
  form.set('caption', 'Caption dari AI')
  await templateSlidesAction(form)
  expect(savePost).toHaveBeenCalledWith('user', expect.objectContaining({ id: null, caption: 'Caption dari AI' }), 'id')
  form.set('caption', 'x'.repeat(2201))
  expect(await templateSlidesAction(form)).toEqual({ error: 'invalid' })
})

describe('fillTemplateAction', () => {
  const script = [
    { label: 'Hook', title: 'Akun tokomu rawan diretas', body: '' },
    { label: 'IN', title: 'Pakai sandi unik', body: 'Satu sandi untuk satu akun.' },
    { label: 'IN', title: 'Nyalakan verifikasi 2 langkah', body: 'Kode masuk ke HP-mu.' },
    { label: 'CTA', title: 'Simpan post ini', body: 'Sumber: CNN Indonesia' },
  ]
  beforeEach(() => {
    vi.mocked(getAccountIdea).mockResolvedValue({ id: id(1), title: 'Keamanan akun', pillarId: null, script } as never)
    vi.mocked(getIdeaBrief).mockResolvedValue('')
    vi.mocked(fillTemplateText).mockImplementation(async (_user, _input, _script, slots) => ({
      texts: Object.fromEntries(slots.map(slot => [slot.key, `Teks ${slot.key.split(':')[0]}`])), caption: 'Caption #keamanan',
    }))
  })

  it("writes one page per slide from the owner's script, the demo handle swapped for the owner's", async () => {
    const result = await fillTemplateAction({ ideaId: id(1), slug: 'kabar-terkini', script })
    if ('error' in result) throw new Error(result.error)
    expect(result.doc.pages.map(page => page.name)).toEqual(['Cover', 'Isi', 'Isi', 'Penutup'])
    expect(result.caption).toBe('Caption #keamanan')
    const text = JSON.stringify(result.doc.pages)
    expect(text).not.toMatch(/kopi\s*senja|kopisenja/i)
    expect(text).toContain('@tokorina')
    expect(vi.mocked(fillTemplateText).mock.calls[0][1]).toEqual({ ideaId: id(1), template: 'kabar-terkini' })
  })

  it('credits the outlet of a news idea at the end of the slides and in the caption', async () => {
    vi.mocked(getIdeaBrief).mockResolvedValue('Ide ini dari berita detikInet (14 Des 2026): "Akun diretas". Ringkasan: x')
    const result = await fillTemplateAction({ ideaId: id(1), slug: 'kabar-terkini', script })
    if ('error' in result) throw new Error(result.error)
    expect(result.caption).toBe('Caption #keamanan\n\nSumber: detikInet')
    // kabar-terkini closes with a short label only, so the credit sits under the last body text.
    expect(JSON.stringify(result.doc.pages[2])).toContain('Sumber: detikInet')
  })

  it('refuses an unknown template or idea and a broken script without asking the AI', async () => {
    expect(await fillTemplateAction({ ideaId: id(1), slug: 'tidak-ada', script })).toEqual({ error: 'fillMissing' })
    expect(await fillTemplateAction({ ideaId: 'x', slug: 'kabar-terkini', script })).toEqual({ error: 'fillMissing' })
    expect(await fillTemplateAction({ ideaId: id(1), slug: 'kabar-terkini', script: [] })).toHaveProperty('error')
    vi.mocked(getAccountIdea).mockResolvedValueOnce(null)
    expect(await fillTemplateAction({ ideaId: id(1), slug: 'kabar-terkini', script })).toEqual({ error: 'fillMissing' })
    expect(fillTemplateText).not.toHaveBeenCalled()
  })

  it('shows the AI failure in plain words', async () => {
    vi.mocked(fillTemplateText).mockRejectedValueOnce(new Error('router down'))
    expect(await fillTemplateAction({ ideaId: id(1), slug: 'kabar-terkini', script })).toEqual({ error: 'AI gagal' })
  })
})
