import { beforeEach, expect, it, vi } from 'vitest'
import { createAsset } from './assets'
import type { ContentJob } from './content-jobs'
import { savePost } from './posts'
import { deleteUnused, finishAutoLayers } from './slide-layers'
import { saveSlides } from './template-job'
import type { RenderedSlide } from './template-render'

vi.mock('./assets', async original => ({ ...await original<typeof import('./assets')>(), createAsset: vi.fn() }))
vi.mock('./posts', async original => ({ ...await original<typeof import('./posts')>(), savePost: vi.fn() }))
vi.mock('./slide-layers', async original => ({ ...await original<typeof import('./slide-layers')>(), deleteUnused: vi.fn(), finishAutoLayers: vi.fn() }))

const job = { user_id: 'user', account_id: 'account', post_id: 'post' } as ContentJob
const slide = { full: Buffer.from('full'), background: Buffer.from('background'), doc: { v: 1, width: 1080, height: 1350, layers: [] } } as unknown as RenderedSlide

beforeEach(() => {
  vi.clearAllMocks()
  let next = 0
  vi.mocked(createAsset).mockImplementation(async () => ({ id: `a${next++}` }) as never)
})

it('stores a finished template or Boost FYP slide as an AI result, so it stays out of the own photos in Aset', async () => {
  await saveSlides(job, 'Halo', [slide, slide], 'id')
  expect(vi.mocked(createAsset).mock.calls.map(([, , , , options]) => [options?.origin, options?.layer ?? false]))
    .toEqual([['ai', false], ['upload', true], ['ai', false], ['upload', true]])
  expect(savePost).toHaveBeenCalledWith('user', expect.objectContaining({ id: 'post', assetIds: ['a0', 'a2'] }), 'id')
  expect(vi.mocked(finishAutoLayers).mock.calls.map(([, input]) => [input.assetId, input.baseAssetId])).toEqual([['a0', 'a1'], ['a2', 'a3']])
  expect(deleteUnused).not.toHaveBeenCalled()
})
