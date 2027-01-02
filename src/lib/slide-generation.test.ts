import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runLogged } from './ai'
import { RouterApiError } from './nine-router'
import { isTransientSlideError, MAX_SLIDE_ATTEMPTS, processSlide, storeSlideImage } from './slide-generation'
import { failSlide, requeueSlide, SlideError, type ClaimedSlide } from './slides'
import { GenerationCancelled, slideAttemptActive } from './generation-cancellation'
import { drawImage, PhotoAreaMissing, polaSlide } from './image-ai'
import { createAsset, loadAssetBytes } from './assets'
import { loadLogoStamp } from './brand'
import { stampLogo } from './logo-stamp'
import { padToFormat, toSlideJpeg } from './slide-image'
import { getPost } from './posts'
import { postLook } from './content-jobs'
import { attachSlide, findSlideAsset, listUnfinishedSlides } from './slides'
import { POLA_LOGO_AREA } from './pola-gpt'

vi.mock('./ai', () => ({ runLogged: vi.fn(), aiErrorMessage: () => 'AI gagal.' }))
vi.mock('./app-settings', () => ({ imageModel: vi.fn(async () => 'image-model') }))
vi.mock('./assets', () => ({ createAsset: vi.fn(), loadAssetBytes: vi.fn() }))
vi.mock('./image-ai', () => ({
  PhotoAreaMissing: class PhotoAreaMissing extends Error {},
  drawImage: vi.fn(),
  polaSlide: vi.fn(() => null),
  imageLog: vi.fn(),
  imageErrorMessage: (error: unknown) => (error instanceof Error ? error.message : 'gagal'),
}))
vi.mock('./posts', () => ({ getPost: vi.fn() }))
vi.mock('./content-jobs', () => ({ postLook: vi.fn(async () => ({})) }))
vi.mock('./post-charge', () => ({ returnPostCharge: vi.fn() }))
vi.mock('./brand', () => ({ loadLogoStamp: vi.fn() }))
vi.mock('./logo-stamp', () => ({ stampLogo: vi.fn() }))
vi.mock('./generation-cancellation', async (original) => ({ ...(await original<typeof import('./generation-cancellation')>()), slideAttemptActive: vi.fn() }))
vi.mock('./slide-image', () => ({ padToFormat: vi.fn(), toReferenceDataUrl: vi.fn(async () => 'data:ref'), toSlideJpeg: vi.fn() }))
vi.mock('./slides', async (importOriginal) => ({
  SlideError: (await importOriginal<typeof import('./slides')>()).SlideError,
  attachSlide: vi.fn(),
  claimSlideAgain: vi.fn(),
  failSlide: vi.fn(),
  findSlideAsset: vi.fn(),
  listUnfinishedSlides: vi.fn(),
  requeueSlide: vi.fn(),
}))

const claimed = (attemptCount: number): ClaimedSlide => ({
  lease: 'attempt-lease',
  userId: 'user-1',
  accountId: 'ig-1',
  attemptCount,
  slide: {
    id: 'slide-1',
    postId: 'post-1',
    position: 0,
    headline: 'Judul',
    scene: 'Meja kopi',
    format: '4:5',
    role: 'cover',
    referenceImageId: null,
    example: null,
    productGroupIds: [],
    photoIds: [],
    includeLogo: false,
    attachmentPath: null,
    attachmentNote: '',
    status: 'generating',
    error: null,
  },
})

beforeEach(() => {
  vi.mocked(slideAttemptActive).mockReset().mockResolvedValue(true)
  vi.mocked(runLogged).mockReset()
  vi.mocked(failSlide).mockReset()
  vi.mocked(requeueSlide).mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('storeSlideImage', () => {
  const drawn = { bytes: new Uint8Array([1]), marks: { marks: [], slide: null, handle: null } } as never
  const logo = { bytes: new Uint8Array([9]), placement: { position: 'top-left', size: 'small' } as const }
  const stamped = new Uint8Array([1, 9])

  beforeEach(() => {
    vi.mocked(loadLogoStamp).mockReset().mockResolvedValue(logo)
    vi.mocked(stampLogo).mockReset().mockResolvedValue(stamped)
    vi.mocked(toSlideJpeg).mockReset().mockResolvedValue({ bytes: new Uint8Array([2]), width: 1080, height: 1350 })
    vi.mocked(createAsset).mockReset().mockResolvedValue({ id: 'asset-1' } as never)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('stamps the brand logo at its place before the slide is stored', async () => {
    await expect(storeSlideImage('user-1', 'ig-1', drawn, '4:5', true)).resolves.toBe('asset-1')

    expect(loadLogoStamp).toHaveBeenCalledWith('user-1', 'ig-1')
    expect(stampLogo).toHaveBeenCalledWith(new Uint8Array([1]), '4:5', logo.bytes, logo.placement, undefined)
    expect(toSlideJpeg).toHaveBeenCalledWith(stamped, '4:5')
  })

  it('stores the slide as drawn without the logo: not asked for, no logo in the kit, or no account', async () => {
    await storeSlideImage('user-1', 'ig-1', drawn, '4:5')
    expect(loadLogoStamp).not.toHaveBeenCalled()

    vi.mocked(loadLogoStamp).mockResolvedValue(null)
    await storeSlideImage('user-1', 'ig-1', drawn, '4:5', true)
    await storeSlideImage('user-1', null, drawn, '4:5', true)

    expect(stampLogo).not.toHaveBeenCalled()
    expect(toSlideJpeg).toHaveBeenLastCalledWith(new Uint8Array([1]), '4:5')
  })

  it('keeps the slide when the logo cannot be stamped', async () => {
    vi.mocked(stampLogo).mockRejectedValue(new Error('logo rusak'))

    await expect(storeSlideImage('user-1', 'ig-1', drawn, '4:5', true)).resolves.toBe('asset-1')
    expect(toSlideJpeg).toHaveBeenCalledWith(new Uint8Array([1]), '4:5')
  })

  it('fits a pola slide whole and puts the logo in its top-left area', async () => {
    const padded = new Uint8Array([7])
    vi.mocked(padToFormat).mockReset().mockResolvedValue(padded)

    await storeSlideImage('user-1', 'ig-1', { ...(drawn as object), pola: true } as never, '4:5', true)

    expect(padToFormat).toHaveBeenCalledWith(new Uint8Array([1]), '4:5', 0)
    expect(stampLogo).toHaveBeenCalledWith(padded, '4:5', logo.bytes, logo.placement, POLA_LOGO_AREA)
  })
})

describe('isTransientSlideError', () => {
  it('retries timeouts, throttling and server errors only', () => {
    expect(isTransientSlideError(new RouterApiError('timeout', 0))).toBe(true)
    expect(isTransientSlideError(new RouterApiError('quota', 429))).toBe(true)
    expect(isTransientSlideError(new RouterApiError('down', 502))).toBe(true)
    // One account the provider switched off: another channel may well draw it.
    expect(isTransientSlideError(new RouterApiError('account disabled', 403))).toBe(true)
    // No place for the owner's photo: drawn again, never finished with a made-up picture.
    expect(isTransientSlideError(new PhotoAreaMissing())).toBe(true)
    expect(isTransientSlideError(new RouterApiError('bad model', 400))).toBe(false)
    expect(isTransientSlideError(new SlideError('Post tidak ditemukan.'))).toBe(false)
  })
})

describe('processSlide', () => {
  it('stops a cancelled attempt without retrying it', async () => {
    vi.mocked(slideAttemptActive).mockResolvedValue(false)
    await processSlide(claimed(1))
    expect(runLogged).not.toHaveBeenCalled()
    expect(failSlide).not.toHaveBeenCalled()
    expect(requeueSlide).not.toHaveBeenCalled()
  })

  it('discards an image returned after cancellation before storing or attaching it', async () => {
    vi.mocked(runLogged).mockImplementation(async (_user, _task, _input, ask) => ask())
    vi.mocked(getPost).mockResolvedValue({ media: [] } as never)
    vi.mocked(listUnfinishedSlides).mockResolvedValue([claimed(1).slide])
    vi.mocked(drawImage).mockImplementation(async () => {
      vi.mocked(slideAttemptActive).mockResolvedValue(false)
      return { bytes: new Uint8Array(), prompt: '', sent: [], skipped: [] } as never
    })
    await processSlide(claimed(1))
    expect(createAsset).not.toHaveBeenCalled()
    expect(attachSlide).not.toHaveBeenCalled()
    expect(failSlide).not.toHaveBeenCalled()
    expect(requeueSlide).not.toHaveBeenCalled()
  })

  it("draws with the queued slide's own account, not the one connected now", async () => {
    vi.mocked(runLogged).mockImplementation(async (_user, _task, _input, ask) => ask())
    vi.mocked(getPost).mockResolvedValue({ media: [] } as never)
    vi.mocked(listUnfinishedSlides).mockResolvedValue([claimed(1).slide])
    vi.mocked(drawImage).mockReset().mockImplementation(async () => {
      vi.mocked(slideAttemptActive).mockResolvedValue(false)
      return { bytes: new Uint8Array(), prompt: '', sent: [], skipped: [] } as never
    })
    await processSlide({ ...claimed(1), accountId: 'ig-queued' })
    expect(vi.mocked(drawImage).mock.calls[0].slice(0, 2)).toEqual(['user-1', 'ig-queued'])
  })

  it('draws in the palette and the style the owner picked for the post', async () => {
    vi.mocked(runLogged).mockImplementation(async (_user, _task, _input, ask) => ask())
    vi.mocked(getPost).mockResolvedValue({ media: [] } as never)
    vi.mocked(listUnfinishedSlides).mockResolvedValue([claimed(1).slide])
    vi.mocked(postLook).mockResolvedValueOnce({ palette: 'hijauSage', style: 'bold', language: 'en' })
    vi.mocked(drawImage).mockReset().mockImplementation(async () => {
      vi.mocked(slideAttemptActive).mockResolvedValue(false)
      return { bytes: new Uint8Array(), prompt: '', sent: [], skipped: [] } as never
    })
    await processSlide(claimed(1))
    expect(vi.mocked(postLook)).toHaveBeenCalledWith('user-1', claimed(1).slide.postId)
    expect(vi.mocked(drawImage).mock.calls[0][2].palette).toBe('hijauSage')
    expect(vi.mocked(drawImage).mock.calls[0][2].style).toBe('bold')
    expect(vi.mocked(drawImage).mock.calls[0][2].language).toBe('en')
  })

  it('gives a later pola slide the finished cover to match', async () => {
    vi.mocked(runLogged).mockImplementation(async (_user, _task, _input, ask) => ask())
    vi.mocked(getPost).mockResolvedValue({ id: 'post-1', media: [{ assetId: 'cover-asset' }] } as never)
    const cta = { ...claimed(1).slide, position: 3, role: 'cta' as const }
    vi.mocked(listUnfinishedSlides).mockResolvedValue([cta, cta, cta])
    vi.mocked(polaSlide).mockReturnValueOnce({ role: 'cta' } as never)
    vi.mocked(findSlideAsset).mockReset().mockResolvedValue({ id: 'cover-asset' } as never)
    vi.mocked(loadAssetBytes).mockResolvedValue(new Uint8Array([3]) as never)
    vi.mocked(drawImage).mockReset().mockImplementation(async () => {
      vi.mocked(slideAttemptActive).mockResolvedValue(false)
      return { bytes: new Uint8Array(), prompt: '', sent: [], skipped: [] } as never
    })
    await processSlide({ ...claimed(1), slide: cta })
    expect(findSlideAsset).toHaveBeenCalledWith('user-1', 'post-1', 'cover', ['cover-asset'], null)
    expect(vi.mocked(drawImage).mock.calls[0][2].siblingImage).toBe('data:ref')
  })

  it('does not classify explicit cancellation as a transient provider failure', () => {
    expect(isTransientSlideError(new GenerationCancelled())).toBe(false)
  })

  it('leaves a made slide alone', async () => {
    vi.mocked(runLogged).mockResolvedValue(undefined)
    await processSlide(claimed(1))
    expect(requeueSlide).not.toHaveBeenCalled()
    expect(failSlide).not.toHaveBeenCalled()
  })

  it('puts a slide back in the queue after a passing failure', async () => {
    vi.mocked(runLogged).mockRejectedValue(new RouterApiError('Layanan sibuk', 503))
    await processSlide(claimed(1))
    expect(requeueSlide).toHaveBeenCalledWith('slide-1', 'Layanan sibuk', 10_000, 'attempt-lease')
    await processSlide(claimed(2))
    expect(requeueSlide).toHaveBeenLastCalledWith('slide-1', 'Layanan sibuk', 30_000, 'attempt-lease')
    expect(failSlide).not.toHaveBeenCalled()
  })

  it('fails the slide on the last attempt', async () => {
    vi.mocked(runLogged).mockRejectedValue(new RouterApiError('Layanan sibuk', 503))
    await processSlide(claimed(MAX_SLIDE_ATTEMPTS))
    expect(failSlide).toHaveBeenCalledWith('slide-1', 'Layanan sibuk', 'attempt-lease')
    expect(requeueSlide).not.toHaveBeenCalled()
  })

  it('fails a lasting failure at once', async () => {
    vi.mocked(runLogged).mockRejectedValue(new SlideError('Post tidak ditemukan.'))
    await processSlide(claimed(1))
    expect(failSlide).toHaveBeenCalledWith('slide-1', 'Post tidak ditemukan.', 'attempt-lease')
    expect(requeueSlide).not.toHaveBeenCalled()
  })
})
