import { beforeEach, describe, expect, it, vi } from 'vitest'
import { scheduleProblem } from './publish-checks'
import { listThreadItems } from './post-threads'
import { getThreadsConnection } from './threads-connection'
import { isReelHeld } from './video/reel-publish'

vi.mock('./post-threads', () => ({ listThreadItems: vi.fn() }))
vi.mock('./video/reel-publish', () => ({ isReelHeld: vi.fn(async () => false) }))
vi.mock('./threads-connection', () => ({ getThreadsConnection: vi.fn() }))

beforeEach(() => {
  vi.mocked(listThreadItems).mockResolvedValue([])
  vi.mocked(getThreadsConnection).mockResolvedValue({ status: 'active' } as never)
})

describe('scheduleProblem locale', () => {
  it('forwards English to Threads validation', async () => {
    const target = { postId: 'post-1', instagram: false, threads: true, caption: '', assetIds: [] }
    expect(await scheduleProblem('user-1', 'account-1', target, 'en')).toBe('Threads post #1 is empty: add text or a photo.')
    expect(await scheduleProblem('user-1', 'account-1', target)).toBe('Post Threads #1 kosong: isi teks atau tambahkan foto.')
  })
})

describe('scheduleProblem for a Reels', () => {
  it('refuses it on Instagram while its owner may not publish one', async () => {
    const target = { postId: 'post-1', instagram: true, threads: false, caption: '', assetIds: ['cover'] }
    expect(await scheduleProblem('user-1', 'account-1', target)).toBeNull()
    vi.mocked(isReelHeld).mockResolvedValue(true)
    expect(await scheduleProblem('user-1', 'account-1', target)).toContain('belum dibuka untuk akunmu')
    expect(await scheduleProblem('user-1', 'account-1', { ...target, instagram: false })).toBeNull()
  })
})
