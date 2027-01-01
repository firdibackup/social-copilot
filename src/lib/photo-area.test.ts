import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { photoKey, placePhotos } from './photo-area'

const WIDTH = 400
const HEIGHT = 500

/** A slide as the image model returns it: an SVG on a white page, with the small errors of a JPEG. */
const slide = async (svg: string) => new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect width="100%" height="100%" fill="#fff"/>${svg}</svg>`)).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer())
const photo = async (colour: string, width = 300, height = 300) => new Uint8Array(await sharp({ create: { width, height, channels: 3, background: colour } }).png().toBuffer())
const pixel = async (bytes: Uint8Array, x: number, y: number) => [...await sharp(bytes).extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer()]
const near = (colour: number[], expected: number[], by = 8) => expect(Math.max(...colour.map((value, at) => Math.abs(value - expected[at])))).toBeLessThanOrEqual(by)

describe('photoKey', () => {
  it('is green, unless the slide itself is green', () => {
    expect(photoKey([])).toBe('green')
    expect(photoKey(['#151515', '#FFFFFF', '#C8102E'])).toBe('green')
    expect(photoKey(['#1F7A3D', '#FFFFFF'])).toBe('magenta')
  })
})

describe('placePhotos', () => {
  it('puts the photo itself in the painted place and leaves the rest of the slide as it was', async () => {
    const placed = await placePhotos(await slide('<rect x="40" y="200" width="320" height="260" fill="#08F312"/><rect x="100" y="300" width="80" height="60" fill="#202020"/><rect x="40" y="40" width="200" height="40" fill="#C8102E"/>'), [await photo('#336699')], 'green')
    expect(placed?.areas).toHaveLength(1)
    const { bytes } = placed!
    near(await pixel(bytes, 60, 250), [0x33, 0x66, 0x99])
    near(await pixel(bytes, 350, 450), [0x33, 0x66, 0x99])
    near(await pixel(bytes, 140, 330), [0x20, 0x20, 0x20])
    near(await pixel(bytes, 100, 60), [0xc8, 0x10, 0x2e])
    near(await pixel(bytes, 20, 300), [255, 255, 255])
  })

  it('leaves none of the key colour behind, also where a fade for the text lies over the photo', async () => {
    const fade = '<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>'
    const { bytes } = (await placePhotos(await slide(`${fade}<rect width="400" height="500" fill="#00FF00"/><rect width="400" height="250" fill="url(#f)"/>`), [await photo('#804020')], 'green'))!
    const { data } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true })
    let worst = 0
    for (let at = 0; at < data.length; at += 3) worst = Math.max(worst, data[at + 1] - Math.max(data[at], data[at + 2]))
    expect(worst).toBeLessThan(12)
    near(await pixel(bytes, 200, 400), [0x80, 0x40, 0x20])
    // Halfway the fade the photo shows half.
    near(await pixel(bytes, 200, 125), [0xc0, 0xa0, 0x90], 16)
  })

  it('leaves no green rim around a photo on a coloured background', async () => {
    const svg = '<rect width="400" height="500" fill="#B8A591"/><rect x="150" y="100" width="210" height="300" rx="30" fill="#00FF00"/>'
    const page = new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500">${svg}</svg>`)).jpeg({ quality: 85 }).toBuffer())
    const { bytes } = (await placePhotos(page, [await photo('#6080C0')], 'green'))!
    const { data } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true })
    // Background and photo both hold at least 19 less green than their strongest colour.
    let worst = -255
    for (let at = 0; at < data.length; at += 3) worst = Math.max(worst, data[at + 1] - Math.max(data[at], data[at + 2]))
    expect(worst).toBeLessThanOrEqual(0)
    near(await pixel(bytes, 250, 250), [0x60, 0x80, 0xc0])
    near(await pixel(bytes, 50, 50), [0xb8, 0xa5, 0x91])
  })

  it('gives each place its own photo, in reading order', async () => {
    const placed = await placePhotos(await slide('<rect x="210" y="105" width="170" height="200" fill="#00FF00"/><rect x="20" y="100" width="170" height="200" fill="#00FF00"/>'), [await photo('#AA0000'), await photo('#0000AA')], 'green')
    expect(placed?.areas).toHaveLength(2)
    near(await pixel(placed!.bytes, 100, 200), [0xaa, 0, 0])
    near(await pixel(placed!.bytes, 300, 200), [0, 0, 0xaa])
  })

  it('finds no place on a slide the model filled with a picture of its own, even one with a garden', async () => {
    expect(await placePhotos(await slide('<rect y="200" width="400" height="300" fill="#4E7A3A"/>'), [await photo('#336699')], 'green')).toBeNull()
    expect(await placePhotos(await slide('<rect x="10" y="10" width="40" height="40" fill="#00FF00"/>'), [await photo('#336699')], 'green')).toBeNull()
  })
})
