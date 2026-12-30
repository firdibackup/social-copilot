import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getContentLanguage } from '@/lib/brand'
import { getTrendIdea } from '@/lib/trend-ideas'
import { canMakeReels } from '@/lib/video/access'
import { VideoError } from '@/lib/video/error'
import { enqueueVideoJob, openReelProject } from '@/lib/video/jobs'
import { createVideoProject, deleteVideoProject } from '@/lib/video/projects'
import { startTrendReelAction } from './actions'

vi.mock('next-intl/server', () => ({ getLocale: async () => 'id', getTranslations: async (space: string) => (key: string) => `${space}.${key}` }))
vi.mock('@/lib/auth', () => ({ currentPeriod: async () => ({}), currentUser: async () => ({}), isAdmin: () => true, requireAccount: vi.fn() }))
vi.mock('@/lib/ai', () => ({ AiLimitError: class extends Error {} }))
vi.mock('@/lib/content-ai', () => ({ IDEA_MAX_LENGTH: 200, writerCompletion: vi.fn() }))
vi.mock('@/lib/ideas', () => ({ addBriefedIdea: vi.fn() }))
vi.mock('@/lib/brand', () => ({ getContentLanguage: vi.fn(async () => 'id') }))
vi.mock('@/lib/trend-ideas', () => ({ getTrendIdea: vi.fn(async () => ({ id: TREND, title: 'Berita', summary: '', url: 'https://uji.test', source: 'Uji' })), isFreeTrendIdea: async () => true, markTrendUsed: vi.fn() }))
vi.mock('@/lib/video/access', () => ({ canMakeReels: vi.fn(async () => true) }))
vi.mock('@/lib/video/require-video', () => ({ requireVideo: async () => ({ userId: 'u1', accountId: 'ig1' }) }))
vi.mock('@/lib/video/requests', () => ({ assertReelAffordable: vi.fn() }))
vi.mock('@/lib/video/jobs', () => ({ enqueueVideoJob: vi.fn(), openReelProject: vi.fn() }))
vi.mock('@/lib/video/projects', () => ({ createVideoProject: vi.fn(async () => 'baru'), deleteVideoProject: vi.fn() }))

const TREND = '11111111-1111-4111-8111-111111111111'
beforeEach(() => vi.clearAllMocks())

describe('Jadikan Reels', () => {
  it('opens the Reels of this story that is still being made, instead of a second one', async () => {
    vi.mocked(openReelProject).mockResolvedValueOnce('pertama')
    expect(await startTrendReelAction(TREND)).toEqual({ href: '/video/pertama' })
    expect(createVideoProject).not.toHaveBeenCalled()
  })

  it('is refused here, not only hidden, to whom the switch does not name', async () => {
    vi.mocked(canMakeReels).mockResolvedValueOnce(false)
    expect(await startTrendReelAction(TREND)).toEqual({ error: 'video.errors.reels_closed' })
    expect(createVideoProject).not.toHaveBeenCalled()
  })

  it('is refused for a story of grief or crime before anything is made', async () => {
    vi.mocked(getTrendIdea).mockResolvedValueOnce({ id: TREND, title: 'Gudang di Bekasi terbakar', summary: '', url: 'https://uji.test', source: 'Uji' } as Awaited<ReturnType<typeof getTrendIdea>>)
    expect(await startTrendReelAction(TREND)).toEqual({ error: 'video.errors.story_sensitive' })
    expect([vi.mocked(createVideoProject).mock.calls, vi.mocked(enqueueVideoJob).mock.calls]).toEqual([[], []])
  })

  it('leaves nothing behind when another tab was first in the same moment', async () => {
    vi.mocked(openReelProject).mockResolvedValueOnce(null).mockResolvedValueOnce('pertama')
    vi.mocked(enqueueVideoJob).mockRejectedValueOnce(new VideoError('busy'))
    expect(await startTrendReelAction(TREND)).toEqual({ href: '/video/pertama' })
    expect(deleteVideoProject).toHaveBeenCalledWith(expect.anything(), 'baru')
  })

  it.each([['id', 'id-ID-ArdiNeural'], ['mixed', 'id-ID-ArdiNeural'], ['en', 'en-US-AndrewNeural']] as const)('has a %s reel read by %s when no voice is chosen', async (language, voice) => {
    vi.mocked(getContentLanguage).mockResolvedValueOnce(language)
    await startTrendReelAction(TREND)
    expect(enqueueVideoJob).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ payload: { trendId: TREND, language, voice, music: true, textStyle: 'tegas', length: 'ringkas' } }))
  })

  it('keeps the chosen text style, and takes the first one for a name it does not know', async () => {
    for (const [asked, kept] of [['kolase', 'kolase'], ['karaoke', 'tegas']]) {
      await startTrendReelAction(TREND, undefined, true, asked)
      expect(vi.mocked(enqueueVideoJob).mock.lastCall![1]).toMatchObject({ payload: { textStyle: kept } })
    }
  })
})
