import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiLimitError, runLogged, TrialLimitError } from './ai'
import { deleteAsset, listProductGroups, loadAssetBytes } from './assets'
import { loadAttachment, removeAttachment, saveAttachment } from './attachments'
import { reviseSlide } from './content-ai'
import { GenerationCancelled, watchGeneration } from './generation-cancellation'
import { drawImage } from './image-ai'
import { RouterApiError } from './nine-router'
import { getPost } from './posts'
import { enqueueSlideEdit, listSlideEdits, processSlideEditJob, slideEditErrorCode, SlideEditError, type SlideEditJobRow } from './slide-edit-jobs'
import { storeSlideImage } from './slide-generation'
import { StorageFullError } from './storage-quota'

vi.mock('server-only', () => ({}))

/** What the code did to slide_edit_jobs: each update with the filters it was sent under, and what a read answers. */
const store = vi.hoisted(() => ({
  updates: [] as { values: Record<string, unknown>; where: [string, unknown][] }[],
  read: null as unknown,
  rpc: vi.fn(),
}))
vi.mock('./supabase', () => {
  const builder = (update?: { values: Record<string, unknown>; where: [string, unknown][] }) => {
    const chain: Record<string, unknown> = {}
    for (const method of ['select', 'not', 'or', 'order', 'is', 'maybeSingle']) chain[method] = () => chain
    for (const method of ['eq', 'in', 'neq']) {
      chain[method] = (column: string, value: unknown) => { update?.where.push([column, value]); return chain }
    }
    chain.update = (values: Record<string, unknown>) => builder({ values, where: [] })
    chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
      if (update) store.updates.push(update)
      return Promise.resolve({ data: update ? [] : store.read, error: null }).then(resolve, reject)
    }
    return chain
  }
  return { db: () => ({ from: () => builder(), rpc: store.rpc }), unwrap: (result: { data: unknown }) => result.data }
})
vi.mock('./ai', async (original) => ({ ...(await original<typeof import('./ai')>()), runLogged: vi.fn() }))
vi.mock('./app-settings', async (original) => ({ ...(await original<typeof import('./app-settings')>()), imageModel: vi.fn(async () => 'image-model') }))
vi.mock('./assets', () => ({ deleteAsset: vi.fn(async () => {}), listProductGroups: vi.fn(async () => []), loadAssetBytes: vi.fn() }))
vi.mock('./attachments', () => ({ loadAttachment: vi.fn(), removeAttachment: vi.fn(async () => {}), saveAttachment: vi.fn() }))
vi.mock('./content-ai', () => ({ reviseSlide: vi.fn() }))
vi.mock('./generation-cancellation', async (original) => ({
  ...(await original<typeof import('./generation-cancellation')>()), watchGeneration: vi.fn(),
}))
vi.mock('./image-ai', () => ({ drawImage: vi.fn(), imageLog: vi.fn() }))
vi.mock('./posts', () => ({ getPost: vi.fn() }))
vi.mock('./content-jobs', () => ({ postLook: vi.fn(async () => ({})) }))
vi.mock('./slide-generation', async () => ({
  storeSlideImage: vi.fn(),
  isTransientSlideError: (error: unknown) => {
    const status = (error as { status?: number }).status
    return status === 0 || status === 429 || (status ?? 0) >= 500
  },
}))
vi.mock('./slide-image', () => ({ toReferenceDataUrl: vi.fn(async () => 'data:current') }))
vi.mock('./slides', () => ({
  findSlideByAsset: vi.fn(async () => ({ headline: 'Lama', scene: 'Kafe', format: '4:5', role: 'cover', referenceImageId: null, productGroupIds: [], photoIds: [], includeLogo: true, example: null })),
}))

const PHOTO = '00000000-0000-4000-8000-000000000011'

const job = (over: Partial<SlideEditJobRow> = {}): SlideEditJobRow => ({
  id: 'edit-1', user_id: 'user-1', account_id: 'ig-1', post_id: 'post-1', asset_id: 'asset-1', lease: 'lease-1', attempts: 1,
  payload: { instruction: 'Ganti warna', language: 'id', attachmentPath: 'brand/user-1/lampiran/a.jpg' },
  created_at: new Date().toISOString(), ...over,
})
const post = (status = 'draft') => ({ id: 'post-1', status, isLocked: false, media: [{ assetId: 'asset-1', width: 1080, height: 1350 }] })
const last = () => store.updates.at(-1)!

beforeEach(() => {
  vi.clearAllMocks()
  store.updates.length = 0
  store.read = null
  store.rpc.mockResolvedValue({ data: true, error: null })
  vi.mocked(runLogged).mockImplementation(async (_user, _task, _input, ask, options) => {
    await options?.onReserved?.({ reservation: 'reservation-1', trialUse: null })
    return ask()
  })
  vi.mocked(watchGeneration).mockResolvedValue({ signal: new AbortController().signal, check: async () => {}, stop: () => {} })
  vi.mocked(getPost).mockResolvedValue(post() as never)
  vi.mocked(loadAssetBytes).mockResolvedValue(Buffer.from('image') as never)
  vi.mocked(loadAttachment).mockResolvedValue('data:attachment' as never)
  vi.mocked(reviseSlide).mockResolvedValue({ headline: 'Baru', scene: 'Kafe', change: 'Make it red.', productGroupIds: [], photoIds: [], changesPhoto: false })
  vi.mocked(drawImage).mockResolvedValue({} as never)
  vi.mocked(storeSlideImage).mockResolvedValue('asset-2')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('processSlideEditJob', () => {
  it('charges once, notes what it holds, swaps the new image in and clears the attachment', async () => {
    await processSlideEditJob(job())

    expect(runLogged).toHaveBeenCalledExactlyOnceWith('user-1', 'slide_edit', expect.objectContaining({ attachment: true }), expect.any(Function), expect.anything())
    expect(store.updates[0]).toEqual({
      values: { reservation_id: 'reservation-1', trial_use: null },
      where: [['id', 'edit-1'], ['lease', 'lease-1'], ['status', ['running']]],
    })
    expect(store.rpc).toHaveBeenCalledWith('finish_slide_edit', { p_user_id: 'user-1', p_id: 'edit-1', p_replacement: expect.objectContaining({
      lease: 'lease-1', oldAssetId: 'asset-1', newAssetId: 'asset-2', headline: 'Baru', role: 'cover', includeLogo: true,
    }) })
    // The image model gets the owner's own words, not only the new scene.
    expect(vi.mocked(drawImage).mock.calls[0][2].edit).toMatchObject({ instruction: 'Ganti warna', change: 'Make it red.' })
    expect(removeAttachment).toHaveBeenCalledExactlyOnceWith('brand/user-1/lampiran/a.jpg')
    expect(deleteAsset).not.toHaveBeenCalled()
  })

  it("lets the reviser keep or change the slide's products, and draws and stores the ones it chose", async () => {
    const [grand, hiro] = ['00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000092']
    vi.mocked(listProductGroups).mockResolvedValueOnce([
      { id: grand, title: 'Rumah Grand', description: '', imageCount: 2, photos: [{ id: PHOTO, tags: ['fasad'] }] },
      { id: hiro, title: 'Rumah Hiro', description: 'Tipe 45', imageCount: 3, photos: [] },
    ])
    vi.mocked(reviseSlide).mockResolvedValueOnce({ headline: 'Baru', scene: 'Grand di kiri, Hiro di kanan', change: 'Add Hiro.', productGroupIds: [grand, hiro], photoIds: [PHOTO], changesPhoto: true })

    await processSlideEditJob(job())

    expect(vi.mocked(reviseSlide).mock.calls[0][2]).toMatchObject({
      products: [
        { id: grand, title: 'Rumah Grand', description: '', photos: [{ id: PHOTO, tags: ['fasad'] }] },
        { id: hiro, title: 'Rumah Hiro', description: 'Tipe 45', photos: [] },
      ],
      productGroupIds: [],
      photoIds: [],
      history: [],
    })
    expect(vi.mocked(drawImage).mock.calls[0][2]).toMatchObject({ productGroupIds: [grand, hiro], photoIds: [PHOTO], edit: { changesPhoto: true } })
    expect(store.rpc).toHaveBeenCalledWith('finish_slide_edit', expect.objectContaining({
      p_replacement: expect.objectContaining({ productGroupId: grand, productGroupIds: [grand, hiro], scene: `[foto] ${PHOTO}\nGrand di kiri, Hiro di kanan` }),
    }))
  })

  it('waits and tries a busy AI again, then fails as busy with the attachment kept for Coba lagi', async () => {
    vi.mocked(drawImage).mockRejectedValue(new RouterApiError('busy', 429))
    await processSlideEditJob(job())
    expect(last().values).toMatchObject({ status: 'pending', lease: null, reservation_id: null, next_attempt_at: expect.any(String) })

    await processSlideEditJob(job({ attempts: 3 }))
    expect(last().values).toMatchObject({ status: 'failed', error_code: 'busy', lease: null })
    expect(removeAttachment).not.toHaveBeenCalled()
  })

  it('does not keep an owner waiting beyond three minutes', async () => {
    vi.mocked(drawImage).mockRejectedValue(new RouterApiError('timeout', 0))
    await processSlideEditJob(job({ created_at: new Date(Date.now() - 170_000).toISOString() }))
    expect(last().values).toMatchObject({ status: 'failed', error_code: 'connection' })
  })

  it('fails at once when the quota is used up or the post went out, without drawing', async () => {
    vi.mocked(runLogged).mockRejectedValue(new AiLimitError('habis'))
    await processSlideEditJob(job())
    expect(last().values).toMatchObject({ status: 'failed', error_code: 'quota' })

    vi.mocked(getPost).mockResolvedValue(post('published') as never)
    await processSlideEditJob(job())
    expect(last().values).toMatchObject({ status: 'failed', error_code: 'locked' })
    expect(drawImage).not.toHaveBeenCalled()
  })

  it('drops the image it made when the swap is refused', async () => {
    store.rpc.mockResolvedValue({ data: null, error: { message: 'slide_not_found' } })
    await processSlideEditJob(job())
    expect(deleteAsset).toHaveBeenCalledWith('user-1', 'asset-2')
    expect(last().values).toMatchObject({ status: 'failed', error_code: 'changed' })
  })

  it('leaves a cancelled revision cancelled and clears its attachment', async () => {
    vi.mocked(drawImage).mockRejectedValue(new GenerationCancelled())
    store.read = { id: 'edit-1' }
    await processSlideEditJob(job())
    expect(removeAttachment).toHaveBeenCalledOnce()
    expect(last()).toEqual({
      values: { lease: null, reservation_id: null, trial_use: null },
      where: [['id', 'edit-1'], ['lease', 'lease-1'], ['status', ['cancelled']]],
    })
  })

  it('touches nothing once another worker has taken the job over', async () => {
    vi.mocked(watchGeneration).mockRejectedValue(new GenerationCancelled())
    await processSlideEditJob(job())
    expect(runLogged).not.toHaveBeenCalled()
    expect(removeAttachment).not.toHaveBeenCalled()
    // Only this attempt's own row would change, and its lease is gone.
    expect(store.updates.every(({ where }) => where.some(([column, value]) => column === 'lease' && value === 'lease-1'))).toBe(true)
  })
})

describe('enqueueSlideEdit', () => {
  const edit = { id: 'edit-1', postId: 'post-1', assetId: 'asset-1', instruction: 'Ganti', language: 'id' as const, attachment: { bytes: Buffer.from('x') } }

  it('keeps one copy of the attachment when the same click arrives twice', async () => {
    vi.mocked(saveAttachment).mockResolvedValueOnce('first').mockResolvedValueOnce('second')
    store.rpc.mockResolvedValueOnce({ data: 'queued', error: null }).mockResolvedValueOnce({ data: 'repeat', error: null })
    await expect(enqueueSlideEdit('user-1', 'ig-1', edit)).resolves.toBe('queued')
    await expect(enqueueSlideEdit('user-1', 'ig-1', edit)).resolves.toBe('repeat')
    expect(removeAttachment).toHaveBeenCalledExactlyOnceWith('second')
  })

  it('names the refusal and leaves no attachment behind', async () => {
    vi.mocked(saveAttachment).mockResolvedValue('path')
    store.rpc.mockResolvedValue({ data: null, error: { message: 'post_locked' } })
    await expect(enqueueSlideEdit('user-1', 'ig-1', edit)).rejects.toMatchObject({ code: 'locked' })
    expect(removeAttachment).toHaveBeenCalledWith('path')
  })
})

describe('slideEditErrorCode', () => {
  it.each([
    [new TrialLimitError(), 'trial'],
    [new AiLimitError('habis'), 'quota'],
    [new StorageFullError(), 'storage'],
    [new RouterApiError('', 429), 'busy'],
    [new RouterApiError('', 0), 'connection'],
    [new RouterApiError('', 400), 'refused'],
    [new RouterApiError('', 502), 'server'],
    [new SlideEditError('locked'), 'locked'],
    [new Error('Supabase'), 'server'],
  ])('%s is %s', (error, code) => expect(slideEditErrorCode(error)).toBe(code))
})

it('lists waiting and running alike, and an unknown failure as ours', async () => {
  const row = { asset_id: 'asset-1', result_asset_id: null, error_code: null, payload: { instruction: 'Ganti' }, created_at: 'at' }
  store.read = [{ ...row, id: 'a', status: 'pending' }, { ...row, id: 'b', status: 'running' }, { ...row, id: 'c', status: 'failed', error_code: 'entah' }]
  expect((await listSlideEdits('user-1', 'post-1', new Date())).map(({ id, status, errorCode }) => [id, status, errorCode]))
    .toEqual([['a', 'active', null], ['b', 'active', null], ['c', 'failed', 'server']])
})
