import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { isTwin, lookOf } from './picture-twin'

/** A made-up photo: a ground that runs from dark to light with as many things of its own on it as a photo has. */
function photo(seed: number, width = 960, height = 720): Promise<Buffer> {
  let state = seed
  const next = () => (state = (state * 16_807) % 2_147_483_647) / 2_147_483_647
  const things = Array.from({ length: 60 }, () => {
    const [x, y, size, grey] = [next() * width, next() * height, 25 + next() * 110, Math.round(next() * 255)]
    return next() > 0.5 ? `<circle cx="${x}" cy="${y}" r="${size / 1.6}" fill="rgb(${grey},${grey},${255 - grey})"/>` : `<rect x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size * 1.4}" fill="rgb(${grey},${255 - grey},${grey})" transform="rotate(${next() * 90} ${x} ${y})"/>`
  })
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><linearGradient id="g"><stop stop-color="#345"/><stop offset="1" stop-color="#cba"/></linearGradient><rect width="100%" height="100%" fill="url(#g)"/>${things.join('')}</svg>`)).png().toBuffer()
}

describe('isTwin', () => {
  it('knows a photo again in another size, quality, crop, tint or mirrored', async () => {
    const original = await photo(7)
    const look = await lookOf(original)
    const again = {
      small: sharp(original).resize(420).jpeg({ quality: 55 }),
      crop: sharp(original).extract({ left: 170, top: 60, width: 560, height: 600 }),
      upright: sharp(original).extract({ left: 280, top: 0, width: 405, height: 720 }),
      mirrored: sharp(original).flop(),
      lighter: sharp(original).modulate({ brightness: 1.15, saturation: 0.6 }),
    }
    for (const [name, copy] of Object.entries(again)) expect([name, isTwin(look, await lookOf(await copy.png().toBuffer()))]).toEqual([name, true])
  })

  it('keeps different photos apart, and takes a plain one for nobody\'s twin', async () => {
    const looks = await Promise.all([1, 2, 3, 4, 5].map(async (seed) => lookOf(await photo(seed * 911))))
    for (const [at, one] of looks.entries()) for (const other of looks.slice(at + 1)) expect(isTwin(one, other)).toBe(false)
    const plain = await lookOf(await sharp({ create: { width: 300, height: 500, channels: 3, background: '#99a' } }).png().toBuffer())
    expect(isTwin(plain, plain)).toBe(false)
  })
})
