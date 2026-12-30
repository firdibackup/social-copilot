import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./access', () => ({ canMakeReels: vi.fn(async () => true), mayPublishReels: vi.fn() }))
vi.mock('../ai', async (original) => ({ ...await original<typeof import('../ai')>(), trialStatus: vi.fn(async () => ({ contentUsed: 0, contentLimit: 2 })) }))
vi.mock('./projects', () => ({ loadVideoProject: vi.fn(async () => ({ doc: { clips: [] } })) }))
vi.mock('./jobs', () => ({ enqueueVideoJob: vi.fn(async () => 'antre'), openReelProject: vi.fn(async () => null), reelDraft: vi.fn(), saveReelDraft: vi.fn(), scriptPayload: vi.fn() }))
import { canMakeReels } from './access'
import { enqueueVideoJob, openReelProject, reelDraft, saveReelDraft, scriptPayload } from './jobs'
import { TrialLimitError, trialStatus } from '../ai'
import { VideoError } from './error'
import { loadVideoProject } from './projects'
import { requestReel, requestSaveScript, requestScript } from './requests'

const scope = { userId: 'u', accountId: 'ig' }
const text = Array.from({ length: 9 }, (_, at) => `Kalimat ${at} yang sudah dibaca dan disetujui.`).join('\n')
const draft = { text: 'Naskah lama.', length: 'ringkas', thin: false } as const
const payload = { trendId: 't', language: 'id', voice: 'v', length: 'ringkas' }
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(reelDraft).mockResolvedValue({ jobId: 'naskah', draft, payload } as unknown as Awaited<ReturnType<typeof reelDraft>>)
  vi.mocked(scriptPayload).mockResolvedValue(payload as unknown as Awaited<ReturnType<typeof scriptPayload>>)
})

describe('approving a script', () => {
  it('makes the reel of exactly the text that was approved', async () => {
    expect(await requestReel(scope, 'p', { text })).toBe('antre')
    expect(enqueueVideoJob).toHaveBeenCalledWith(scope, { kind: 'reel', projectId: 'p', payload: { ...payload, script: text } })
    expect(saveReelDraft).toHaveBeenCalledWith('u', 'naskah', { ...draft, text })
  })

  it.each([
    ['a text too short for a video', 'script_short', { text: 'Pendek.' }, () => {}],
    ['no text at all', 'script_short', {}, () => {}],
    ['a project without a script', 'script_missing', { text }, () => vi.mocked(reelDraft).mockResolvedValue(null)],
    ['a video somebody already edits', 'reel_exists', { text }, () => vi.mocked(loadVideoProject).mockResolvedValueOnce({ doc: { clips: [{}] } } as unknown as Awaited<ReturnType<typeof loadVideoProject>>)],
    ['a story that already has its reel', 'reel_exists', { text }, () => vi.mocked(openReelProject).mockResolvedValueOnce('lain')],
    ['somebody Reels are closed for', 'reels_closed', { text }, () => vi.mocked(canMakeReels).mockResolvedValueOnce(false)],
  ])('refuses %s, before anything is queued', async (_name, code, body, given) => {
    given()
    await expect(requestReel(scope, 'p', body)).rejects.toMatchObject({ code })
    expect(enqueueVideoJob).not.toHaveBeenCalled()
  })
})

it('costs nothing to read, but takes the credits of a reel to approve', async () => {
  vi.mocked(trialStatus).mockResolvedValue({ contentUsed: 2, contentLimit: 2 } as Awaited<ReturnType<typeof trialStatus>>)
  await expect(requestReel(scope, 'p', { text })).rejects.toThrow(TrialLimitError)
  await expect(requestScript(scope, 'p', { length: 'ringkas' })).rejects.toThrow(TrialLimitError)
  expect(enqueueVideoJob).not.toHaveBeenCalled()
  vi.mocked(trialStatus).mockResolvedValue({ contentUsed: 0, contentLimit: 2 } as Awaited<ReturnType<typeof trialStatus>>)
})

describe('another script', () => {
  it('is written for the same story in the length that was picked', async () => {
    await requestScript(scope, 'p', { length: 'lengkap' })
    expect(enqueueVideoJob).toHaveBeenCalledWith(scope, { kind: 'script', projectId: 'p', payload: { ...payload, length: 'lengkap' } })
  })

  it('is refused for an unknown length, another project, and once the reel is made', async () => {
    await expect(requestScript(scope, 'p', { length: 'abadi' })).rejects.toMatchObject({ code: 'script_missing' })
    vi.mocked(openReelProject).mockResolvedValueOnce('p')
    await expect(requestScript(scope, 'p', { length: 'ringkas' })).rejects.toMatchObject({ code: 'reel_exists' })
    vi.mocked(loadVideoProject).mockRejectedValueOnce(new VideoError('project_missing'))
    await expect(requestScript(scope, 'p', { length: 'ringkas' })).rejects.toMatchObject({ code: 'project_missing' })
    expect(enqueueVideoJob).not.toHaveBeenCalled()
  })
})

it('keeps an edit as it is typed, even one too short to film yet, but no endless one', async () => {
  await requestSaveScript(scope, 'p', { text: 'Baru satu kalimat.' })
  expect(saveReelDraft).toHaveBeenCalledWith('u', 'naskah', { ...draft, text: 'Baru satu kalimat.' })
  await expect(requestSaveScript(scope, 'p', { text: 'a'.repeat(6001) })).rejects.toMatchObject({ code: 'script_long' })
  await expect(requestSaveScript(scope, 'p', { text: ' ' })).rejects.toMatchObject({ code: 'script_short' })
  expect(saveReelDraft).toHaveBeenCalledTimes(1)
})
