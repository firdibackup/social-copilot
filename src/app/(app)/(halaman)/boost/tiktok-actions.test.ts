import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addBriefedIdea } from '@/lib/ideas'
import { markTikTokTrend } from '@/lib/tiktok-trends'
import { mayUseTikTok } from '@/lib/video/access'
import { enqueueVideoJob } from '@/lib/video/jobs'
import { hideTikTokAction, startTikTokCarouselAction, startTikTokReelAction } from './tiktok-actions'

const TREND = '11111111-1111-4111-8111-111111111111'
const card = { id: TREND, title: 'Cromboloni lagi ramai', summary: 'Antre.', url: 'https://www.tiktok.com/@rina/video/1', maker: 'rina', caption: 'c', angle: 'Cerita adonan', pillarId: 'p1' }
vi.mock('next-intl/server', () => ({ getLocale: async () => 'id', getTranslations: async (space: string) => (key: string) => `${space}.${key}` }))
vi.mock('@/lib/auth', () => ({ requireAccount: async () => ({ userId: 'u1', accountId: 'ig1' }) }))
vi.mock('@/lib/ai', () => ({ AiLimitError: class extends Error {} }))
vi.mock('@/lib/content-ai', () => ({ IDEA_MAX_LENGTH: 200, writerCompletion: vi.fn() }))
vi.mock('@/lib/ideas', () => ({ addBriefedIdea: vi.fn(async () => 'i1') }))
vi.mock('@/lib/brand', () => ({ getContentLanguage: async () => 'id', getAccountStrategy: async () => ({ pillars: [{ id: 'p1', name: 'Dapur' }, { id: 'p2', name: 'Promo' }] }) }))
vi.mock('@/lib/tiktok-trends', () => ({ listTikTokTrends: async () => ({ trends: [card], lastRunAt: null }), markTikTokTrend: vi.fn() }))
vi.mock('@/lib/video/access', () => ({ mayUseTikTok: vi.fn(async () => true) }))
vi.mock('@/lib/video/require-video', () => ({ requireVideo: async () => ({ userId: 'u1', accountId: 'ig1' }) }))
vi.mock('@/lib/video/requests', () => ({ assertReelAffordable: vi.fn() }))
vi.mock('@/lib/video/jobs', () => ({ enqueueVideoJob: vi.fn(), openReelProject: vi.fn() }))
vi.mock('@/lib/video/projects', () => ({ createVideoProject: vi.fn(async () => 'baru'), deleteVideoProject: vi.fn() }))

const voice = 'id-ID-GadisNeural'
const told = () => vi.mocked(enqueueVideoJob).mock.calls[0][1].payload as { tiktok?: unknown }
beforeEach(() => vi.clearAllMocks())

describe('Viral di TikTok', () => {
  it('refuses every action here, not only hides it, to whom it is not open', async () => {
    vi.mocked(mayUseTikTok).mockResolvedValue(false)
    expect(await startTikTokReelAction(TREND, { voice, rights: true })).toEqual({ error: 'video.errors.reels_closed' })
    expect(await startTikTokCarouselAction(TREND)).toEqual({ error: 'ideas.errors.missing' })
    expect(await hideTikTokAction(TREND, true)).toEqual({ error: 'ideas.errors.missing' })
    expect([vi.mocked(enqueueVideoJob).mock.calls, vi.mocked(addBriefedIdea).mock.calls, vi.mocked(markTikTokTrend).mock.calls]).toEqual([[], [], []])
    vi.mocked(mayUseTikTok).mockResolvedValue(true)
  })

  it('makes no Reels without the word that the film may be used', async () => {
    expect(await startTikTokReelAction(TREND, { voice, rights: 'on' })).toEqual({ error: 'ideas.tiktok.rightsMissing' })
    expect(enqueueVideoJob).not.toHaveBeenCalled()
  })

  it.each([
    ['its own pillar and angle', 'p1', { pillar: 'Dapur', angle: 'Cerita adonan' }], ['another pillar, without the angle of the first', 'p2', { pillar: 'Promo', angle: '' }],
    ['no pillar', null, { pillar: '', angle: '' }], ['a pillar the brand does not have', 'x', { pillar: '', angle: '' }],
  ])('tells it with %s', async (_, pillarId, expected) => {
    expect(await startTikTokReelAction(TREND, { voice, music: true, pillarId, rights: true })).toEqual({ href: '/video/baru' })
    expect(told().tiktok).toEqual(expected)
    expect(markTikTokTrend).toHaveBeenCalledWith('u1', 'ig1', TREND, { made: true })
  })

  it('gives a carousel the topic as facts, without a news story to fetch', async () => {
    expect(await startTikTokCarouselAction(TREND)).toEqual({ href: '/buat?ide=i1' })
    expect(addBriefedIdea).toHaveBeenCalledWith('u1', 'ig1', card.title, 'ideas.tiktok.brief')
  })
})
