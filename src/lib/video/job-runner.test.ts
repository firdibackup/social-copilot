import { mkdir, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiLimitError, TrialLimitError } from '../ai'
import { GenerationCancelled } from '../generation-cancellation'
import { RouterApiError } from '../nine-router'
import { VideoError } from './error'
import { videoErrorCode } from './error-code'
import { processVideoJob } from './job-runner'
import { settleVideoJob, videoJobActive, type VideoJobRow } from './jobs'
import { makeReel } from './reel'
import { speak } from './voice'

// The disk of the machine that runs the tests doesn't matter here.
vi.mock('node:fs/promises', async (original) => ({ ...await original<typeof import('node:fs/promises')>(), statfs: vi.fn(async () => ({ bavail: 1e9, bsize: 4096 })) }))
vi.mock('./jobs', () => ({ settleVideoJob: vi.fn(async () => true), updateVideoJob: vi.fn(async () => {}), videoJobActive: vi.fn(async () => true) }))
vi.mock('./reel', () => ({ makeReel: vi.fn() }))
vi.mock('./voice', () => ({ speak: vi.fn() }))
vi.mock('./engine/server', () => ({ renderVideo: vi.fn(), transcribe: vi.fn(), TranscribeError: class extends Error {} }))

const job = (values: Partial<VideoJobRow> = {}): VideoJobRow => ({
  id: 'j1', user_id: 'u1', account_id: 'ig1', kind: 'reel', status: 'running', project_id: 'p1', asset_id: null, payload: {}, result: null,
  step: '', progress: 0, error_code: null, attempts: 1, lease: 'l1', created_at: '2026-12-27T00:00:00Z', ...values,
})
const running = () => new AbortController().signal
const leftovers = async () => (await readdir(tmpdir())).filter((name) => name.startsWith('sigap-video-')).length

beforeEach(async () => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await mkdir(tmpdir(), { recursive: true })
})

describe('processVideoJob', () => {
  it('stores the answer of a voice job and leaves no folder behind', async () => {
    const before = await leftovers()
    const line = { assetId: 'a1', durationMs: 900, words: [] }
    vi.mocked(speak).mockResolvedValue(line)
    await processVideoJob(job({ kind: 'voice', payload: { text: 'Halo', voice: 'Ardi', ratePct: 0 } }), running())
    expect(speak).toHaveBeenCalledWith({ userId: 'u1', accountId: 'ig1' }, { text: 'Halo', voice: 'Ardi', ratePct: 0 }, expect.any(String), expect.any(AbortSignal))
    expect(settleVideoJob).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ lease: 'l1' }), 'ready', { result: line })
    expect(await leftovers()).toBe(before)
  })

  it('tries a hiccup again later, and gives up after the third try', async () => {
    vi.mocked(makeReel).mockRejectedValue(new RouterApiError('sibuk', 429))
    await processVideoJob(job(), running())
    expect(settleVideoJob).toHaveBeenLastCalledWith(expect.anything(), 'pending', { next: expect.any(Date) })
    await processVideoJob(job({ attempts: 3 }), running())
    expect(settleVideoJob).toHaveBeenLastCalledWith(expect.anything(), 'failed', { error: 'busy' })
  })

  it('says why a job that cannot work failed, without trying again', async () => {
    vi.mocked(makeReel).mockRejectedValue(new VideoError('trend_missing'))
    await processVideoJob(job(), running())
    expect(settleVideoJob).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'failed', { error: 'trend_missing' })
  })

  it('never runs a job that was cancelled meanwhile', async () => {
    vi.mocked(videoJobActive).mockResolvedValueOnce(false)
    await processVideoJob(job(), running())
    expect(makeReel).not.toHaveBeenCalled()
    expect(settleVideoJob).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'pending')
  })

  it('hands the job back when the worker is told to stop', async () => {
    const stop = new AbortController()
    vi.mocked(makeReel).mockImplementation(async ({ signal }) => { stop.abort(new Error('worker berhenti')); signal.throwIfAborted() })
    await processVideoJob(job({ attempts: 3 }), stop.signal)
    expect(settleVideoJob).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'pending')
  })
})

describe('videoErrorCode', () => {
  it('names what the owner can act on', () => {
    expect([
      new VideoError('no_license'), new TrialLimitError(), new AiLimitError('x'), new RouterApiError('x', 0), new GenerationCancelled(), new Error('x'),
    ].map(videoErrorCode)).toEqual(['no_license', 'trial', 'quota', 'connection', 'server', 'server'])
  })
})
