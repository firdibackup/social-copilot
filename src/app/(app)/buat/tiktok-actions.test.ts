import { beforeEach, describe, expect, it, vi } from 'vitest'
import { removePostTikTok, savePostTikTok } from '@/lib/post-tiktok'
import { getPost, type Post } from '@/lib/posts'
import { hasSlidesInProgress } from '@/lib/slides'
import { fetchTikTokCreator, TikTokApiError } from '@/lib/tiktok-api'
import { postContentProblem, projectContentProblem } from '@/lib/tiktok-content'
import { getTikTokAccessToken, markTikTokNeedsReconnect, mayPostToTikTok, TikTokReconnectError } from '@/lib/tiktok-connection'
import { loadTikTokCreatorAction, removeTikTokAction, saveTikTokAction } from './tiktok-actions'

vi.mock('next/cache', () => ({ refresh: vi.fn() }))
vi.mock('@/lib/auth', () => ({ requireAccount: vi.fn(async () => ({ userId: 'user-1', accountId: 'ig-1' })) }))
vi.mock('@/lib/posts', () => ({ getPost: vi.fn() }))
vi.mock('@/lib/slides', () => ({ hasSlidesInProgress: vi.fn() }))
vi.mock('@/lib/post-tiktok', () => ({ savePostTikTok: vi.fn(), removePostTikTok: vi.fn() }))
vi.mock('@/lib/tiktok-content', () => ({ postContentProblem: vi.fn(async () => null), projectContentProblem: vi.fn(async () => null) }))
vi.mock('@/lib/tiktok-api', async (original) => ({ ...(await original<typeof import('@/lib/tiktok-api')>()), fetchTikTokCreator: vi.fn() }))
vi.mock('@/lib/tiktok-connection', async (original) => ({
  ...(await original<typeof import('@/lib/tiktok-connection')>()),
  mayPostToTikTok: vi.fn(),
  getTikTokAccessToken: vi.fn(),
  markTikTokNeedsReconnect: vi.fn(),
}))

const ID = '3f2b8a52-8f0e-4b7b-9a55-0d6c1c9a7e11'
const OPTIONS = { title: ' Kopi Senja ', caption: null, privacy: 'SELF_ONLY', allowComment: false, allowDuet: false, allowStitch: false, brandOrganic: false, brandContent: false, isAigc: true }
const CREATOR = { nickname: 'Kopi Senja', username: 'kopisenja', privacyOptions: ['SELF_ONLY' as const], commentDisabled: false, duetDisabled: false, stitchDisabled: false, maxVideoSeconds: 600 }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(mayPostToTikTok).mockResolvedValue(true)
  vi.mocked(getPost).mockResolvedValue({ status: 'draft' } as Post)
  vi.mocked(hasSlidesInProgress).mockResolvedValue(false)
  vi.mocked(savePostTikTok).mockResolvedValue(null)
  vi.mocked(getTikTokAccessToken).mockResolvedValue('token')
})

describe('saveTikTokAction', () => {
  it('stores the choices for the schedule with a trimmed title', async () => {
    await expect(saveTikTokAction(ID, OPTIONS, false)).resolves.toBeNull()
    expect(getPost).toHaveBeenCalledWith('user-1', ID, 'ig-1')
    expect(savePostTikTok).toHaveBeenCalledWith('user-1', ID, { ...OPTIONS, title: 'Kopi Senja' }, false)
  })

  it('refuses choices TikTok would refuse, and anything that is not a choice', async () => {
    await expect(saveTikTokAction(ID, { ...OPTIONS, privacy: '' }, false)).resolves.toBe('Pilih siapa yang bisa melihat post di TikTok.')
    await expect(saveTikTokAction(ID, { ...OPTIONS, brandContent: true }, false)).resolves.toBe('Konten bermerek tidak bisa diatur hanya untuk saya.')
    await expect(saveTikTokAction(ID, { ...OPTIONS, allowComment: 'ya' }, false)).resolves.toBe('Permintaan tidak valid.')
    await expect(saveTikTokAction('bukan-id', OPTIONS, false)).resolves.toBe('Permintaan tidak valid.')
    expect(savePostTikTok).not.toHaveBeenCalled()
  })

  it('refuses who may not use TikTok yet, and a post of another account', async () => {
    vi.mocked(mayPostToTikTok).mockResolvedValueOnce(false)
    await expect(saveTikTokAction(ID, OPTIONS, false)).resolves.toBe('Posting ke TikTok belum tersedia di akunmu.')
    vi.mocked(getPost).mockResolvedValueOnce(null)
    await expect(saveTikTokAction(ID, OPTIONS, false)).resolves.toBe('Post tidak ditemukan.')
    expect(savePostTikTok).not.toHaveBeenCalled()
  })

  it('never leaves a published post waiting for a schedule that has passed', async () => {
    vi.mocked(getPost).mockResolvedValue({ status: 'published' } as Post)
    await expect(saveTikTokAction(ID, OPTIONS, false)).resolves.toMatch(/baru saja terbit/)
    expect(savePostTikTok).not.toHaveBeenCalled()
    await expect(saveTikTokAction(ID, OPTIONS, true)).resolves.toBeNull()
    expect(savePostTikTok).toHaveBeenCalledWith('user-1', ID, expect.anything(), true)
  })

  it('refuses a stamped logo and film of another platform', async () => {
    vi.mocked(postContentProblem).mockResolvedValueOnce('logo').mockResolvedValueOnce('not_original')
    await expect(saveTikTokAction(ID, OPTIONS, false)).resolves.toMatch(/Logo/)
    await expect(saveTikTokAction(ID, OPTIONS, false)).resolves.toMatch(/konten asli/)
    expect(savePostTikTok).not.toHaveBeenCalled()
  })

  it('says why the database refused', async () => {
    vi.mocked(savePostTikTok).mockResolvedValue('tiktok_locked')
    await expect(saveTikTokAction(ID, OPTIONS, false)).resolves.toBe('Post ini sudah atau sedang terbit di TikTok.')
  })
})

describe('removeTikTokAction', () => {
  it('reports a post TikTok already has', async () => {
    vi.mocked(removePostTikTok).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await expect(removeTikTokAction(ID)).resolves.toBeNull()
    await expect(removeTikTokAction(ID)).resolves.toBe('Post ini sudah atau sedang terbit di TikTok.')
  })
})

describe('loadTikTokCreatorAction', () => {
  it('returns what the account allows', async () => {
    vi.mocked(fetchTikTokCreator).mockResolvedValue(CREATOR)
    await expect(loadTikTokCreatorAction({ postId: ID })).resolves.toEqual({ creator: CREATOR })
  })

  it('stops when the account cannot post now', async () => {
    vi.mocked(fetchTikTokCreator).mockResolvedValue({ ...CREATOR, privacyOptions: [] })
    await expect(loadTikTokCreatorAction({ postId: ID })).resolves.toEqual({ error: expect.stringContaining('belum bisa memposting') })
  })

  it('asks to reconnect when TikTok no longer accepts the login', async () => {
    vi.mocked(getTikTokAccessToken).mockRejectedValueOnce(new TikTokReconnectError())
    await expect(loadTikTokCreatorAction({ postId: ID })).resolves.toEqual({ error: expect.stringContaining('Hubungkan ulang') })
    vi.mocked(fetchTikTokCreator).mockRejectedValue(new TikTokApiError('ditolak', 'access_token_invalid', 401))
    await expect(loadTikTokCreatorAction({ postId: ID })).resolves.toEqual({ error: expect.stringContaining('Hubungkan ulang') })
    expect(markTikTokNeedsReconnect).toHaveBeenCalledWith('user-1')
  })
})

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => {
    const { createTranslator } = await import('next-intl')
    const { default: editor } = await import('../../../../messages/id/editor.json')
    return createTranslator({ locale: 'id', messages: { editor }, namespace: namespace as 'editor' })
  },
}))

describe('loadTikTokCreatorAction on what TikTok does not take', () => {
  it('says so before the account is read, for a post and for a video without one', async () => {
    vi.mocked(postContentProblem).mockResolvedValueOnce('logo')
    await expect(loadTikTokCreatorAction({ postId: ID })).resolves.toEqual({ error: expect.stringMatching(/Logo/) })
    vi.mocked(projectContentProblem).mockResolvedValueOnce('not_original')
    await expect(loadTikTokCreatorAction({ projectId: ID })).resolves.toEqual({ error: expect.stringMatching(/konten asli/) })
    expect(projectContentProblem).toHaveBeenCalledWith('user-1', ID)
    expect(fetchTikTokCreator).not.toHaveBeenCalled()
  })
})
