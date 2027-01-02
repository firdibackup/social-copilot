import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadAccountBrandContext, trialStatus } from './ai'
import type { TrialStatus } from './billing-options'
import { getConnectedAccountId } from './connection'
import { planContent, writeScript } from './content-ai'
import { processContentJob } from './content-generation'
import { failContentJob, type ContentJob } from './content-jobs'
import { getAccountIdea, getIdeaBrief } from './ideas'
import { createContentPost } from './posts'
import { db } from './supabase'
import { contentAttemptActive, GenerationCancelled } from './generation-cancellation'
import { listReferenceOptions, listReferencePool } from './brand'
import { listTemplateBank } from './templates'

vi.mock('./ai', () => ({ loadAccountBrandContext: vi.fn(), trialStatus: vi.fn(async () => null), aiErrorMessage: () => 'AI gagal' }))
vi.mock('./connection', () => ({ getConnectedAccountId: vi.fn() }))
vi.mock('./content-ai', async (original) => ({ ...(await original<typeof import('./content-ai')>()), planContent: vi.fn(), writeScript: vi.fn(), loadScriptSources: vi.fn(async () => ({ assets: [] })) }))
vi.mock('./content-jobs', () => ({ failContentJob: vi.fn() }))
vi.mock('./generation-cancellation', async (original) => ({ ...(await original<typeof import('./generation-cancellation')>()), contentAttemptActive: vi.fn() }))
vi.mock('./ideas', () => ({ getAccountIdea: vi.fn(), getIdeaBrief: vi.fn(async () => '') }))
vi.mock('./posts', async (original) => ({ ...(await original<typeof import('./posts')>()), createContentPost: vi.fn() }))
vi.mock('./supabase', async (original) => ({ ...(await original<typeof import('./supabase')>()), db: vi.fn() }))
vi.mock('./brand', () => ({ getBrandVisual: vi.fn(), listReferenceOptions: vi.fn(), listReferencePool: vi.fn() }))
vi.mock('./templates', () => ({ listTemplateBank: vi.fn() }))

const rpc = vi.fn()
const job: ContentJob = {
  post_id: 'draft', user_id: 'owner', account_id: 'instagram', idea_id: 'idea', kind: 'script', status: 'running',
  lease: 'worker-lease', error: null, payload: { density: 'lengkap' },
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(getConnectedAccountId).mockResolvedValue('instagram')
  vi.mocked(contentAttemptActive).mockResolvedValue(true)
  vi.mocked(loadAccountBrandContext).mockResolvedValue(null)
  vi.mocked(db).mockReturnValue({ rpc } as never)
  rpc.mockResolvedValue({ data: null, error: null })
})

describe('durable content worker', () => {
  it('does not call AI for a cancelled or superseded attempt', async () => {
    vi.mocked(contentAttemptActive).mockResolvedValue(false)
    await processContentJob(job)
    expect(writeScript).not.toHaveBeenCalled()
    expect(planContent).not.toHaveBeenCalled()
    expect(failContentJob).not.toHaveBeenCalled()
  })

  it('discards a late script result after cancellation', async () => {
    vi.mocked(getAccountIdea).mockResolvedValue({ id: 'idea', title: 'Kopi', script: null, pillarId: null })
    vi.mocked(writeScript).mockImplementation(async (_user, _idea, save) => {
      vi.mocked(contentAttemptActive).mockResolvedValue(false)
      await expect(save([])).rejects.toBeInstanceOf(GenerationCancelled)
      throw new GenerationCancelled()
    })
    await processContentJob(job)
    expect(rpc).not.toHaveBeenCalled()
    expect(failContentJob).not.toHaveBeenCalled()
  })

  it('stores a script only through the claimed lease and uses the original account and density', async () => {
    vi.mocked(getAccountIdea).mockResolvedValue({ id: 'idea', title: 'Kopi', script: null, pillarId: null })
    vi.mocked(writeScript).mockImplementation(async (_user, _idea, save) => { await save([]); return [] })

    await processContentJob(job)

    expect(getAccountIdea).toHaveBeenCalledWith('owner', 'instagram', 'idea')
    expect(loadAccountBrandContext).toHaveBeenCalledWith('owner', 'instagram')
    expect(writeScript).toHaveBeenCalledWith('owner', expect.anything(), expect.any(Function), '', null, expect.any(AbortSignal), 'lengkap', 'id', { assets: [], attached: null }, '', undefined, 'script')
    expect(rpc).toHaveBeenCalledWith('finish_script_job', { p_post_id: 'draft', p_lease: 'worker-lease', p_script: [] })
    expect(failContentJob).not.toHaveBeenCalled()
  })

  it('fits the owner\'s script into the slide count they picked', async () => {
    vi.mocked(getAccountIdea).mockResolvedValue({ id: 'idea', title: 'Kopi', script: null, pillarId: null })

    await processContentJob({ ...job, payload: { density: 'lengkap', resize: { slides: 3, text: 'Slide 1 — Hook\nKopi pagi' } } })

    const [request, length] = vi.mocked(writeScript).mock.calls[0].slice(-3)
    expect(request).toContain('tepat 3 slide')
    expect(request).toContain('Slide 1 — Hook\nKopi pagi')
    expect(length).toEqual({ min: 3, max: 3 })
  })

  it('writes a free user\'s script in as many slides as a free carousel has', async () => {
    vi.mocked(getAccountIdea).mockResolvedValue({ id: 'idea', title: 'Kopi', script: null, pillarId: null })
    vi.mocked(trialStatus).mockResolvedValueOnce({ limits: { maxSlides: 5 } } as TrialStatus)

    await processContentJob(job)

    expect(vi.mocked(writeScript).mock.calls[0].slice(-2)).toEqual([{ min: 3, max: 5 }, 'script'])
  })

  it('writes a bulk plan\'s script from its approved brief', async () => {
    vi.mocked(getAccountIdea).mockResolvedValue({ id: 'idea', title: 'Kopi', script: null, pillarId: null })
    vi.mocked(writeScript).mockImplementation(async (_user, _idea, save) => { await save([]); return [] })

    await processContentJob({ ...job, payload: { density: 'lengkap', brief: 'Tulis tepat 4 slide.' } })

    expect(writeScript).toHaveBeenCalledWith('owner', expect.anything(), expect.any(Function), 'Tulis tepat 4 slide.', null, expect.any(AbortSignal), 'lengkap', 'id', { assets: [], attached: null }, '', undefined, 'script')
  })

  it('writes an Ide Konten idea\'s script from the story it came with', async () => {
    vi.mocked(getAccountIdea).mockResolvedValue({ id: 'idea', title: 'Kopi', script: null, pillarId: null })
    vi.mocked(getIdeaBrief).mockResolvedValueOnce('Ide ini dari berita ANTARA.')
    vi.mocked(writeScript).mockImplementation(async (_user, _idea, save) => { await save([]); return [] })

    await processContentJob(job)

    expect(getIdeaBrief).toHaveBeenCalledWith('owner', 'idea')
    expect(writeScript).toHaveBeenCalledWith('owner', expect.anything(), expect.any(Function), 'Ide ini dari berita ANTARA.', null, expect.any(AbortSignal), 'lengkap', 'id', { assets: [], attached: null }, '', undefined, 'script')
  })

  it('passes a queued English locale to script generation without request cookies', async () => {
    vi.mocked(getAccountIdea).mockResolvedValue({ id: 'idea', title: 'Coffee', script: null, pillarId: null })
    await processContentJob({ ...job, payload: { ...job.payload, language: 'en' } })
    expect(vi.mocked(writeScript).mock.calls[0][7]).toBe('en')
  })

  it('recovers English after the SQL auto-script transition rebuilds the payload', async () => {
    const request = { topic: 'Coffee', slides: 2, format: '4:5' as const, referenceId: null, productGroupId: null,
      pillarId: null, includeLogo: false, density: 'seimbang' as const, ideaId: 'idea', language: 'en' as const }
    await processContentJob({ ...job, kind: 'content', payload: { request, script: [] } })
    expect(vi.mocked(planContent).mock.calls[0].at(-4)).toBe('en')
    expect(failContentJob).not.toHaveBeenCalled()
  })

  it('does not spend on AI for an account that was switched after enqueue', async () => {
    vi.mocked(getConnectedAccountId).mockResolvedValue('other-account')
    await processContentJob(job)
    expect(writeScript).not.toHaveBeenCalled()
    expect(planContent).not.toHaveBeenCalled()
    expect(failContentJob).toHaveBeenCalledWith(job, expect.stringContaining('Akun Instagram berubah'))
  })

  it('persists failure so the owner can retry after closing the browser', async () => {
    vi.mocked(getAccountIdea).mockResolvedValue({ id: 'idea', title: 'Kopi', script: null, pillarId: null })
    vi.mocked(writeScript).mockRejectedValue(new Error('provider timeout'))
    await processContentJob(job)
    expect(failContentJob).toHaveBeenCalledWith(job, 'AI gagal')
  })

  it('finishes caption and slides into the existing draft rather than creating another post', async () => {
    const request = { topic: 'Kopi', slides: 1, format: '4:5' as const, referenceId: null, productGroupId: null,
      pillarId: null, includeLogo: false, density: 'seimbang' as const, ideaId: 'idea' }
    const plan = { title: 'Kopi', caption: 'Caption', slides: [] }
    vi.mocked(planContent).mockImplementation(async (_user, _request, save) => ({ plan, saved: await save(plan) }))
    vi.mocked(createContentPost).mockResolvedValue('draft')

    await processContentJob({ ...job, kind: 'content', payload: { request } })

    expect(createContentPost).toHaveBeenCalledWith('owner', request, plan, expect.any(Array), null,
      { postId: 'draft', lease: 'worker-lease' })
    expect(failContentJob).not.toHaveBeenCalled()
  })

  describe('slide design', () => {
    const request = { topic: 'Kopi', slides: 3, format: '4:5' as const, referenceId: 'auto', productGroupId: null,
      pillarId: null, includeLogo: false, density: 'seimbang' as const, ideaId: 'idea' }
    const plan = { title: 'Kopi', caption: 'Caption', slides: [] }
    const referencesOf = () => vi.mocked(createContentPost).mock.calls[0][3]

    beforeEach(() => {
      vi.mocked(planContent).mockImplementation(async (_user, _request, save) => ({ plan, saved: await save(plan) }))
      vi.mocked(createContentPost).mockResolvedValue('draft')
      vi.mocked(listTemplateBank).mockResolvedValue([
        { id: 'pro-cover', label: 'cover', styles: ['profesional'] },
        { id: 'pro-isi', label: 'isi', styles: ['profesional'] },
        { id: 'min-cta', label: 'cta', styles: ['minimalis'] },
        { id: 'tech-cover', label: 'cover', styles: ['tech'] },
      ])
    })

    it('starts an unchosen Acuan from an own Instagram carousel, never a single photo', async () => {
      const carousel = '22222222-2222-4222-8222-222222222222'
      vi.mocked(listReferenceOptions).mockResolvedValue([
        { id: '33333333-3333-4333-8333-333333333333', label: 'Foto', source: 'instagram', slideCount: 1 },
        { id: carousel, label: 'Carousel', source: 'instagram', slideCount: 3 },
      ])
      vi.mocked(listReferencePool).mockResolvedValue([
        { id: 'r-cover', position: 0, label: 'cover' }, { id: 'r-isi', position: 1, label: 'isi' }, { id: 'r-cta', position: 2, label: 'cta' },
      ])

      await processContentJob({ ...job, kind: 'content', payload: { request } })

      expect(listReferencePool).toHaveBeenCalledWith('owner', 'instagram', carousel)
      expect(referencesOf().map((slide: { referenceImageId: string | null }) => slide.referenceImageId)).toEqual(['r-cover', 'r-isi', 'r-cta'])
    })

    const none = [
      { role: 'cover', referenceImageId: null, example: null },
      { role: 'isi', referenceImageId: null, example: null },
      { role: 'cta', referenceImageId: null, example: null },
    ]
    const polaOf = () => vi.mocked(planContent).mock.calls[0].at(-3)
    const templateOf = () => vi.mocked(planContent).mock.calls[0].at(-2)

    it('gives Otomatis without an own carousel the Carousely pola, not the template bank', async () => {
      vi.mocked(listReferenceOptions).mockResolvedValue([{ id: 'photo', label: 'Foto', source: 'instagram', slideCount: 1 }])

      await processContentJob({ ...job, kind: 'content', payload: { request } })

      expect(referencesOf()).toEqual(none)
      expect(polaOf()).toBe(true)
      expect(templateOf()).toBeNull()
      expect(listTemplateBank).not.toHaveBeenCalled()
      expect(listReferencePool).not.toHaveBeenCalled()
    })

    it('gives Tanpa the pola too, but never a single image or a post with the owner\'s image', async () => {
      await processContentJob({ ...job, kind: 'content', payload: { request: { ...request, referenceId: null } } })
      expect(polaOf()).toBe(true)

      vi.mocked(planContent).mockClear()
      await processContentJob({ ...job, kind: 'content', payload: { request: { ...request, referenceId: null, slides: 1 } } })
      expect(polaOf()).toBe(false)
    })

    it('leaves the pola out when the owner picked a style, so its look decides', async () => {
      await processContentJob({ ...job, kind: 'content', payload: { request: { ...request, referenceId: null, style: 'bold' } } })

      expect(referencesOf()).toEqual(none)
      expect(polaOf()).toBe(false)
      expect(templateOf()).toBeNull()
    })

    it('follows a pack the owner picked, and refuses one that is gone', async () => {
      const note = 'Canva: Blue Tips (https://www.canva.com/templates/EAHPtg5PCL8-blue-tips/)'
      vi.mocked(listTemplateBank).mockResolvedValue([
        { id: 'pack-cover', label: 'cover', styles: ['profesional'], note },
        { id: 'pack-isi', label: 'isi', styles: ['profesional'], note },
        { id: 'pack-cta', label: 'cta', styles: ['profesional'], note },
      ])

      await processContentJob({ ...job, kind: 'content', payload: { request: { ...request, referenceId: 'pack:EAHPtg5PCL8' } } })
      expect(referencesOf().map((slide: { example: string | null }) => slide.example)).toEqual(['pack-cover', 'pack-isi', 'pack-cta'])
      expect(polaOf()).toBe(false)
      // A carousel that follows a pack is written and drawn in template mode, from the same slides' designs.
      expect(templateOf()).toEqual(referencesOf())

      await processContentJob({ ...job, kind: 'content', payload: { request: { ...request, referenceId: 'pack:EAHGiarytTc' } } })
      expect(failContentJob).toHaveBeenLastCalledWith(expect.anything(), 'Template desain tidak ditemukan. Pilih acuan lain.')
    })

    it('uses exactly the group the owner picked, and refuses one that is gone', async () => {
      const group = '11111111-1111-4111-8111-111111111111'
      vi.mocked(listReferencePool).mockResolvedValue([
        { id: 'r-cover', position: 0, label: 'cover' }, { id: 'r-isi', position: 1, label: 'isi' }, { id: 'r-cta', position: 2, label: 'cta' },
      ])

      await processContentJob({ ...job, kind: 'content', payload: { request: { ...request, referenceId: group } } })

      expect(listReferencePool).toHaveBeenCalledWith('owner', 'instagram', group)
      expect(referencesOf().map((slide: { referenceImageId: string | null }) => slide.referenceImageId)).toEqual(['r-cover', 'r-isi', 'r-cta'])
      expect(listTemplateBank).not.toHaveBeenCalled()

      vi.mocked(listReferencePool).mockResolvedValue([])
      await processContentJob({ ...job, kind: 'content', payload: { request: { ...request, referenceId: group } } })
      expect(failContentJob).toHaveBeenLastCalledWith(expect.anything(), 'Referensi brand tidak ditemukan.')
    })
  })
})
