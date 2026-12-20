import { beforeEach, describe, expect, it, vi } from 'vitest'
import { refresh } from 'next/cache'
import { AiLimitError, TrialLimitError } from '@/lib/ai'
import { trialLimitMessage } from '@/lib/billing-options'
import { getContentJob } from '@/lib/content-jobs'
import { getPost, saveCaption, savePost } from '@/lib/posts'
import { assertSlideEditAffordable, enqueueSlideEdit, retrySlideEdit, SlideEditError } from '@/lib/slide-edit-jobs'
import { hasStorageRoom } from '@/lib/storage-quota'
import { storageFullMessage } from '@/lib/storage-quota-options'
import { editSlideAction, retrySlideEditAction, saveContentAction } from './content-actions'

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { idMessages } = await import('@/i18n/messages')
  return {
    getLocale: async () => 'id',
    getTranslations: async (namespace: 'editor.contentActions') => createTranslator({ locale: 'id', messages: idMessages, namespace }),
  }
})
vi.mock('next/cache', () => ({ refresh: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('@/lib/auth', () => ({ requireAccount: vi.fn(async () => ({ userId: 'user-1', accountId: 'ig-1' })) }))
vi.mock('@/lib/brand', async (original) => ({ ...(await original<typeof import('@/lib/brand')>()), getContentLanguage: vi.fn(async () => 'mixed') }))
vi.mock('@/lib/content-jobs', () => ({ getContentJob: vi.fn() }))
vi.mock('@/lib/slides', () => ({ hasSlidesInProgress: vi.fn(async () => false) }))
vi.mock('@/lib/posts', async (original) => ({
  ...(await original<typeof import('@/lib/posts')>()), getPost: vi.fn(), savePost: vi.fn(), saveCaption: vi.fn(),
}))
vi.mock('@/lib/storage-quota', async (original) => ({ ...(await original<typeof import('@/lib/storage-quota')>()), hasStorageRoom: vi.fn() }))
vi.mock('@/lib/slide-edit-jobs', async (original) => ({
  ...(await original<typeof import('@/lib/slide-edit-jobs')>()),
  assertSlideEditAffordable: vi.fn(), enqueueSlideEdit: vi.fn(), retrySlideEdit: vi.fn(), dismissSlideEdit: vi.fn(),
}))

const ID = '11111111-1111-4111-8111-111111111111'
const input = { postId: ID, assetId: ID, operationId: ID, instruction: 'Ganti warna', attachment: null }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(hasStorageRoom).mockResolvedValue(true)
  vi.mocked(assertSlideEditAffordable).mockReset().mockResolvedValue()
  vi.mocked(enqueueSlideEdit).mockReset().mockResolvedValue('queued')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('editSlideAction', () => {
  it('only queues the revision, in the language of the content, and answers the same for a click sent twice', async () => {
    await expect(editSlideAction(input)).resolves.toBeNull()
    expect(enqueueSlideEdit).toHaveBeenCalledExactlyOnceWith('user-1', 'ig-1',
      { id: ID, postId: ID, assetId: ID, instruction: 'Ganti warna', attachment: null, language: 'mixed' })
    vi.mocked(enqueueSlideEdit).mockResolvedValue('repeat')
    await expect(editSlideAction(input)).resolves.toBeNull()
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('refuses ids it did not give out', async () => {
    for (const key of ['postId', 'assetId', 'operationId']) await expect(editSlideAction({ ...input, [key]: 'x' })).resolves.toEqual(expect.any(String))
    expect(enqueueSlideEdit).not.toHaveBeenCalled()
  })

  it('says why nothing was queued, in the words the upgrade and storage dialogs open on', async () => {
    vi.mocked(assertSlideEditAffordable).mockRejectedValueOnce(new TrialLimitError())
    await expect(editSlideAction(input)).resolves.toBe(trialLimitMessage('id'))
    vi.mocked(assertSlideEditAffordable).mockRejectedValueOnce(new AiLimitError('Kuota habis.'))
    await expect(editSlideAction(input)).resolves.toBe('Kuota habis.')
    vi.mocked(hasStorageRoom).mockResolvedValueOnce(false)
    await expect(editSlideAction(input)).resolves.toBe(storageFullMessage('id'))
    expect(enqueueSlideEdit).not.toHaveBeenCalled()

    vi.mocked(enqueueSlideEdit).mockResolvedValueOnce('busy')
    await expect(editSlideAction(input)).resolves.toContain('masih direvisi')
    vi.mocked(enqueueSlideEdit).mockRejectedValueOnce(new SlideEditError('locked'))
    await expect(editSlideAction(input)).resolves.toContain('diterbitkan')
    vi.mocked(enqueueSlideEdit).mockRejectedValueOnce(new Error('Supabase: down'))
    await expect(editSlideAction(input)).resolves.toContain('gangguan di server kami')
    expect(refresh).not.toHaveBeenCalled()
  })

  it('checks the quota again for Coba lagi', async () => {
    vi.mocked(assertSlideEditAffordable).mockRejectedValueOnce(new TrialLimitError())
    await expect(retrySlideEditAction(ID)).resolves.toBe(trialLimitMessage('id'))
    expect(retrySlideEdit).not.toHaveBeenCalled()
    await expect(retrySlideEditAction(ID)).resolves.toBeNull()
    expect(retrySlideEdit).toHaveBeenCalledWith('user-1', 'ig-1', ID)
  })
})

describe('saveContentAction', () => {
  beforeEach(() => {
    vi.mocked(getContentJob).mockResolvedValue(null)
    vi.mocked(getPost).mockResolvedValue({ id: ID, status: 'draft', isLocked: false } as never)
  })

  it('saves a caption without touching the photos, so a revision landing meanwhile stays', async () => {
    vi.mocked(saveCaption).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await expect(saveContentAction({ postId: ID, caption: 'Baru' })).resolves.toEqual({ postId: ID })
    await expect(saveContentAction({ postId: ID, caption: 'Baru' })).resolves.toEqual({ error: expect.stringContaining('diterbitkan') })
    expect(savePost).not.toHaveBeenCalled()
  })

  it('still saves the photo list when the owner changed it', async () => {
    await saveContentAction({ postId: ID, caption: 'Baru', assetIds: [ID] })
    expect(savePost).toHaveBeenCalledWith('user-1', expect.objectContaining({ assetIds: [ID] }), 'id')
  })
})
