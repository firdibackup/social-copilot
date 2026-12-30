import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PUT } from '@/app/api/video/projects/[id]/route'
import { POST as retry } from '@/app/api/video/jobs/[id]/route'
import { POST as upload } from '@/app/api/video/media/route'
import { TrialLimitError } from '../ai'
import { hasStorageRoom } from '../storage-quota'
import { canMakeReels } from './access'
import { requireVideo } from './require-video'
import { emptyDoc, newClip } from './defaults'
import { enqueueVideoJob, getVideoJob, retryVideoJob } from './jobs'
import { exportTerms } from './export-terms'
import { createVideoAsset, startVideoUpload } from './media'
import { loadVideoProject, saveVideoProject } from './projects'
import { parseHit, requestImport, requestReelPost, requestRender, requestVoice } from './requests'
import { saveReelPost } from './reel-post'

vi.mock('./access', () => ({ canMakeReels: vi.fn(async () => true) }))
vi.mock('./require-video', () => ({ requireVideo: vi.fn(async () => scope) }))
vi.mock('./jobs', () => ({ dailyLimit: (_kind: string, limit: number) => limit, enqueueVideoJob: vi.fn(async () => 'job'), getVideoJob: vi.fn(), retryVideoJob: vi.fn(), cancelVideoJob: vi.fn() }))
vi.mock('./media', () => ({ createVideoAsset: vi.fn(async () => 'aset'), startVideoUpload: vi.fn(async () => ({ id: 'aset', uploadUrl: 'https://uji.test' })), listVideoMedia: vi.fn(), videoMediaByIds: vi.fn() }))
vi.mock('./projects', () => ({ loadVideoProject: vi.fn(), saveVideoProject: vi.fn(), updateVideoProject: vi.fn(), deleteVideoProject: vi.fn(), getVideoProject: vi.fn(), cleanTitle: String }))
vi.mock('./export-terms', async (original) => ({ ...await original<typeof import('./export-terms')>(), exportTerms: vi.fn(async () => ({ charge: 'paid', cost: 20, left: 40, until: null, perDay: 5, full: false, trial: null })) }))
vi.mock('./reel-publish', () => ({ mayPublishReels: vi.fn(async () => true) }))
vi.mock('./reel-post', () => ({ saveReelPost: vi.fn(async () => 'pos') }))
vi.mock('../storage-quota', () => ({ hasStorageRoom: vi.fn(async () => true) }))
vi.mock('../posts', () => ({ schedulePost: vi.fn(), PostLockedError: class extends Error {} }))
vi.mock('../free-publish', () => ({ freePublishProblem: vi.fn(async () => null) }))
vi.mock('../assets', () => ({ listAssets: vi.fn(async () => []) }))

const scope = { userId: 'u1', accountId: 'ig1' }
const id = '11111111-1111-4111-8111-111111111111'
const request = (method: string, body: unknown, origin = 'https://app.test') => new Request('https://app.test/api/video', {
  method, body: JSON.stringify(body), headers: { origin, host: 'app.test' },
})
const context = { params: Promise.resolve({ id }) }
const code = (value: string) => expect.objectContaining({ code: value })
const oneClip = (durationMs: number) => ({ ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#000000' }, durationMs)] })
const project = (durationMs: number) => vi.mocked(loadVideoProject).mockResolvedValue({ doc: oneClip(durationMs) } as Awaited<ReturnType<typeof loadVideoProject>>)

beforeEach(() => vi.clearAllMocks())

describe('/api/video', () => {
  it('refuses a write from another site before anything is read', async () => {
    const response = await PUT(request('PUT', { revision: 1, doc: emptyDoc() }, 'https://jahat.test'), context)
    expect([response.status, await response.json()]).toEqual([403, { error: 'refused' }])
    expect(requireVideo).not.toHaveBeenCalled()
  })

  it.each([
    ['reel', null, false, 403, 'reels_closed'],
    ['reel', 'story_sensitive', true, 400, 'story_sensitive'],
    ['reel', 'pictures_busy', true, 200, null],
    // Asked for anew instead: a retry would pass the day's limit by.
    ['render', 'stopped', true, 404, 'project_missing'],
    ['voice', 'voice', true, 404, 'project_missing'],
  ] as const)('tries a failed %s (%s) again only when it may, Reels open: %s', async (kind, error, open, status, refusal) => {
    vi.mocked(getVideoJob).mockResolvedValueOnce({ kind, error } as Awaited<ReturnType<typeof getVideoJob>>)
    vi.mocked(canMakeReels).mockResolvedValueOnce(open)
    const response = await retry(request('POST', undefined), context)
    expect([response.status, await response.json()]).toEqual([status, refusal ? { error: refusal } : { ok: true }])
    expect(retryVideoJob).toHaveBeenCalledTimes(refusal ? 0 : 1)
    vi.mocked(canMakeReels).mockReset().mockResolvedValue(true)
  })

  it('saves on top of the revision the tab has read, and says so when another tab was first', async () => {
    vi.mocked(saveVideoProject).mockResolvedValueOnce(5)
    const saved = await PUT(request('PUT', { revision: 4, doc: oneClip(3000) }), context)
    expect([saved.status, await saved.json()]).toEqual([200, { revision: 5 }])
    expect(saveVideoProject).toHaveBeenCalledWith(scope, id, 4, expect.objectContaining({ ratio: '9:16' }))
    vi.mocked(saveVideoProject).mockResolvedValueOnce(null)
    const late = await PUT(request('PUT', { revision: 4, doc: oneClip(3000) }), context)
    expect([late.status, await late.json()]).toEqual([409, { error: 'conflict' }])
  })

  it('never stores a document it cannot read', async () => {
    for (const body of [{ revision: 4, doc: { version: 9 } }, { revision: 'x', doc: oneClip(3000) }, [1]]) {
      const response = await PUT(request('PUT', body), context)
      expect([response.status, await response.json()]).toEqual([400, { error: 'invalid_doc' }])
    }
    expect(saveVideoProject).not.toHaveBeenCalled()
  })

  it('refuses a video over 180 seconds with its reason, and never cuts it to fit', async () => {
    const two = { ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#000000' }, 90_000), newClip({ kind: 'color', color: '#000000' }, 91_000)] }
    for (const doc of [two, oneClip(181_000)]) {
      const response = await PUT(request('PUT', { revision: 4, doc }), context)
      expect([response.status, await response.json()]).toEqual([400, { error: 'over_limit' }])
    }
    expect(saveVideoProject).not.toHaveBeenCalled()
    project(181_000)
    await expect(requestRender(scope, id, {})).rejects.toEqual(code('over_limit'))
    expect(enqueueVideoJob).not.toHaveBeenCalled()
  })

  it('takes the size of an upload only as a whole number', async () => {
    await upload(request('POST', { name: 'a.mp4', type: 'video/mp4', bytes: '9' }))
    expect(startVideoUpload).toHaveBeenCalledWith(scope, { name: 'a.mp4', type: 'video/mp4', bytes: 0, recorded: false })
  })
})

describe('requests to the queue', () => {
  const hit = { provider: 'commons', kind: 'video', fileUrl: 'https://upload.wikimedia.org/a.webm', pageUrl: 'https://commons.wikimedia.org/wiki/File:A.webm', title: 'A', author: 'Budi', license: 'CC BY 4.0' }

  it('takes a search result only from its own host and with a licence', () => {
    expect(parseHit(hit)).toMatchObject({ fileUrl: hit.fileUrl, license: 'CC BY 4.0' })
    expect(() => parseHit({ ...hit, fileUrl: 'http://127.0.0.1/a.webm' })).toThrow(code('bad_link'))
    expect(() => parseHit({ ...hit, pageUrl: 'javascript:alert(1)' })).toThrow(code('bad_link'))
    expect(() => parseHit({ ...hit, license: ' ' })).toThrow(code('no_license'))
    // Off while its key is missing.
    expect(() => parseHit({ ...hit, provider: 'pexels', fileUrl: 'https://videos.pexels.com/a.mp4' })).toThrow(code('bad_link'))
  })

  it('imports a pasted link only with the owner\'s word on the rights and room to store it', async () => {
    await expect(requestImport(scope, { url: 'https://youtu.be/abc' }, 'en')).rejects.toEqual(code('rights_missing'))
    await expect(requestImport(scope, { url: 'https://youtu.be/abc', rights: 'true' }, 'en')).rejects.toEqual(code('rights_missing'))
    vi.mocked(hasStorageRoom).mockResolvedValueOnce(false)
    await expect(requestImport(scope, { url: 'https://youtu.be/abc', rights: true }, 'en')).rejects.toEqual(code('storage'))
    expect(createVideoAsset).not.toHaveBeenCalled()
    await expect(requestImport(scope, { url: 'https://youtu.be/abc', rights: true, startMs: 1500 }, 'en')).resolves.toEqual({ id: 'aset', jobId: 'job' })
    expect(createVideoAsset).toHaveBeenCalledWith(scope, expect.objectContaining({ origin: 'link', rightsConfirmed: true }))
    expect(enqueueVideoJob).toHaveBeenCalledWith(scope, { kind: 'import', assetId: 'aset', payload: { link: { url: 'https://youtu.be/abc', startMs: 1500, locale: 'en' } } })
  })

  it('speaks with a known voice only', async () => {
    await expect(requestVoice(scope, { text: 'Halo', voice: 'en-US-X' })).rejects.toEqual(code('voice'))
    await expect(requestVoice(scope, { text: 'Halo', voice: 'id-ID-ArdiNeural', ratePct: 900 })).resolves.toBe('job')
    expect(enqueueVideoJob).toHaveBeenCalledWith(scope, { kind: 'voice', payload: { text: 'Halo', voice: 'id-ID-ArdiNeural', ratePct: 50 } })
  })

  it('renders from three seconds', async () => {
    vi.mocked(loadVideoProject).mockResolvedValueOnce({ doc: emptyDoc() } as Awaited<ReturnType<typeof loadVideoProject>>)
    await expect(requestRender(scope, id, {})).rejects.toEqual(code('empty_doc'))
    project(2900)
    await expect(requestRender(scope, id, {})).rejects.toEqual(code('too_short'))
    project(4000)
    await requestRender(scope, id, { coverAtMs: 99_000 })
    expect(enqueueVideoJob).toHaveBeenCalledWith(scope, { kind: 'render', projectId: id, payload: { coverAtMs: 4000 } }, 5)
  })

  it('refuses an export nobody can pay for, or a free one that is too long, before it waits in the queue', async () => {
    const terms = await exportTerms('u1', id)
    const trial = { maxSeconds: 3, repeats: 3, days: 7, videos: 1, deleteAt: null }
    project(4000)
    vi.mocked(exportTerms).mockResolvedValueOnce({ ...terms, left: 19 })
    await expect(requestRender(scope, id, {})).rejects.toEqual(code('quota'))
    vi.mocked(exportTerms).mockResolvedValueOnce({ ...terms, charge: 'trial', cost: 1, left: 0, trial: { ...trial, maxSeconds: 60 } })
    await expect(requestRender(scope, id, {})).rejects.toBeInstanceOf(TrialLimitError)
    vi.mocked(exportTerms).mockResolvedValueOnce({ ...terms, charge: 'trial', cost: 1, left: 1, trial })
    await expect(requestRender(scope, id, {})).rejects.toEqual(code('trial_length'))
    expect(enqueueVideoJob).not.toHaveBeenCalled()
  })

  it('schedules at least half an hour ahead', async () => {
    const now = new Date('2026-12-27T03:00:00Z')
    await expect(requestReelPost(scope, id, { caption: 'Halo', at: '2026-12-27T10:10' }, now)).rejects.toEqual(code('time_invalid'))
    await expect(requestReelPost(scope, id, { caption: 'x'.repeat(2300) }, now)).rejects.toEqual(code('caption_long'))
    expect(saveReelPost).not.toHaveBeenCalled()
    await expect(requestReelPost(scope, id, { caption: ' Halo ', at: '2026-12-27T11:00' }, now)).resolves.toEqual({ postId: 'pos' })
    expect(saveReelPost).toHaveBeenCalledWith(scope, id, 'Halo')
  })
})
