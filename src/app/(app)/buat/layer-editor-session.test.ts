import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSlideLayersAction, saveSlideLayersAction } from './layer-actions'
import { cachedLayers, forgetLayers, loadLayers, saveInBackground, savesSettled, saveState } from './layer-editor-session'

vi.mock('./layer-actions', () => ({ loadSlideLayersAction: vi.fn(), saveSlideLayersAction: vi.fn() }))

const POST = '22222222-2222-4222-8222-000000000001'
const stored = (assetId: string) => ({ doc: null, assetId, version: 1 }) as never

beforeEach(() => {
  vi.mocked(loadSlideLayersAction).mockReset()
  vi.mocked(saveSlideLayersAction).mockReset()
  forgetLayers()
})

describe('loadLayers', () => {
  it('fetches a slide once and keeps it for an instant open', async () => {
    vi.mocked(loadSlideLayersAction).mockResolvedValue(stored('a'))
    await Promise.all([loadLayers(POST, 'a'), loadLayers(POST, 'a')])
    expect(loadSlideLayersAction).toHaveBeenCalledTimes(1)
    expect(cachedLayers('a')).toEqual(stored('a'))
  })

  it('asks again after a failed fetch', async () => {
    vi.mocked(loadSlideLayersAction).mockResolvedValueOnce({ error: 'offline' } as never).mockResolvedValueOnce(stored('a'))
    expect(await loadLayers(POST, 'a')).toEqual({ error: 'offline' })
    expect(cachedLayers('a')).toBeUndefined()
    expect(await loadLayers(POST, 'a')).toEqual(stored('a'))
  })
})

describe('saveInBackground', () => {
  it('saves one page at a time and moves its preview to the new picture', async () => {
    const order: string[] = []
    vi.mocked(saveSlideLayersAction).mockImplementation(async (form) => {
      order.push(String((form as FormData).get('id')))
      return { assetId: `${(form as FormData).get('id')}-new` } as never
    })
    vi.mocked(loadSlideLayersAction).mockImplementation(async ({ assetId }) => stored(assetId))
    const onSaved = vi.fn()
    const form = (id: string) => async () => { const f = new FormData(); f.set('id', id); return f }

    saveInBackground({ postId: POST, assetId: 'a', build: form('a'), preview: 'data:a', failed: 'failed', onSaved })
    saveInBackground({ postId: POST, assetId: 'b', build: form('b'), preview: 'data:b', failed: 'failed', onSaved })
    expect([...saveState().saving]).toEqual(['a', 'b'])
    expect(saveState().previews.get('a')).toBe('data:a')

    await savesSettled()
    expect(order).toEqual(['a', 'b'])
    expect(saveState().saving.size).toBe(0)
    expect(saveState().previews.get('a-new')).toBe('data:a')
    expect(cachedLayers('b-new')).toEqual(stored('b-new'))
    expect(onSaved).toHaveBeenCalledTimes(2)
  })

  it('reports a failed save and drops its preview, so the page shows what the server has', async () => {
    const onSaved = vi.fn()
    saveInBackground({
      postId: POST, assetId: 'c', preview: 'data:c', failed: 'failed', onSaved,
      build: async () => { throw new Error('Gambar terlalu besar.') },
    })
    await savesSettled()
    expect(saveState().error).toEqual({ assetId: 'c', message: 'Gambar terlalu besar.' })
    expect(saveState().saving.has('c')).toBe(false)
    expect(saveState().previews.has('c')).toBe(false)
    expect(saveSlideLayersAction).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })
})
