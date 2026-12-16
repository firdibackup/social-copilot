import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
import { drawnCover, fetchNewsPhoto, newsCover, photoHeight } from './boost-photo'
import { fetchImage } from './web-fetch'

vi.mock('server-only', () => ({}))
vi.mock('./web-fetch', () => ({ fetchImage: vi.fn() }))

const flat = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } }).jpeg().toBuffer()
const pixel = async (image: Buffer, left: number, top: number) =>
  [...await sharp(image).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer()]
/** kabar-terkini's cover slot: 120 of its pixels lie above the page. */
const SLOT = { width: 1080, height: 1470, top: 120 }

describe('photoHeight', () => {
  it('is 3:2 on a tall cover, and all of a slot about as wide as a photo', () => {
    expect(photoHeight(SLOT)).toBe(720)
    expect(photoHeight({ width: 1080, height: 760, top: 0 })).toBe(760)
  })
})

describe('newsCover', () => {
  it("keeps the photo on top and takes only what lies below from the model", async () => {
    const extend = vi.fn(async () => flat(1088, 1360, '#0000ff'))
    const { image, extended } = await newsCover(await flat(1200, 800, '#ff0000'), SLOT, extend)
    expect(extended).toBe(true)
    expect(await sharp(image).metadata()).toMatchObject({ width: 1080, height: 1470 })
    const [red, , blue] = await pixel(image, 540, 120 + 300)
    expect(red).toBeGreaterThan(200)
    expect(blue).toBeLessThan(60)
    const below = await pixel(image, 540, 120 + 1000)
    expect(below[2]).toBeGreaterThan(200)
    expect(below[0]).toBeLessThan(60)
  })

  it('falls back to a blurred copy when the model fails, and says so', async () => {
    const onError = vi.fn()
    const { image, extended } = await newsCover(await flat(1200, 800, '#ff0000'), SLOT, async () => { throw new Error('habis') }, onError)
    expect(extended).toBe(false)
    expect(onError).toHaveBeenCalledOnce()
    const below = await pixel(image, 540, 120 + 1000)
    expect(below[0]).toBeGreaterThan(100)
    expect(below[2]).toBeLessThan(60)
  })

  it('asks no model when the photo fills the slot', async () => {
    const extend = vi.fn()
    expect((await newsCover(await flat(1200, 800, '#ff0000'), { width: 1080, height: 760, top: 0 }, extend)).extended).toBe(false)
    expect(extend).not.toHaveBeenCalled()
  })
})

describe('fetchNewsPhoto', () => {
  it('refuses a thumbnail', async () => {
    vi.mocked(fetchImage).mockResolvedValueOnce({ bytes: await flat(300, 200, '#fff') } as never)
    expect(await fetchNewsPhoto('https://x.id/a.jpg')).toBeNull()
    vi.mocked(fetchImage).mockResolvedValueOnce({ bytes: await flat(850, 566, '#fff') } as never)
    expect(await fetchNewsPhoto('https://x.id/a.jpg')).toBeInstanceOf(Buffer)
  })
})

describe('drawnCover', () => {
  it('keeps the whole picture below the part of the slot that is off the page', async () => {
    const red = await sharp({ create: { width: 1088, height: 1360, channels: 3, background: '#0000ff' } })
      .composite([{ input: { create: { width: 1088, height: 100, channels: 3, background: '#ff0000' } }, left: 0, top: 0 }]).png().toBuffer()
    const cover = await drawnCover(red, { width: 1080, height: 1470, top: 120 })
    expect(await sharp(cover).metadata()).toMatchObject({ width: 1080, height: 1470, format: 'jpeg' })
    const { data } = await sharp(cover).extract({ left: 540, top: 190, width: 1, height: 40 }).raw().toBuffer({ resolveWithObject: true })
    expect(data[0]).toBeGreaterThan(200)
    expect(data[39 * 3 + 2]).toBeGreaterThan(200)
  })
})
