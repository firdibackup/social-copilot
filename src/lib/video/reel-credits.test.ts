import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GenerationCancelled } from '../generation-cancellation'
import { canMakeReels } from './access'
import { emptyDoc } from './defaults'
import { VideoError } from './error'
import type { JobContext } from './job-runner'
import { makeReel } from './reel'
import { writeReelScript } from './reel-script'
import { findReelVisuals } from './reel-visuals'
import { speak } from './voice'

/** What a Reels holds and gives back, through the real `runLogged`; only the database's answers are played. */
const database = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][] }))
vi.mock('../supabase', () => ({
  unwrap: ({ data }: { data: unknown }) => data,
  db: () => ({
    rpc: async (name: string, values: Record<string, unknown>) => { database.calls.push([name, values]); return { data: name === 'reserve_ai_credits' ? 'tahan-1' : null, error: null } },
    from: () => ({ insert: async () => ({ data: null, error: null }) }),
  }),
}))
vi.mock('../billing-catalog', async () => ({ getBillingCatalog: async () => ({ version: 1, catalog: (await import('../billing-catalog-options')).DEFAULT_CATALOG }) }))
vi.mock('../billing', () => ({ creditsUsed: async () => 0, getCurrentPeriod: async () => ({ start: new Date(0), end: new Date(9e12), activeUntil: new Date(9e12) }) }))
vi.mock('../brand', () => ({ getBrandContext: vi.fn(), getAccountBrandContext: async () => null, getBrandVisual: async () => null }))
vi.mock('../app-settings', () => ({ getAppSettings: async () => ({}), getPlan: async () => ({ credits: 1000 }), writerModel: () => 'uji', textModel: async () => 'uji' }))
const article = vi.hoisted(() => ({ title: 'Harga kopi naik', text: 'isi' }))
vi.mock('../boost-job', () => ({ loadBoostSource: async () => ({ story: { title: article.title, summary: '', url: 'https://uji.test', article: article.text }, photo: null }) }))
vi.mock('./jobs', () => ({ updateVideoJob: vi.fn() }))
vi.mock('./reel-script', async (original) => ({ ...await original<typeof import('./reel-script')>(), writeReelScript: vi.fn() }))
vi.mock('./access', () => ({ canMakeReels: vi.fn(async () => true) }))
vi.mock('./voice', () => ({ speak: vi.fn() }))
vi.mock('./reel-visuals', () => ({ findReelVisuals: vi.fn() }))
vi.mock('./reel-doc', () => ({ buildReelDoc: () => emptyDoc(), sceneSpans: () => [] }))
vi.mock('./music', () => ({ reelMusic: async () => null }))

const check = vi.fn(async () => {})
const context = { job: { id: 'j1', lease: 'l1', project_id: 'p1' }, scope: { userId: 'u1', accountId: 'ig1' }, dir: '/tmp', signal: new AbortController().signal, report: () => {}, check } as unknown as JobContext
const make = () => makeReel(context, { trendId: 't', language: 'id', voice: 'id-ID-GadisNeural', music: false } as Parameters<typeof makeReel>[1])
const names = () => database.calls.map(([name, values]) => name === 'settle_ai_credits' ? `${name}:${values.p_id}:${values.p_success}` : name)

beforeEach(() => {
  database.calls = []
  check.mockReset().mockResolvedValue(undefined)
  vi.mocked(writeReelScript).mockReset().mockResolvedValue({ scenes: [{ say: 'Halo.' }], sensitive: false, caption: '' } as unknown as Awaited<ReturnType<typeof writeReelScript>>)
  vi.mocked(speak).mockReset().mockResolvedValue({} as Awaited<ReturnType<typeof speak>>)
  vi.mocked(findReelVisuals).mockReset().mockResolvedValue([])
})

describe('the credits of a Reels', () => {
  it('are spent once, after it is stored', async () => {
    await make()
    expect(names()).toEqual(['reserve_ai_credits', 'finish_video_reel', 'settle_ai_credits:tahan-1:true'])
  })

  it('are not even held when the article cannot be read, and nothing is written, spoken or drawn', async () => {
    article.text = ' '
    await expect(make().finally(() => { article.text = 'isi' })).rejects.toMatchObject({ code: 'article_unreadable' })
    expect(names()).toEqual([])
    for (const step of [writeReelScript, speak, findReelVisuals]) expect(step).not.toHaveBeenCalled()
  })

  it.each([
    ['of a disaster', 'story_sensitive', () => { article.title = 'Banjir merendam Demak' }],
    ['that opens with a death', 'story_sensitive', () => { article.text = 'Seorang pekerja tewas di lokasi proyek.' }],
    ['of an account the switch closed to while it waited', 'reels_closed', () => { vi.mocked(canMakeReels).mockResolvedValueOnce(false) }],
  ])('are not held either for a story %s', async (_, code, prepare) => {
    prepare()
    await expect(make().finally(() => Object.assign(article, { title: 'Harga kopi naik', text: 'isi' }))).rejects.toMatchObject({ code })
    expect(names()).toEqual([])
    for (const step of [writeReelScript, speak, findReelVisuals]) expect(step).not.toHaveBeenCalled()
  })

  it.each([
    ['writer, who finds a crime in it', () => vi.mocked(writeReelScript).mockRejectedValue(new VideoError('story_sensitive'))],
    ['script', () => vi.mocked(writeReelScript).mockRejectedValue(new VideoError('script'))],
    ['voice', () => vi.mocked(speak).mockRejectedValue(new VideoError('voice'))],
    ['pictures', () => vi.mocked(findReelVisuals).mockRejectedValue(new Error('gambar gagal'))],
    ['lack of pictures', () => vi.mocked(findReelVisuals).mockRejectedValue(new VideoError('no_pictures'))],
    ['cancel halfway', () => check.mockResolvedValueOnce(undefined).mockRejectedValue(new GenerationCancelled())],
  ])('come back once when it stops at the %s', async (_, breakIt) => {
    breakIt()
    await expect(make()).rejects.toThrow()
    expect(names()).toEqual(['reserve_ai_credits', 'settle_ai_credits:tahan-1:false'])
  })
})
