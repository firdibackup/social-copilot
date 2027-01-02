import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PICTURE_UNREADABLE } from './attachment-options'
import { type ContentJob, enqueueContentJob, failContentJob } from './content-jobs'
import type { ContentRequest } from './content-options'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), update: vi.fn(), addIdea: vi.fn(), chosen: null as string | null }))
vi.mock('./ideas', async (original) => ({ ...(await original<typeof import('./ideas')>()), addBriefedIdea: mocks.addIdea }))
// A brand without a choice follows the language of the app, as getContentLanguage does.
vi.mock('./brand', () => ({ getContentLanguage: async (_user: string, _account: string, display: string) => mocks.chosen ?? display }))
vi.mock('./supabase', () => ({ db: () => ({ rpc: mocks.rpc, from: () => ({ update: mocks.update }) }), unwrap: (result: { data: unknown }) => result.data }))
vi.mock('./storage-quota', () => ({ hasStorageRoom: async () => true, StorageFullError: class extends Error {} }))

const request: ContentRequest = {
  topic: 'Coffee', slides: 3, format: '4:5', referenceId: null, productGroupId: null,
  pillarId: null, includeLogo: false, density: 'seimbang', ideaId: null,
}

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: 'post-id' })
  mocks.chosen = null
})

describe('the brand\'s content language', () => {
  it('wins over the language the owner reads the app in, for the job and the request it keeps', async () => {
    mocks.chosen = 'mixed'
    await enqueueContentJob('owner', 'account', 'key', null, 'content', { request }, 'en')
    expect(mocks.rpc.mock.calls[0][1].p_payload).toMatchObject({ language: 'mixed', request: { language: 'mixed' } })
  })

  it('never replaces a language the job already carries', async () => {
    mocks.chosen = 'mixed'
    await enqueueContentJob('owner', 'account', 'key', null, 'content', { request, language: 'en' }, 'id')
    expect(mocks.rpc.mock.calls[0][1].p_payload.language).toBe('en')
  })
})

describe('durable generation language', () => {
  it('persists English at enqueue time and inside the auto request retained by finish_script_job', async () => {
    await enqueueContentJob('owner', 'account', 'key', 'idea', 'script', { auto: { request } }, 'en')
    const payload = mocks.rpc.mock.calls[0][1].p_payload
    expect(payload.language).toBe('en')
    expect(payload.auto.request.language).toBe('en')
    // The SQL transition copies auto.request and changes only its slide count.
    const transitioned = { request: { ...payload.auto.request, slides: 4 }, script: [], attachmentPath: null }
    expect(transitioned.request.language).toBe('en')
    expect(request).not.toHaveProperty('language')
  })

  it('persists English for direct content jobs from the explicit payload option', async () => {
    await enqueueContentJob('owner', 'account', 'key', null, 'content', { request, language: 'en' })
    expect(mocks.rpc.mock.calls[0][1].p_payload).toMatchObject({ language: 'en', request: { language: 'en' } })
  })

  it('defaults existing callers to Indonesian', async () => {
    await enqueueContentJob('owner', 'account', 'key', 'idea', 'script', {})
    expect(mocks.rpc.mock.calls[0][1].p_payload.language).toBe('id')
  })
})

describe('a carousel made in one go whose picture cannot be read', () => {
  const job: ContentJob = {
    post_id: 'post', user_id: 'owner', account_id: 'account', idea_id: null, kind: 'content', status: 'running', error: null, lease: 'lease',
    payload: { language: 'id', request: { ...request, topic: 'Pengumuman dari kertas ini' }, attachmentPath: 'owner/kertas.jpg', attachmentRole: 'read' },
  }
  beforeEach(() => {
    const done: Record<string, unknown> = { data: null }
    done.eq = () => done
    mocks.update.mockReset().mockReturnValue(done)
    mocks.addIdea.mockReset().mockResolvedValue('new-idea')
  })

  it('goes back to its topic with the picture beside it, as a script does', async () => {
    await failContentJob(job, PICTURE_UNREADABLE)
    expect(mocks.addIdea).toHaveBeenCalledWith('owner', 'account', 'Pengumuman dari kertas ini', '', null, { path: 'owner/kertas.jpg', role: 'read' })
    expect(mocks.update).toHaveBeenCalledWith({ status: 'failed', error: PICTURE_UNREADABLE, lease: null, kind: 'script', idea_id: 'new-idea', payload: { language: 'id', density: undefined } })
  })

  it('keeps the idea it already has, and any other failure stays as it was', async () => {
    await failContentJob({ ...job, idea_id: 'idea' }, PICTURE_UNREADABLE)
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ kind: 'script', idea_id: 'idea' })
    await failContentJob(job, 'AI gagal')
    expect(mocks.update.mock.calls[1][0]).toEqual({ status: 'failed', error: 'AI gagal', lease: null })
    expect(mocks.addIdea).not.toHaveBeenCalled()
  })
})
