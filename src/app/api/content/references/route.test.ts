import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'
import { requireAccount } from '@/lib/auth'
import { getBrandVisual, listReferences } from '@/lib/brand'
import { listTemplatePacks } from '@/lib/templates'

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => {
    const { createTranslator } = await import('next-intl')
    const { default: editor } = await import('../../../../../messages/id/editor.json')
    return createTranslator({ locale: 'id', messages: { editor }, namespace: namespace as 'editor.routereferences' })
  },
}))
vi.mock('@/lib/auth', () => ({ requireAccount: vi.fn() }))
vi.mock('@/lib/brand', () => ({ getBrandVisual: vi.fn(), listReferences: vi.fn() }))
vi.mock('@/lib/templates', () => ({ listTemplatePacks: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAccount).mockResolvedValue({ userId: 'u', accountId: 'a' })
  vi.mocked(getBrandVisual).mockResolvedValue(null)
  vi.mocked(listTemplatePacks).mockResolvedValue([])
})

describe('reference picker data', () => {
  it('lists the account\'s references and the template packs, never cached by the browser', async () => {
    const images = [{ id: 'i1', url: 'https://storage.test/signed', position: 0, label: 'cover' }]
    vi.mocked(listReferences).mockResolvedValue([{ id: 'r1', source: 'upload', images }] as never)
    const response = await GET()
    expect(listReferences).toHaveBeenCalledWith('u', 'a')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toEqual({ groups: [{ id: 'r1', source: 'upload', images }], packs: [], style: 'minimalis', starting: '', chosen: '' })
  })

  it('starts from an own Instagram carousel, else the pack the owner picked', async () => {
    const pack = { id: 'EAHPtg5PCL8', style: 'profesional', title: 'Blue', templates: { cover: 'c', isi: 'i', cta: 't' }, urls: { cover: '', isi: '', cta: '' } }
    vi.mocked(listTemplatePacks).mockResolvedValue([pack] as never)
    vi.mocked(getBrandVisual).mockResolvedValue({ templatePack: 'EAHPtg5PCL8' } as never)
    const photo = { id: 'r1', source: 'instagram', images: [{ id: 'i1' }] }
    vi.mocked(listReferences).mockResolvedValue([photo] as never)
    expect((await (await GET()).json()).starting).toBe('pack:EAHPtg5PCL8')

    vi.mocked(listReferences).mockResolvedValue([photo, { id: 'r2', source: 'instagram', images: [{ id: 'a' }, { id: 'b' }] }] as never)
    expect((await (await GET()).json()).starting).toBe('r2')
  })

  it('answers 500 with an Indonesian message when the references cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(listReferences).mockRejectedValue(new Error('Supabase Storage: down'))
    const response = await GET()
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Referensi belum bisa dimuat. Coba lagi.' })
  })
})
