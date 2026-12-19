import { beforeEach, expect, it, vi } from 'vitest'
import { listRules } from './auto-dm'
import { runAutoDm } from './auto-dm-runner'
import { pollComments } from './comment-sync'
import { saveComments } from './comments'
import { delayCommentPoll, getPublishingAccount } from './connection'
import { InstagramApiError, listMediaComments, listRecentComments, type PostComment } from './instagram'

vi.mock('./analytics', () => ({ saveMediaBasics: vi.fn() }))
vi.mock('./auto-dm', () => ({ listRules: vi.fn() }))
vi.mock('./auto-dm-runner', () => ({ AUTO_DM_FRESH_MS: 600_000, runAutoDm: vi.fn() }))
vi.mock('./comments', () => ({ markReplies: vi.fn(), saveComments: vi.fn() }))
vi.mock('./connection', () => ({
  delayCommentPoll: vi.fn(),
  getPublishingAccount: vi.fn(),
  markNeedsReconnect: vi.fn(),
  NeedsReconnectError: class NeedsReconnectError extends Error {},
}))
vi.mock('./instagram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./instagram')>()),
  listMediaComments: vi.fn(),
  listRecentComments: vi.fn(),
}))

const comment = (id: string, mediaId: string, minutesAgo: number, fromId = '9012'): PostComment => ({
  id, mediaId, parentId: null, fromId, username: null, text: 'MAU', createdAt: new Date(Date.now() - minutesAgo * 60_000), isHidden: false,
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getPublishingAccount).mockResolvedValue({ accessToken: 'token', instagramUserId: '1784', username: 'toko' })
  vi.mocked(listRules).mockResolvedValue([{ mediaId: null }, { mediaId: '555' }, { mediaId: '111' }] as never)
})

it('offers Auto DM the fresh comments, also of an older post with its own rule', async () => {
  vi.mocked(listRecentComments).mockResolvedValue({
    mediaIds: ['555'],
    comments: [comment('baru', '555', 1), comment('lama', '555', 11), comment('sendiri', '555', 2, '1784')],
  })
  vi.mocked(listMediaComments).mockResolvedValue({ comments: [comment('post-lama', '111', 3)], isComplete: true })

  await pollComments('user-1')

  expect(listMediaComments).toHaveBeenCalledTimes(1)
  expect(saveComments).toHaveBeenCalledWith('user-1', '1784', expect.anything(), 'insert')
  const triggers = vi.mocked(runAutoDm).mock.calls[0][2]
  expect(triggers.map((trigger) => trigger.kind === 'comment' && [trigger.comment.id, trigger.comment.isFromOwner])).toEqual([
    ['post-lama', false],
    ['sendiri', true],
    ['baru', false],
  ])
})

it('waits longer before the next look when Instagram limits the calls', async () => {
  vi.mocked(listRecentComments).mockRejectedValue(new InstagramApiError('Terlalu banyak permintaan', 4, 400))

  await expect(pollComments('user-1')).rejects.toThrow('Terlalu banyak permintaan')

  expect(delayCommentPoll).toHaveBeenCalledWith('user-1', expect.objectContaining({ isRateLimited: true }))
  expect(runAutoDm).not.toHaveBeenCalled()
})
