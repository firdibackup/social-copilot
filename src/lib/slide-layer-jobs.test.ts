import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiLimitError, runLogged } from './ai'
import { makeMagicLayers } from './magic-layers-run'
import { getPost } from './posts'
import { getSlideLayers } from './slide-layers'
import { processSlideLayerJob, type SlideLayerJob } from './slide-layer-jobs'
import { hasStorageRoom } from './storage-quota'

const updates = vi.hoisted(() => [] as { row: Record<string, unknown>; filters: [string, unknown][] }[])

vi.mock('./supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./supabase')>()),
  db: () => ({
    from: () => ({
      update: (row: Record<string, unknown>) => {
        const entry = { row, filters: [] as [string, unknown][] }
        updates.push(entry)
        const chain = { eq: (column: string, value: unknown) => { entry.filters.push([column, value]); return chain }, then: (done: (value: unknown) => void) => done({ data: null, error: null }) }
        return chain
      },
    }),
  }),
}))
vi.mock('./ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./ai')>()),
  runLogged: vi.fn(async (_user: string, _task: string, _input: unknown, run: () => Promise<unknown>) => run()),
}))
vi.mock('./app-settings', () => ({ imageModel: vi.fn(async () => 'image-model') }))
vi.mock('./posts', () => ({ getPost: vi.fn() }))
vi.mock('./slide-layers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./slide-layers')>()),
  getSlideLayers: vi.fn(async () => null),
  finishAutoLayers: vi.fn(),
}))
vi.mock('./storage-quota', () => ({ hasStorageRoom: vi.fn(async () => true) }))
vi.mock('./magic-layers-run', () => ({ makeMagicLayers: vi.fn(async () => ({ log: {} })) }))

const JOB: SlideLayerJob = { asset_id: 'asset-1', user_id: 'user-1', account_id: 'account-1', post_id: 'post-1' }
const post = (status: string, isLocked = false) =>
  ({ status, isLocked, media: [{ assetId: 'asset-1', width: 1080, height: 1350 }] }) as unknown as Awaited<ReturnType<typeof getPost>>

beforeEach(() => {
  updates.length = 0
  vi.mocked(runLogged).mockClear()
  vi.mocked(makeMagicLayers).mockReset().mockResolvedValue({ log: {} } as Awaited<ReturnType<typeof makeMagicLayers>>)
  vi.mocked(getPost).mockResolvedValue(post('draft'))
  vi.mocked(getSlideLayers).mockResolvedValue(null)
  vi.mocked(hasStorageRoom).mockResolvedValue(true)
})

describe('processSlideLayerJob', () => {
  it('splits a draft slide whole, paid as the editor’s Pisah ajaib with the object, and marks it ready', async () => {
    await processSlideLayerJob(JOB)
    expect(runLogged).toHaveBeenCalledWith('user-1', 'magic_layers', expect.objectContaining({ assetId: 'asset-1', auto: true }),
      expect.any(Function), expect.objectContaining({ units: 5 }))
    expect(makeMagicLayers).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'asset-1', splitObject: true, width: 1080, height: 1350 }))
    expect(updates).toEqual([{ row: expect.objectContaining({ status: 'ready', error: null }), filters: [['asset_id', 'asset-1'], ['status', 'running']] }])
  })

  it('skips without charging a slide that is already published, layered, or out of storage', async () => {
    vi.mocked(getPost).mockResolvedValueOnce(post('published'))
    await processSlideLayerJob(JOB)
    vi.mocked(getSlideLayers).mockResolvedValueOnce({} as Awaited<ReturnType<typeof getSlideLayers>>)
    await processSlideLayerJob(JOB)
    vi.mocked(hasStorageRoom).mockResolvedValueOnce(false)
    await processSlideLayerJob(JOB)
    expect(runLogged).not.toHaveBeenCalled()
    expect(updates.map(({ row }) => row.status)).toEqual(['skipped', 'skipped', 'skipped'])
  })

  it('skips a trial or a spent quota, and fails (refunded by runLogged) when the split breaks', async () => {
    vi.mocked(makeMagicLayers).mockRejectedValueOnce(new AiLimitError('Kredit habis.'))
    await processSlideLayerJob(JOB)
    vi.mocked(makeMagicLayers).mockRejectedValueOnce(new Error('model down'))
    await processSlideLayerJob(JOB)
    expect(updates.map(({ row }) => [row.status, row.error])).toEqual([['skipped', 'Kredit habis.'], ['failed', expect.stringContaining('model down')]])
  })
})
