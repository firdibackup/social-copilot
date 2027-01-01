import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { wideFit } from './wide'

/** A plain grey photo with sharp detail only in the given columns, each a share of the width. */
async function photo(width: number, height: number, busy: [from: number, to: number][]) {
  const data = Buffer.alloc(width * height * 3, 128)
  let seed = 7
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!busy.some(([from, to]) => x >= from * width && x < to * width)) continue
      seed = (seed * 48271) % 2147483647
      data.fill((x >> 4) % 2 === (y >> 4) % 2 ? seed % 60 : 195 + (seed % 60), (y * width + x) * 3, (y * width + x) * 3 + 3)
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } }).png().toBuffer()
}
const middle = { x: 0.5, y: 0.5 }

describe('a photo wider than the screen', () => {
  it('fills the screen when it is sharp enough and its subject fits the pan', async () => {
    expect(await wideFit(await photo(1920, 1080, [[0.4, 0.6]]), middle)).toEqual({ fill: true })
  })
  it('goes in a frame when filling the screen would leave it soft', async () => {
    expect(await wideFit(await photo(1080, 680, [[0.4, 0.6]]), middle)).toEqual({ aspect: 0.8 })
  })
  it('goes in a wider frame when its subjects stand far apart', async () => {
    const fit = await wideFit(await photo(1920, 1080, [[0.05, 0.25], [0.75, 0.95]]), middle)
    expect('aspect' in fit && fit.aspect).toBeGreaterThan(1)
  })
  it('fills with a photo that is nearly upright already', async () => {
    expect(await wideFit(await photo(720, 1000, [[0, 1]]), middle)).toEqual({ fill: true })
  })
})
