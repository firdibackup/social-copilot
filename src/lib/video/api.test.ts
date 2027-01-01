import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PUT } from '@/app/api/video/projects/[id]/route'
import { POST as retry } from '@/app/api/video/jobs/[id]/route'
import { POST as upload } from '@/app/api/video/media/route'
import { TrialLimitError } from '../ai'
import { getCurrentPeriod } from '../billing'
import { setPostPlatforms } from '../post-threads'
import { removePostTikTok, savePostTikTok } from '../post-tiktok'
import { projectContentProblem } from '../tiktok-content'
import { cancelPost, schedulePost } from '../posts'
import { getThreadsConnection } from '../threads-connection'
import { mayPostToTikTok } from '../tiktok-connection'
import { hasStorageRoom } from '../storage-quota'
import { canMakeReels } from './access'
import { requireVideo } from './require-video'
import { emptyDoc, newClip } from './defaults'
import { cancelVideoJob, enqueueVideoJob, getVideoJob, retryVideoJob } from './jobs'
import { exportTerms } from './export-terms'
import { createVideoAsset, startVideoUpload } from './media'
import { getProjectPost, loadVideoProject, saveVideoProject } from './projects'
import { dropFailedPlans, openPlan, planOnOpenRender } from './reel-plan'
import { parseHit, readReelPost, requestCancel, requestImport, requestReelPost, requestRetry, requestRender, requestVoice } from './requests'
import { saveReelPost } from './reel-post'
import { mayPublishReels } from './reel-publish'

vi.mock('./access', () => ({ canMakeReels: vi.fn(async () => true) }))
vi.mock('./require-video', () => ({ requireVideo: vi.fn(async () => scope) }))
vi.mock('./jobs', () => ({ dailyLimit: (_kind: string, limit: number) => limit, enqueueVideoJob: vi.fn(async () => 'job'), getVideoJob: vi.fn(), retryVideoJob: vi.fn(), cancelVideoJob: vi.fn() }))
vi.mock('./media', () => ({ createVideoAsset: vi.fn(async () => 'aset'), startVideoUpload: vi.fn(async () => ({ id: 'aset', uploadUrl: 'https://uji.test' })), listLibrary: vi.fn(), videoMediaByIds: vi.fn() }))
vi.mock('./projects', () => ({ loadVideoProject: vi.fn(), saveVideoProject: vi.fn(), updateVideoProject: vi.fn(), deleteVideoProject: vi.fn(), getVideoProject: vi.fn(), getProjectPost: vi.fn(async () => null), cleanTitle: String }))
vi.mock('./export-terms', async (original) => ({ ...await original<typeof import('./export-terms')>(), exportTerms: vi.fn(async () => ({ charge: 'paid', cost: 20, left: 40, until: null, perDay: 5, full: false, trial: null })) }))
vi.mock('./reel-publish', () => ({ mayPublishReels: vi.fn(async () => true) }))
vi.mock('./reel-post', () => ({ saveReelPost: vi.fn(async () => 'pos') }))
vi.mock('../storage-quota', () => ({ hasStorageRoom: vi.fn(async () => true) }))
vi.mock('./reel-plan', async (original) => ({ ...await original<typeof import('./reel-plan')>(), dropFailedPlans: vi.fn(async () => false), planOnOpenRender: vi.fn(async () => null), openPlan: vi.fn(async () => null) }))
vi.mock('./caption-ai', () => ({ captionCost: vi.fn(async () => 0), writeReelCaption: vi.fn() }))
vi.mock('../posts', () => ({ schedulePost: vi.fn(), cancelPost: vi.fn(async () => true), PostLockedError: class extends Error {} }))
vi.mock('../free-publish', () => ({ freePublishProblem: vi.fn(async () => null) }))
vi.mock('../post-threads', () => ({ getPostTargets: vi.fn(), setPostPlatforms: vi.fn(), PlatformError: class extends Error {} }))
vi.mock('../post-tiktok', () => ({ getPostTikTok: vi.fn(), savePostTikTok: vi.fn(async () => null), removePostTikTok: vi.fn(async () => false) }))
vi.mock('../threads-connection', () => ({ getThreadsConnection: vi.fn(async () => ({ status: 'active' })) }))
vi.mock('../tiktok-content', () => ({ projectContentProblem: vi.fn(async () => null) }))
vi.mock('../tiktok-connection', () => ({ mayPostToTikTok: vi.fn(async () => true), getTikTokConnection: vi.fn(async () => null) }))
vi.mock('../schedule', () => ({ getScheduleSettings: vi.fn(async () => ({ slots: [{ time: '19:00', days: [1, 2, 3, 4, 5, 6, 7] }] })), listTakenTimes: vi.fn(async () => [new Date('2026-12-28T12:00:00Z')]) }))
vi.mock('../billing', async (original) => ({ ...await original<typeof import('../billing')>(), getCurrentPeriod: vi.fn(async () => ({})) }))
vi.mock('../assets', () => ({ listAssets: vi.fn(async () => []) }))

const scope = { userId: 'u1', accountId: 'ig1' }
const id = '11111111-1111-4111-8111-111111111111'
const request = (method: string, body: unknown, origin = 'https://app.test') => new Request('https://app.test/api/video', {
  method, body: JSON.stringify(body), headers: { origin, host: 'app.test' },
})
const context = { params: Promise.resolve({ id }) }
const code = (value: string) => expect.objectContaining({ code: value })
const oneClip = (durationMs: number) => ({ ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#000000' }, durationMs)] })
const project = (durationMs: number) => vi.mocked(loadVideoProject).mockResolvedValue({ doc: oneClip(durationMs), revision: 1, render: null } as Awaited<ReturnType<typeof loadVideoProject>>)
/** A project whose file shows what is in the editor. */
const made = () => vi.mocked(loadVideoProject).mockResolvedValue({ doc: oneClip(10_000), revision: 1, render: { revision: 1 } } as Awaited<ReturnType<typeof loadVideoProject>>)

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
    made()
    const now = new Date('2026-12-27T03:00:00Z')
    await expect(requestReelPost(scope, id, { caption: 'Halo', at: '2026-12-27T10:10' }, now)).rejects.toEqual(code('time_invalid'))
    await expect(requestReelPost(scope, id, { caption: 'x'.repeat(2300) }, now)).rejects.toEqual(code('caption_long'))
    expect(saveReelPost).not.toHaveBeenCalled()
    await expect(requestReelPost(scope, id, { caption: ' Halo ', at: '2026-12-27T11:00' }, now)).resolves.toEqual({ postId: 'pos' })
    expect(saveReelPost).toHaveBeenCalledWith(scope, id, 'Halo')
  })
  const tiktok = { title: 'Halo', caption: null, privacy: 'SELF_ONLY', allowComment: false, allowDuet: false, allowStitch: false, brandOrganic: false, brandContent: false, isAigc: false }

  it('sends the video to the platforms the owner chose, at once when asked', async () => {
    made()
    const now = new Date('2026-12-27T03:00:00Z')
    await requestReelPost(scope, id, { caption: 'Halo', now: true, instagram: true, story: true, threads: true, tiktok }, now)
    expect(setPostPlatforms).toHaveBeenCalledWith('u1', 'pos', true, true, true)
    expect(savePostTikTok).toHaveBeenCalledWith('u1', 'pos', tiktok, false)
    expect(schedulePost).toHaveBeenCalledWith('u1', 'pos', now)
  })

  it('keeps film of another platform off TikTok before anything is made', async () => {
    made()
    vi.mocked(projectContentProblem).mockResolvedValueOnce('not_original')
    await expect(requestReelPost(scope, id, { caption: 'Halo', now: true, tiktok })).rejects.toEqual(code('tiktok_not_original'))
    expect(saveReelPost).not.toHaveBeenCalled()
  })

  it('goes to Threads alone while Instagram is closed, and keeps a draft for it', async () => {
    made()
    vi.mocked(mayPublishReels).mockResolvedValue(false)
    await requestReelPost(scope, id, { caption: 'Halo', now: true, instagram: false, story: true, threads: true })
    expect(setPostPlatforms).toHaveBeenLastCalledWith('u1', 'pos', false, true, false)
    await requestReelPost(scope, id, { caption: 'Halo' })
    expect(schedulePost).toHaveBeenCalledTimes(1)
    expect(removePostTikTok).toHaveBeenCalledTimes(2)
    vi.mocked(mayPublishReels).mockResolvedValue(true)
  })

  it.each([
    ['platform_missing', { instagram: false, tiktok }, () => {}],
    ['publish_closed', { now: true }, () => { vi.mocked(mayPublishReels).mockResolvedValueOnce(false) }],
    ['threads_missing', { threads: true }, () => { vi.mocked(getThreadsConnection).mockResolvedValueOnce(null) }],
    ['plan_needed', { now: true, threads: true }, () => { vi.mocked(getCurrentPeriod).mockResolvedValueOnce(null) }],
    ['tiktok_refused', { tiktok }, () => { vi.mocked(mayPostToTikTok).mockResolvedValueOnce(false) }],
    ['tiktok_refused', { tiktok: { ...tiktok, privacy: '' } }, () => {}],
  ])('refuses with %s before a post or a video is made', async (refusal, body, given) => {
    given()
    await expect(requestReelPost(scope, id, { caption: 'Halo', ...body })).rejects.toEqual(code(refusal))
    expect(saveReelPost).not.toHaveBeenCalled()
    expect(enqueueVideoJob).not.toHaveBeenCalled()
  })

  describe('while the video still has to be made', () => {
    const now = new Date('2026-12-27T03:00:00Z')
    const body = { caption: 'Halo', at: '2026-12-27T19:00', story: true }
    const plan = { caption: 'Halo', at: '2026-12-27T12:00:00.000Z', now: false, instagram: true, story: true, threads: false, tiktok: null }
    const post = (status: string) => vi.mocked(getProjectPost).mockResolvedValueOnce({ id: 'lama', status } as Awaited<ReturnType<typeof getProjectPost>>)
    beforeEach(() => project(10_000))

    it('lets the plan wait on the video', async () => {
      await expect(requestReelPost(scope, id, body, now)).resolves.toEqual({ jobId: 'job' })
      expect(enqueueVideoJob).toHaveBeenCalledWith(scope, expect.objectContaining({ kind: 'render', payload: expect.objectContaining({ post: plan }) }), 5)
      expect(saveReelPost).not.toHaveBeenCalled()
    })

    it('goes along with an export under way', async () => {
      vi.mocked(planOnOpenRender).mockResolvedValueOnce('jalan')
      await expect(requestReelPost(scope, id, body, now)).resolves.toEqual({ jobId: 'jalan' })
      expect(enqueueVideoJob).not.toHaveBeenCalled()
    })

    it('takes the older video off the schedule, and stops when it is just going out', async () => {
      post('scheduled')
      await requestReelPost(scope, id, body, now)
      expect(cancelPost).toHaveBeenCalledWith('u1', 'lama')
      post('scheduled')
      vi.mocked(cancelPost).mockResolvedValueOnce(false)
      await expect(requestReelPost(scope, id, body, now)).rejects.toEqual(code('post_publishing'))
      expect(cancelVideoJob).toHaveBeenCalledWith('u1', 'job')
      vi.mocked(enqueueVideoJob).mockClear()
      post('publishing')
      await expect(requestReelPost(scope, id, body, now)).rejects.toEqual(code('post_publishing'))
      expect(enqueueVideoJob).not.toHaveBeenCalled()
    })

    it('tries a failed plan again with the same platforms and time', async () => {
      vi.useFakeTimers({ now })
      vi.mocked(getVideoJob).mockResolvedValueOnce({ kind: 'render', error: 'stopped', projectId: id, plan: { at: plan.at, now: false } } as Awaited<ReturnType<typeof getVideoJob>>)
      vi.mocked(openPlan).mockResolvedValueOnce(plan)
      await requestRetry(scope, id).finally(() => vi.useRealTimers())
      expect(enqueueVideoJob).toHaveBeenCalledWith(scope, expect.objectContaining({ payload: expect.objectContaining({ post: plan }) }), 5)
    })

    it('puts a plan away: one being made is stopped, a failed one leaves the calendar', async () => {
      vi.mocked(cancelVideoJob).mockResolvedValueOnce(true)
      await expect(requestCancel('u1', 'job')).resolves.toBe(true)
      expect(dropFailedPlans).not.toHaveBeenCalled()
      vi.mocked(cancelVideoJob).mockResolvedValueOnce(false)
      vi.mocked(dropFailedPlans).mockResolvedValueOnce(true)
      await expect(requestCancel('u1', 'job')).resolves.toBe(true)
    })
  })

  it('offers the free posting times that can still be scheduled, and the accounts there are', async () => {
    // 18.35 WIB on the 27th: tonight's 19.00 is too close, and the 28th is taken.
    const plan = await readReelPost(scope, id, new Date('2026-12-27T11:35:00Z'))
    expect(plan.slots.slice(0, 2)).toEqual(['2026-12-29T19:00', '2026-12-30T19:00'])
    expect(plan.platforms).toEqual({ reels: true, threads: { username: null, link: 'active' }, tiktok: { name: null, link: 'none' } })
    vi.mocked(mayPostToTikTok).mockResolvedValueOnce(false)
    expect((await readReelPost(scope, id)).platforms.tiktok).toBeNull()
  })
})
