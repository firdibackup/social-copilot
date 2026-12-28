import { beforeEach, describe, expect, it, vi } from 'vitest'
import { signMediaUrls } from '@/lib/assets'
import { getCurrentPeriod } from '@/lib/billing'
import { getPublishingAccount, markNeedsReconnect, NeedsReconnectError } from '@/lib/connection'
import { returnFreePublish, takeFreePublish } from '@/lib/free-publish'
import { createContainer, getContainerStatus, getPermalink, InstagramApiError, publishContainer } from '@/lib/instagram'
import {
  finishAttempt,
  getMediaPaths,
  markFailed,
  markPublished,
  scheduleRetry,
  setContainerId,
  setPermalink,
  startAttempt,
  type ClaimedPost,
} from '@/lib/posts'
import { getPostVideoPath } from '@/lib/video/reel-post'
import { mayPublishReels } from '@/lib/video/reel-publish'
import { signVideoPaths } from '@/lib/video/storage'
import { processPost } from './publish'

vi.mock('@/lib/assets', () => ({ signMediaUrls: vi.fn() }))
vi.mock('@/lib/video/reel-post', () => ({ getPostVideoPath: vi.fn() }))
vi.mock('@/lib/video/reel-publish', () => ({ mayPublishReels: vi.fn() }))
vi.mock('@/lib/video/storage', () => ({ signVideoPaths: vi.fn() }))
vi.mock('@/lib/billing', () => ({ getCurrentPeriod: vi.fn() }))
vi.mock('@/lib/free-publish', () => ({ takeFreePublish: vi.fn(), returnFreePublish: vi.fn() }))
vi.mock('@/lib/connection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/connection')>()),
  getPublishingAccount: vi.fn(),
  markNeedsReconnect: vi.fn(),
}))
vi.mock('@/lib/instagram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/instagram')>()),
  createContainer: vi.fn(),
  getContainerStatus: vi.fn(),
  publishContainer: vi.fn(),
  getPermalink: vi.fn(),
}))
vi.mock('@/lib/posts', () => ({
  finishAttempt: vi.fn(),
  getMediaPaths: vi.fn(),
  markFailed: vi.fn(),
  markPublished: vi.fn(),
  scheduleRetry: vi.fn(),
  setContainerId: vi.fn(),
  setPermalink: vi.fn(),
  startAttempt: vi.fn(),
}))

const NOW = new Date('2026-10-14T12:00:00Z')
const minutesFromNow = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)

const post = (overrides: Partial<ClaimedPost> = {}): ClaimedPost => ({
  id: 'p1',
  userId: 'user-1',
  accountId: 'ig1',
  caption: 'Ngopi pagi #kopi',
  scheduledAt: NOW,
  attemptCount: 1,
  igContainerId: null,
  ...overrides,
})

const noWait = async () => {}
const network = () => new InstagramApiError('Instagram tidak bisa dihubungi (TimeoutError)', null, 0)
const rejected = () => new InstagramApiError('The aspect ratio is not supported.', 100, 400)

describe('processPost', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(startAttempt).mockResolvedValue(7)
    vi.mocked(getCurrentPeriod).mockResolvedValue({ start: NOW, end: minutesFromNow(60), activeUntil: minutesFromNow(60) })
    vi.mocked(getPublishingAccount).mockResolvedValue({ accessToken: 'token', instagramUserId: 'ig1', username: 'toko' })
    vi.mocked(getPostVideoPath).mockResolvedValue(null)
    vi.mocked(mayPublishReels).mockResolvedValue(true)
    vi.mocked(getMediaPaths).mockResolvedValue(['a.jpg'])
    vi.mocked(signMediaUrls).mockResolvedValue(['https://media.test/a.jpg?token=x'])
    vi.mocked(createContainer).mockResolvedValue('c1')
    vi.mocked(getContainerStatus).mockResolvedValue('FINISHED')
    vi.mocked(publishContainer).mockResolvedValue('m1')
    vi.mocked(getPermalink).mockResolvedValue('https://www.instagram.com/p/abc/')
  })

  it('publishes a single photo and saves the container before publishing', async () => {
    await processPost(post(), NOW, noWait)

    expect(createContainer).toHaveBeenCalledWith('token', 'ig1', {
      image_url: 'https://media.test/a.jpg?token=x',
      caption: 'Ngopi pagi #kopi',
    })
    expect(getPublishingAccount).toHaveBeenCalledWith('user-1')
    expect(setContainerId).toHaveBeenCalledWith('p1', 'c1')
    expect(vi.mocked(setContainerId).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(publishContainer).mock.invocationCallOrder[0],
    )
    expect(publishContainer).toHaveBeenCalledWith('token', 'ig1', 'c1')
    expect(markPublished).toHaveBeenCalledWith('p1', 'm1')
    expect(setPermalink).toHaveBeenCalledWith('p1', 'https://www.instagram.com/p/abc/')
    expect(finishAttempt).toHaveBeenCalledWith(7, 'published', null)
  })

  it('publishes several photos as a carousel in their saved order', async () => {
    vi.mocked(getMediaPaths).mockResolvedValue(['a.jpg', 'b.jpg'])
    vi.mocked(signMediaUrls).mockResolvedValue(['https://media.test/a', 'https://media.test/b'])
    vi.mocked(createContainer).mockImplementation(async (_token, _user, params) =>
      params.image_url === 'https://media.test/a' ? 'k1' : params.image_url === 'https://media.test/b' ? 'k2' : 'c1',
    )

    await processPost(post(), NOW, noWait)

    expect(createContainer).toHaveBeenCalledWith('token', 'ig1', { image_url: 'https://media.test/a', is_carousel_item: 'true' })
    expect(createContainer).toHaveBeenCalledWith('token', 'ig1', { image_url: 'https://media.test/b', is_carousel_item: 'true' })
    expect(createContainer).toHaveBeenLastCalledWith('token', 'ig1', {
      media_type: 'CAROUSEL',
      children: 'k1,k2',
      caption: 'Ngopi pagi #kopi',
    })
    expect(setContainerId).toHaveBeenCalledWith('p1', 'c1')
    expect(markPublished).toHaveBeenCalledWith('p1', 'm1')
  })

  it('marks a post published without publishing again when Instagram already has it', async () => {
    vi.mocked(getContainerStatus).mockResolvedValue('PUBLISHED')

    await processPost(post({ attemptCount: 2, igContainerId: 'c1' }), NOW, noWait)

    expect(getContainerStatus).toHaveBeenCalledWith('token', 'c1')
    expect(publishContainer).not.toHaveBeenCalled()
    expect(createContainer).not.toHaveBeenCalled()
    expect(markPublished).toHaveBeenCalledWith('p1', null)
    expect(finishAttempt).toHaveBeenCalledWith(7, 'published', null)
  })

  it('publishes a finished container from an earlier attempt without creating a new one', async () => {
    await processPost(post({ attemptCount: 2, igContainerId: 'c1' }), NOW, noWait)

    expect(createContainer).not.toHaveBeenCalled()
    expect(publishContainer).toHaveBeenCalledWith('token', 'ig1', 'c1')
  })

  it('replaces an expired container', async () => {
    vi.mocked(getContainerStatus).mockResolvedValueOnce('EXPIRED').mockResolvedValueOnce('FINISHED')
    vi.mocked(createContainer).mockResolvedValue('c2')

    await processPost(post({ attemptCount: 2, igContainerId: 'c1' }), NOW, noWait)

    expect(setContainerId).toHaveBeenNthCalledWith(1, 'p1', null)
    expect(setContainerId).toHaveBeenNthCalledWith(2, 'p1', 'c2')
    expect(publishContainer).toHaveBeenCalledWith('token', 'ig1', 'c2')
  })

  it('keeps the container and retries in a minute when publishing times out', async () => {
    vi.mocked(publishContainer).mockRejectedValue(network())

    await processPost(post(), NOW, noWait)

    expect(scheduleRetry).toHaveBeenCalledWith('p1', minutesFromNow(1), expect.stringContaining('TimeoutError'))
    expect(setContainerId).not.toHaveBeenCalledWith('p1', null)
    expect(markFailed).not.toHaveBeenCalled()
    expect(finishAttempt).toHaveBeenCalledWith(7, 'retry', expect.any(String))
  })

  it('waits longer after each failed attempt', async () => {
    vi.mocked(publishContainer).mockRejectedValue(network())

    await processPost(post({ attemptCount: 3, igContainerId: 'c1' }), NOW, noWait)

    expect(scheduleRetry).toHaveBeenCalledWith('p1', minutesFromNow(15), expect.any(String))
  })

  it('publishes in the same attempt once the container finishes processing', async () => {
    vi.mocked(getContainerStatus)
      .mockResolvedValueOnce('IN_PROGRESS')
      .mockResolvedValueOnce('IN_PROGRESS')
      .mockResolvedValueOnce('FINISHED')
    const wait = vi.fn(noWait)

    await processPost(post(), NOW, wait)

    expect(wait).toHaveBeenCalledTimes(2)
    expect(publishContainer).toHaveBeenCalledWith('token', 'ig1', 'c1')
    expect(scheduleRetry).not.toHaveBeenCalled()
  })

  it('retries in a minute while Instagram is still processing the container after the last check', async () => {
    vi.mocked(getContainerStatus).mockResolvedValue('IN_PROGRESS')

    await processPost(post(), NOW, noWait)

    expect(getContainerStatus).toHaveBeenCalledTimes(6)
    expect(publishContainer).not.toHaveBeenCalled()
    expect(scheduleRetry).toHaveBeenCalledWith('p1', minutesFromNow(1), expect.any(String))
  })

  it('creates carousel children one after another, so Instagram downloads one photo at a time', async () => {
    vi.mocked(getMediaPaths).mockResolvedValue(['a.jpg', 'b.jpg'])
    vi.mocked(signMediaUrls).mockResolvedValue(['https://media.test/a', 'https://media.test/b'])
    let inFlight = 0
    let most = 0
    vi.mocked(createContainer).mockImplementation(async (_token, _user, params) => {
      most = Math.max(most, ++inFlight)
      await new Promise((resolve) => setTimeout(resolve, 1))
      inFlight--
      return params.media_type === 'CAROUSEL' ? 'c1' : `k${params.image_url?.at(-1)}`
    })

    await processPost(post(), NOW, noWait)

    expect(most).toBe(1)
    expect(createContainer).toHaveBeenLastCalledWith('token', 'ig1', expect.objectContaining({ children: 'ka,kb' }))
  })

  it('gives up after the fifth attempt and keeps the container, since the outcome is unknown', async () => {
    vi.mocked(publishContainer).mockRejectedValue(network())

    await processPost(post({ attemptCount: 5, igContainerId: 'c1' }), NOW, noWait)

    expect(scheduleRetry).not.toHaveBeenCalled()
    expect(markFailed).toHaveBeenCalledWith('p1', expect.stringContaining('TimeoutError'), false)
    expect(finishAttempt).toHaveBeenCalledWith(7, 'failed', expect.any(String))
  })

  it('fails at once and clears the container when Instagram rejects the post', async () => {
    vi.mocked(publishContainer).mockRejectedValue(rejected())

    await processPost(post(), NOW, noWait)

    expect(scheduleRetry).not.toHaveBeenCalled()
    expect(markFailed).toHaveBeenCalledWith('p1', expect.stringContaining('aspect ratio'), true)
  })

  it('asks for a reconnect when the token is rejected', async () => {
    vi.mocked(createContainer).mockRejectedValue(new InstagramApiError('Invalid OAuth access token', 190, 400))

    await processPost(post(), NOW, noWait)

    expect(markNeedsReconnect).toHaveBeenCalledWith('user-1')
    expect(markFailed).toHaveBeenCalledWith('p1', expect.stringContaining('Sambungkan ulang'), false)
  })

  it('asks for a reconnect when Instagram is not connected', async () => {
    vi.mocked(getPublishingAccount).mockRejectedValue(new NeedsReconnectError('Instagram belum terhubung'))

    await processPost(post(), NOW, noWait)

    expect(createContainer).not.toHaveBeenCalled()
    expect(markFailed).toHaveBeenCalledWith('p1', expect.stringContaining('Sambungkan ulang'), false)
  })

  it('fails a post of another Instagram account without retry and without calling Instagram', async () => {
    await processPost(post({ accountId: 'ig-old', igContainerId: 'c0' }), NOW, noWait)

    expect(createContainer).not.toHaveBeenCalled()
    expect(getContainerStatus).not.toHaveBeenCalled()
    expect(scheduleRetry).not.toHaveBeenCalled()
    expect(markFailed).toHaveBeenCalledWith('p1', 'Akun Instagram berbeda', false)
  })

  it('publishes the post of a user without a plan on one of the free posts', async () => {
    vi.mocked(getCurrentPeriod).mockResolvedValue(null)
    vi.mocked(takeFreePublish).mockResolvedValue(true)

    await processPost(post(), NOW, noWait)

    expect(getCurrentPeriod).toHaveBeenCalledWith('user-1', NOW)
    expect(takeFreePublish).toHaveBeenCalledWith('user-1')
    expect(markPublished).toHaveBeenCalledWith('p1', 'm1')
    expect(returnFreePublish).not.toHaveBeenCalled()
  })

  it('fails the post once the free posts are used up, keeping its container for a retry after subscribing', async () => {
    vi.mocked(getCurrentPeriod).mockResolvedValue(null)
    vi.mocked(takeFreePublish).mockResolvedValue(false)

    await processPost(post({ igContainerId: 'c0' }), NOW, noWait)

    expect(publishContainer).not.toHaveBeenCalled()
    expect(markFailed).toHaveBeenCalledWith('p1', expect.stringContaining('3 posting otomatis gratis sudah terpakai'), false)
  })

  it('gives the free post back when the attempt fails, and counts it once a retry finds it published', async () => {
    vi.mocked(getCurrentPeriod).mockResolvedValue(null)
    vi.mocked(takeFreePublish).mockResolvedValue(true)
    vi.mocked(publishContainer).mockRejectedValueOnce(network())

    await processPost(post(), NOW, noWait)

    expect(returnFreePublish).toHaveBeenCalledWith('user-1')
    expect(scheduleRetry).toHaveBeenCalled()
    expect(takeFreePublish).toHaveBeenCalledTimes(1)

    vi.mocked(getContainerStatus).mockResolvedValue('PUBLISHED')
    await processPost(post({ igContainerId: 'c1', attemptCount: 2 }), NOW, noWait)

    expect(takeFreePublish).toHaveBeenCalledTimes(2)
    expect(markPublished).toHaveBeenCalledWith('p1', null)
    expect(publishContainer).toHaveBeenCalledTimes(1)
  })

  it('never touches the free posts of a paying user', async () => {
    await processPost(post(), NOW, noWait)

    expect(takeFreePublish).not.toHaveBeenCalled()
    expect(markPublished).toHaveBeenCalledWith('p1', 'm1')
  })

  it('skips a post more than an hour late on its first attempt', async () => {
    await processPost(post({ scheduledAt: minutesFromNow(-61) }), NOW, noWait)

    expect(createContainer).not.toHaveBeenCalled()
    expect(markFailed).toHaveBeenCalledWith('p1', expect.stringContaining('Terlewat'), false)
  })

  it('still publishes a retry whose original schedule is long past', async () => {
    await processPost(post({ scheduledAt: minutesFromNow(-90), attemptCount: 4 }), NOW, noWait)

    expect(markPublished).toHaveBeenCalledWith('p1', 'm1')
  })

  it('retries when the database fails mid-publish', async () => {
    vi.mocked(markPublished).mockRejectedValueOnce(new Error('Supabase: fetch failed'))

    await processPost(post(), NOW, noWait)

    expect(scheduleRetry).toHaveBeenCalledWith('p1', minutesFromNow(1), expect.any(String))
  })
})

describe('a Reel', () => {
  const waits: number[] = []
  const wait = async (ms: number) => { waits.push(ms) }
  beforeEach(() => {
    vi.resetAllMocks()
    waits.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(startAttempt).mockResolvedValue(7)
    vi.mocked(getCurrentPeriod).mockResolvedValue({ start: NOW, end: minutesFromNow(60), activeUntil: minutesFromNow(60) })
    vi.mocked(getPublishingAccount).mockResolvedValue({ accessToken: 'token', instagramUserId: 'ig1', username: 'toko' })
    vi.mocked(getPostVideoPath).mockResolvedValue('user-1/render/j1.mp4')
    vi.mocked(mayPublishReels).mockResolvedValue(true)
    vi.mocked(getMediaPaths).mockResolvedValue(['cover.jpg'])
    vi.mocked(signMediaUrls).mockResolvedValue(['https://media.test/cover'])
    vi.mocked(signVideoPaths).mockResolvedValue(new Map([['user-1/render/j1.mp4', 'https://media.test/video']]))
    vi.mocked(createContainer).mockResolvedValue('c1')
    vi.mocked(publishContainer).mockResolvedValue('m1')
    vi.mocked(getPermalink).mockResolvedValue('https://www.instagram.com/reel/abc/')
  })

  it('asks Instagram for nothing while the owner may not publish a Reels', async () => {
    vi.mocked(mayPublishReels).mockResolvedValue(false)
    await processPost(post(), NOW, wait)
    expect(markFailed).toHaveBeenLastCalledWith('p1', expect.stringContaining('belum dibuka'), false)
    expect(createContainer).not.toHaveBeenCalled()
    expect(publishContainer).not.toHaveBeenCalled()
  })

  it('sends the video with its cover, waits for Instagram, then publishes once', async () => {
    vi.mocked(getContainerStatus).mockResolvedValueOnce('IN_PROGRESS').mockResolvedValueOnce('IN_PROGRESS').mockResolvedValue('FINISHED')
    await processPost(post(), NOW, wait)
    expect(createContainer).toHaveBeenCalledExactlyOnceWith('token', 'ig1', {
      media_type: 'REELS', video_url: 'https://media.test/video', cover_url: 'https://media.test/cover', share_to_feed: 'true', caption: 'Ngopi pagi #kopi',
    })
    expect(waits).toEqual([5000, 5000])
    expect(publishContainer).toHaveBeenCalledExactlyOnceWith('token', 'ig1', 'c1')
    expect(markPublished).toHaveBeenCalledWith('p1', 'm1')
  })

  it('keeps the container of a slow video and goes on with it in the next attempt', async () => {
    vi.mocked(getContainerStatus).mockResolvedValue('IN_PROGRESS')
    await processPost(post(), NOW, wait)
    expect(waits).toHaveLength(11)
    expect(publishContainer).not.toHaveBeenCalled()
    expect(setContainerId).toHaveBeenCalledExactlyOnceWith('p1', 'c1')
    expect(scheduleRetry).toHaveBeenCalledWith('p1', minutesFromNow(1), 'Instagram masih memproses video.')

    vi.mocked(getContainerStatus).mockResolvedValue('FINISHED')
    await processPost(post({ attemptCount: 2, igContainerId: 'c1' }), NOW, wait)
    expect(createContainer).toHaveBeenCalledTimes(1)
    expect(publishContainer).toHaveBeenCalledExactlyOnceWith('token', 'ig1', 'c1')
  })

  it('never posts twice when an earlier attempt already went out', async () => {
    vi.mocked(getContainerStatus).mockResolvedValue('PUBLISHED')
    await processPost(post({ attemptCount: 2, igContainerId: 'c1' }), NOW, wait)
    expect(createContainer).not.toHaveBeenCalled()
    expect(publishContainer).not.toHaveBeenCalled()
    expect(markPublished).toHaveBeenCalledWith('p1', null)
  })

  it('fails with a clear message when Instagram refuses the video or its file is gone', async () => {
    vi.mocked(getContainerStatus).mockResolvedValue('ERROR')
    await processPost(post(), NOW, wait)
    expect(markFailed).toHaveBeenLastCalledWith('p1', 'Instagram gagal memproses video (ERROR).', true)
    vi.mocked(signVideoPaths).mockResolvedValue(new Map())
    await processPost(post(), NOW, wait)
    expect(markFailed).toHaveBeenLastCalledWith('p1', expect.stringContaining('File video sudah tidak ada'), false)
    expect(publishContainer).not.toHaveBeenCalled()
  })
})
