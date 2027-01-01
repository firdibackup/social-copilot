import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentPeriod } from '@/lib/billing'
import { markTikTokSent, setTikTokPublishId, settleTikTok, type ClaimedTikTok } from '@/lib/post-tiktok'
import { getMediaPaths } from '@/lib/posts'
import { fetchTikTokCreator, fetchTikTokPostStatus, startTikTokPhotoPost, startTikTokVideoPost, TikTokApiError } from '@/lib/tiktok-api'
import { postContentProblem } from '@/lib/tiktok-content'
import { getTikTokAccessToken, markTikTokNeedsReconnect, mayPostToTikTok, TikTokReconnectError } from '@/lib/tiktok-connection'
import { getPostVideoPath } from '@/lib/video/reel-post'
import { processTikTokPost } from './tiktok-publish'

vi.mock('@/lib/billing', () => ({ getCurrentPeriod: vi.fn() }))
vi.mock('@/lib/post-tiktok', () => ({ markTikTokSent: vi.fn(), setTikTokPublishId: vi.fn(), settleTikTok: vi.fn() }))
vi.mock('@/lib/posts', () => ({ getMediaPaths: vi.fn() }))
vi.mock('@/lib/video/reel-post', () => ({ getPostVideoPath: vi.fn() }))
vi.mock('@/lib/tiktok-content', () => ({ postContentProblem: vi.fn() }))
vi.mock('@/lib/tiktok-media', () => ({ tiktokVideoUrl: (path: string) => `https://app/${path}`, tiktokPhotoUrls: (paths: string[]) => paths.map((path) => `https://app/${path}`) }))
vi.mock('@/lib/tiktok-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/tiktok-api')>()),
  fetchTikTokCreator: vi.fn(),
  fetchTikTokPostStatus: vi.fn(),
  startTikTokPhotoPost: vi.fn(),
  startTikTokVideoPost: vi.fn(),
}))
vi.mock('@/lib/tiktok-connection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/tiktok-connection')>()),
  getTikTokAccessToken: vi.fn(),
  markTikTokNeedsReconnect: vi.fn(),
  mayPostToTikTok: vi.fn(),
}))

const NOW = new Date('2027-01-12T12:00:00Z')
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000)
const refused = (code: string) => new TikTokApiError(code, code, 403)
const noAnswer = () => new TikTokApiError('TikTok tidak bisa dihubungi (TimeoutError)', null, 0)

const claimed = (overrides: Partial<ClaimedTikTok> = {}): ClaimedTikTok => ({
  postId: 'p1',
  userId: 'user-1',
  accountId: 'ig1',
  caption: 'Ngopi pagi',
  options: { title: 'Kopi Senja', caption: null, privacy: 'SELF_ONLY', allowComment: false, allowDuet: false, allowStitch: false, brandOrganic: false, brandContent: false, isAigc: true },
  dueAt: NOW,
  attemptCount: 1,
  wasSent: false,
  publishId: null,
  ...overrides,
})

const run = async (post = claimed()) => {
  await processTikTokPost(post, NOW, async () => {})
  return vi.mocked(settleTikTok).mock.calls.at(-1)![1]
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(mayPostToTikTok).mockResolvedValue(true)
  vi.mocked(getCurrentPeriod).mockResolvedValue({} as never)
  vi.mocked(postContentProblem).mockResolvedValue(null)
  vi.mocked(getTikTokAccessToken).mockResolvedValue('token')
  vi.mocked(getMediaPaths).mockResolvedValue(['a.jpg', 'b.jpg'])
  vi.mocked(fetchTikTokCreator).mockResolvedValue({
    nickname: 'Kopi Senja',
    username: 'kopisenja',
    privacyOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
    commentDisabled: false,
    duetDisabled: false,
    stitchDisabled: false,
    maxVideoSeconds: 600,
  })
  vi.mocked(getPostVideoPath).mockResolvedValue(null)
  vi.mocked(startTikTokPhotoPost).mockResolvedValue('pub-1')
  vi.mocked(startTikTokVideoPost).mockResolvedValue('pub-v')
  vi.mocked(fetchTikTokPostStatus).mockResolvedValue({ state: 'published', failReason: null, postId: '7300000000000000123' })
})

describe('processTikTokPost', () => {
  it.each([['logo', /Matikan Logo/], ['not_original', /konten asli/]] as const)('never sends what TikTok forbids: %s', async (problem, message) => {
    vi.mocked(postContentProblem).mockResolvedValue(problem)
    expect(await run()).toMatchObject({ status: 'failed', error: expect.stringMatching(message) })
    expect(startTikTokPhotoPost).not.toHaveBeenCalled()
  })

  it('posts the photos with the chosen options and stores the link', async () => {
    const result = await run()

    expect(startTikTokPhotoPost).toHaveBeenCalledWith('token', claimed().options, 'Ngopi pagi', ['https://app/a.jpg', 'https://app/b.jpg'])
    expect(setTikTokPublishId).toHaveBeenCalledWith('p1', 'pub-1')
    expect(result).toMatchObject({ status: 'published', permalink: 'https://www.tiktok.com/@kopisenja/photo/7300000000000000123' })
  })

  it('posts the video of a Reels post, not its cover', async () => {
    vi.mocked(getPostVideoPath).mockResolvedValue('u/r.mp4')
    const result = await run()

    expect(startTikTokVideoPost).toHaveBeenCalledWith('token', claimed().options, 'Ngopi pagi', 'https://app/u/r.mp4')
    expect(startTikTokPhotoPost).not.toHaveBeenCalled()
    expect(result).toMatchObject({ status: 'published', permalink: 'https://www.tiktok.com/@kopisenja/video/7300000000000000123' })
  })

  it('marks the post as sent before TikTok is asked', async () => {
    await run()

    expect(vi.mocked(markTikTokSent).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(startTikTokPhotoPost).mock.invocationCallOrder[0])
  })

  it('never sends again after an answer that got lost', async () => {
    vi.mocked(startTikTokPhotoPost).mockRejectedValue(noAnswer())
    expect(await run()).toMatchObject({ status: 'failed', clearSent: false, error: expect.stringContaining('mungkin sudah terkirim') })

    vi.mocked(startTikTokPhotoPost).mockClear()
    expect(await run(claimed({ attemptCount: 2, wasSent: true }))).toMatchObject({ status: 'failed', clearSent: false })
    expect(startTikTokPhotoPost).not.toHaveBeenCalled()
  })

  it('only asks about a post TikTok is still processing', async () => {
    vi.mocked(fetchTikTokPostStatus).mockResolvedValue({ state: 'processing', failReason: null, postId: null })
    expect(await run()).toMatchObject({ status: 'pending', clearSent: false })

    vi.mocked(startTikTokPhotoPost).mockClear()
    vi.mocked(fetchTikTokPostStatus).mockResolvedValue({ state: 'published', failReason: null, postId: null })
    expect(await run(claimed({ attemptCount: 2, wasSent: true, publishId: 'pub-1' }))).toMatchObject({ status: 'published', permalink: null })
    expect(startTikTokPhotoPost).not.toHaveBeenCalled()
  })

  it('tries again later when TikTok is busy', async () => {
    vi.mocked(startTikTokPhotoPost).mockRejectedValue(refused('rate_limit_exceeded'))

    expect(await run()).toMatchObject({ status: 'pending', clearSent: true, nextAttemptAt: expect.any(Date) })
  })

  it('stops at a refusal and says why', async () => {
    vi.mocked(startTikTokPhotoPost).mockRejectedValue(refused('unaudited_client_can_only_post_to_private_accounts'))

    expect(await run()).toMatchObject({ status: 'failed', clearSent: true, error: expect.stringContaining('harus privat') })
  })

  it('asks to log in again when the login is dead', async () => {
    vi.mocked(getTikTokAccessToken).mockRejectedValue(new TikTokReconnectError('x'))
    expect(await run()).toMatchObject({ status: 'failed', error: expect.stringContaining('disambungkan ulang') })

    vi.mocked(getTikTokAccessToken).mockResolvedValue('token')
    vi.mocked(startTikTokPhotoPost).mockRejectedValue(refused('access_token_invalid'))
    expect(await run()).toMatchObject({ status: 'failed', clearSent: true, error: expect.stringContaining('disambungkan ulang') })
    expect(markTikTokNeedsReconnect).toHaveBeenCalledWith('user-1')
  })

  it.each([
    ['the chosen privacy is gone', () => vi.mocked(fetchTikTokCreator).mockResolvedValue({ nickname: 'K', username: 'k', privacyOptions: ['PUBLIC_TO_EVERYONE'], commentDisabled: false, duetDisabled: false, stitchDisabled: false, maxVideoSeconds: 600 })],
    ['there is no photo', () => vi.mocked(getMediaPaths).mockResolvedValue([])],
    ['the plan ended', () => vi.mocked(getCurrentPeriod).mockResolvedValue(null)],
    ['TikTok is closed for the user', () => vi.mocked(mayPostToTikTok).mockResolvedValue(false)],
  ])('sends nothing when %s', async (_name, arrange) => {
    arrange()

    expect((await run()).status).toBe('failed')
    expect(startTikTokPhotoPost).not.toHaveBeenCalled()
  })

  it('does not post more than an hour late', async () => {
    expect(await run(claimed({ dueAt: minutesAgo(61) }))).toMatchObject({ status: 'failed', error: expect.stringContaining('60 menit') })
    expect(startTikTokPhotoPost).not.toHaveBeenCalled()
  })
})
