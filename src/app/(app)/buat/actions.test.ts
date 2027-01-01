import { beforeEach, describe, expect, it, vi } from 'vitest'
import { freePublishProblem } from '@/lib/free-publish'
import { getPostTargets } from '@/lib/post-threads'
import { deletePost, getPost, PostLockedError, savePost } from '@/lib/posts'
import { scheduleProblem } from '@/lib/publish-checks'
import { hasSlidesInProgress, listUnfinishedSlides } from '@/lib/slides'
import { deletePostNowAction, savePostAction } from './actions'
import { revalidatePath } from 'next/cache'

vi.mock('@/lib/auth', () => ({ requireAccount: vi.fn(async () => ({ userId: USER, accountId: 'ig-1' })) }))
vi.mock('@/lib/posts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/posts')>()),
  savePost: vi.fn(),
  getPost: vi.fn(),
  deletePost: vi.fn(),
}))
vi.mock('@/lib/post-threads', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/post-threads')>()),
  getPostTargets: vi.fn(),
}))
vi.mock('@/lib/publish-checks', () => ({ scheduleProblem: vi.fn() }))
vi.mock('@/lib/free-publish', () => ({ freePublishProblem: vi.fn() }))
vi.mock('@/lib/slides', () => ({ hasSlidesInProgress: vi.fn(), listUnfinishedSlides: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`)
  }),
}))

const USER = 'user-1'
const PHOTO = '00000000-0000-4000-8000-000000000001'
const POST_ID = '11111111-1111-4111-8111-000000000001'

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    for (const item of [value].flat()) data.append(key, item)
  }
  return data
}

const submit = (fields: Record<string, string | string[]>) => savePostAction({ error: null }, form(fields))

describe('deletePostNowAction', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getPost).mockResolvedValue({ id: POST_ID, threads: null } as never)
    vi.mocked(deletePost).mockResolvedValue(true)
  })

  it('rejects invalid ids before reading a post', async () => {
    expect(await deletePostNowAction('bad')).toBe('Post tidak ditemukan.')
    expect(getPost).not.toHaveBeenCalled()
  })

  it('keeps a post while Threads is publishing', async () => {
    vi.mocked(getPost).mockResolvedValue({ id: POST_ID, threads: { status: 'publishing' } } as never)
    expect(await deletePostNowAction(POST_ID)).toContain('gagal dihapus')
    expect(deletePost).not.toHaveBeenCalled()
  })

  it('deletes and revalidates after success', async () => {
    expect(await deletePostNowAction(POST_ID)).toBeNull()
    expect(deletePost).toHaveBeenCalledWith(USER, POST_ID)
    expect(revalidatePath).toHaveBeenCalledWith('/buat', 'layout')
  })
})

describe('savePostAction', () => {
  beforeEach(() => {
    vi.mocked(savePost).mockReset().mockResolvedValue(POST_ID)
    vi.mocked(hasSlidesInProgress).mockReset().mockResolvedValue(false)
    vi.mocked(listUnfinishedSlides).mockReset().mockResolvedValue([])
    vi.mocked(getPostTargets).mockReset().mockResolvedValue({ instagram: true, threads: false, story: false })
    vi.mocked(scheduleProblem).mockReset().mockResolvedValue(null)
    vi.mocked(freePublishProblem).mockReset().mockResolvedValue(null)
    vi.useFakeTimers({ now: new Date('2026-10-14T05:00:00Z'), toFake: ['Date'] })
  })

  it('schedules a post for Threads only without photos, after checking Threads', async () => {
    vi.mocked(getPostTargets).mockResolvedValue({ instagram: false, threads: true, story: false })

    await expect(submit({ intent: 'schedule', id: POST_ID, caption: '', scheduledAt: '2026-10-14T19:00' })).rejects.toThrow(
      'REDIRECT',
    )
    expect(scheduleProblem).toHaveBeenCalledWith(USER, 'ig-1', {
      postId: POST_ID,
      instagram: false,
      threads: true,
      caption: '',
      assetIds: [],
    }, 'id')
    expect(savePost).toHaveBeenCalledWith(USER, expect.objectContaining({ status: 'scheduled', assetIds: [] }), 'id')
  })

  it('does not schedule a carousel with a slide that has no image yet', async () => {
    vi.mocked(listUnfinishedSlides).mockResolvedValue([{ id: 'slide-2' }] as never)

    const fields = { id: POST_ID, assetId: PHOTO, scheduledAt: '2026-10-14T19:00' }
    expect((await submit({ ...fields, intent: 'schedule' })).error).toContain('belum')
    expect(savePost).not.toHaveBeenCalled()
  })

  it('refuses to schedule what Threads would not take', async () => {
    vi.mocked(getPostTargets).mockResolvedValue({ instagram: true, threads: true, story: false })
    vi.mocked(scheduleProblem).mockResolvedValue('Hubungkan Threads dulu.')

    const state = await submit({ intent: 'schedule', id: POST_ID, assetId: PHOTO, scheduledAt: '2026-10-14T19:00' })
    expect(state.error).toBe('Hubungkan Threads dulu.')
    expect(savePost).not.toHaveBeenCalled()
  })

  it('refuses to schedule a post on the free plan once its automatic posts are used up', async () => {
    vi.mocked(freePublishProblem).mockResolvedValue('Jatah gratis kamu sudah habis. Berlangganan untuk lanjut.')

    const state = await submit({ intent: 'schedule', id: POST_ID, assetId: PHOTO, scheduledAt: '2026-10-14T19:00' })
    expect(state.error).toBe('Jatah gratis kamu sudah habis. Berlangganan untuk lanjut.')
    expect(freePublishProblem).toHaveBeenCalledWith(USER, POST_ID, 'id')
    expect(savePost).not.toHaveBeenCalled()
  })

  it('saves a draft without checking Threads', async () => {
    vi.mocked(getPostTargets).mockResolvedValue({ instagram: true, threads: true, story: false })

    await expect(submit({ intent: 'draft', id: POST_ID })).rejects.toThrow('REDIRECT')
    expect(scheduleProblem).not.toHaveBeenCalled()
  })

  it('saves an empty draft', async () => {
    await expect(submit({ intent: 'draft', caption: '' })).rejects.toThrow(`REDIRECT /buat?id=${POST_ID}&ok=draft`)
    expect(savePost).toHaveBeenCalledWith(USER, { id: null, caption: '', status: 'draft', scheduledAt: null, assetIds: [] }, 'id')
    expect(revalidatePath).toHaveBeenCalledWith('/buat', 'layout')
  })

  it('schedules in WIB', async () => {
    await expect(
      submit({ intent: 'schedule', caption: 'Halo', assetId: PHOTO, scheduledAt: '2026-10-14T19:00' }),
    ).rejects.toThrow('REDIRECT')
    expect(savePost).toHaveBeenCalledWith(
      USER,
      expect.objectContaining({ status: 'scheduled', scheduledAt: new Date('2026-10-14T12:00:00Z'), assetIds: [PHOTO] }),
      'id',
    )
  })

  it('publishes now at the current time', async () => {
    await expect(submit({ intent: 'now', caption: 'Halo', assetId: PHOTO })).rejects.toThrow('ok=now')
    expect(savePost).toHaveBeenCalledWith(USER, expect.objectContaining({ scheduledAt: new Date('2026-10-14T05:00:00Z') }), 'id')
  })

  it('refuses to schedule without photos', async () => {
    const state = await submit({ intent: 'schedule', caption: 'Halo', scheduledAt: '2026-10-14T19:00' })
    expect(state.error).toContain('minimal 1 foto')
    expect(savePost).not.toHaveBeenCalled()
  })

  it('refuses a schedule in the past', async () => {
    const state = await submit({ intent: 'schedule', assetId: PHOTO, scheduledAt: '2026-10-14T11:00' })
    expect(state.error).toContain('sudah lewat')
  })

  it('refuses a schedule without a date', async () => {
    const state = await submit({ intent: 'schedule', assetId: PHOTO, scheduledAt: '' })
    expect(state.error).toContain('Isi tanggal')
  })

  it('counts CRLF newlines once, as Instagram does', async () => {
    const caption = `${'a'.repeat(1099)}\r\n${'b'.repeat(1100)}`
    await expect(submit({ intent: 'draft', caption })).rejects.toThrow('REDIRECT')
    expect(vi.mocked(savePost).mock.calls[0][1].caption).toHaveLength(2200)
  })

  it('ignores ids that are not uuids', async () => {
    await expect(submit({ intent: 'draft', id: "1' or '1'='1", assetId: ['nope', PHOTO] })).rejects.toThrow('REDIRECT')
    expect(savePost).toHaveBeenCalledWith(USER, expect.objectContaining({ id: null, assetIds: [PHOTO] }), 'id')
  })

  it('explains a locked post', async () => {
    vi.mocked(savePost).mockRejectedValue(new PostLockedError('Post sedang atau mungkin sudah diterbitkan'))
    const state = await submit({ intent: 'draft', id: POST_ID })
    expect(state.error).toContain('sudah diterbitkan')
  })

  it('waits while AI slides are still being made, so their photos are not dropped', async () => {
    vi.mocked(hasSlidesInProgress).mockResolvedValue(true)
    const state = await submit({ intent: 'schedule', id: POST_ID, assetId: PHOTO, scheduledAt: '2026-10-14T19:00' })
    expect(state.error).toContain('Tunggu semua slide')
    expect(savePost).not.toHaveBeenCalled()
  })

  it('does not ask about slides for a new post', async () => {
    await expect(submit({ intent: 'draft', caption: 'Halo' })).rejects.toThrow('REDIRECT')
    expect(hasSlidesInProgress).not.toHaveBeenCalled()
  })
})

vi.mock('next-intl/server', () => ({
  getLocale: async () => 'id',
  getTranslations: async (namespace: string) => {
    const { createTranslator } = await import('next-intl')
    const { default: editor } = await import('../../../../messages/id/editor.json')
    return createTranslator({ locale: 'id', messages: { editor }, namespace: namespace as 'editor' })
  },
}))
