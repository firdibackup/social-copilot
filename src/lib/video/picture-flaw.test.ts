import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { isDim, isNight, pictureFlaw } from './picture-flaw'

const size = { width: 90, height: 160 }
/** Blocks of `block` pixels between two greys: `block` 1 is all detail, `blur` takes it away. */
async function picture(from: number, to: number, block = 6, blur = 0) {
  const pixels = Buffer.alloc(size.width * size.height * 3)
  for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) {
    const step = (Math.floor(x / block) * 7 + Math.floor(y / block) * 5) % 4
    pixels.fill(Math.round(from + (to - from) * step / 3), (y * size.width + x) * 3, (y * size.width + x) * 3 + 3)
  }
  const made = sharp(pixels, { raw: { ...size, channels: 3 } })
  return (blur ? made.blur(blur) : made).png().toBuffer()
}

describe('pictureFlaw', () => {
  it('asks more light of what opens or closes a reel, but not at night', async () => {
    const dim = await picture(40, 110)
    expect(await pictureFlaw(dim)).toBeNull()
    expect(await pictureFlaw(dim, { end: true })).toBe('gelap')
    expect(await pictureFlaw(dim, { end: true, night: true })).toBeNull()
    expect(await pictureFlaw(await picture(60, 220), { end: true })).toBeNull()
  })

  it('knows an empty, a dark and a blurred picture from a good one, without asking an AI', async () => {
    expect(await pictureFlaw(await picture(60, 220))).toBeNull()
    expect(await pictureFlaw(await picture(200, 204))).toBe('polos')
    expect(await pictureFlaw(await picture(5, 60))).toBe('gelap')
    expect(await pictureFlaw(await picture(60, 220, 6, 12))).not.toBeNull()
    // Dusk may stay in a story of grief.
    expect(await pictureFlaw(await picture(5, 90), { calm: true })).toBeNull()
  })

  it('lets a night sky be darker than a picture of the day, but never black', async () => {
    const sky = await picture(5, 100)
    expect(await pictureFlaw(sky)).toBe('gelap')
    expect(await pictureFlaw(sky, { night: isNight('Meteor streak over a rice field at night') })).toBeNull()
    expect(await pictureFlaw(await picture(5, 60), { night: true })).toBe('gelap')
    // A concert hall is dark in a photo, yet a drawing of one gets no starry sky.
    expect([isDim('Konser BTS di Jakarta'), isNight('Konser BTS di Jakarta')]).toEqual([true, false])
    expect(['Jar of night cream', 'Samsung Galaxy phone', 'Five star hotel lobby'].some(isNight)).toBe(false)
  })
})
