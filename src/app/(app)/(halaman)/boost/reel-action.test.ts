import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VideoError } from '@/lib/video/error'
import { enqueueVideoJob, openReelProject } from '@/lib/video/jobs'
import { createVideoProject, deleteVideoProject } from '@/lib/video/projects'
import { startTrendReelAction } from './actions'

vi.mock('next-intl/server', () => ({ getLocale: async () => 'id', getTranslations: async (space: string) => (key: string) => `${space}.${key}` }))
vi.mock('@/lib/auth', () => ({ currentPeriod: async () => ({}), currentUser: async () => ({}), isAdmin: () => true, requireAccount: vi.fn() }))
vi.mock('@/lib/ai', () => ({ AiLimitError: class extends Error {} }))
vi.mock('@/lib/content-ai', () => ({ IDEA_MAX_LENGTH: 200 }))
vi.mock('@/lib/ideas', () => ({ addBriefedIdea: vi.fn() }))
vi.mock('@/lib/brand', () => ({ getContentLanguage: async () => 'id' }))
vi.mock('@/lib/trend-ideas', () => ({ getTrendIdea: async () => ({ id: TREND, title: 'Berita', url: 'https://uji.test', source: 'Uji' }), isFreeTrendIdea: async () => true, markTrendUsed: vi.fn() }))
vi.mock('@/lib/video/access', () => ({ requireVideo: async () => ({ userId: 'u1', accountId: 'ig1' }) }))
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

  it('leaves nothing behind when another tab was first in the same moment', async () => {
    vi.mocked(openReelProject).mockResolvedValueOnce(null).mockResolvedValueOnce('pertama')
    vi.mocked(enqueueVideoJob).mockRejectedValueOnce(new VideoError('busy'))
    expect(await startTrendReelAction(TREND)).toEqual({ href: '/video/pertama' })
    expect(deleteVideoProject).toHaveBeenCalledWith(expect.anything(), 'baru')
  })
})
