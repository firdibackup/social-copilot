/**
 * What a reel does with a photo wider than the screen: fill 9:16 and pan across its subject, or show it large in a
 * designed frame. Never the blurred bands above and below.
 */
import sharp from 'sharp'
import { pictureFlaw } from '../../picture-flaw'

/** `aspect`: the frame's width over its height. */
export type WideFit = { fill: true } | { aspect: number }

/** A picture no wider than this is nearly upright: filling the screen takes little off its sides. */
const UPRIGHT = 0.75
/** Pixels across the part that fills the screen, of the 1080 a phone shows; with fewer it looks out of focus. */
const SHARP_ACROSS = 540
/** A pan shows this much more than one upright part across. */
export const PAN_TRAVEL = 0.35
/** Of all the detail in the photo, the share the pan has to pass over: less, and its subject is left outside. */
const FILL_KEEPS = 0.6
/** The same for the crop to a frame. */
const FRAME_KEEPS = 0.6
const ASPECTS = [0.8, 1, 4 / 3]
const WIDEST = 16 / 9

/** How much detail each column of the picture holds; flat areas and noise count nothing. */
async function detail(source: string | Buffer): Promise<number[]> {
  const { data, info } = await sharp(source).rotate().resize({ width: 200 }).greyscale().raw().toBuffer({ resolveWithObject: true })
  const { width, height } = info
  return Array.from({ length: width }, (_, x) => {
    let sum = 0
    for (let y = 0; y < height - 1; y++) {
      const at = y * width + x
      const step = Math.abs(data[at] - data[at + width]) + (x < width - 1 ? Math.abs(data[at] - data[at + 1]) : 0)
      if (step > 12) sum += step
    }
    return sum
  })
}

/** The share of the detail inside a window `part` of the width wide, centred at `at` as far as the picture allows. */
function kept(columns: number[], part: number, at: number): number {
  const total = columns.reduce((sum, value) => sum + value, 0)
  if (part >= 1 || !total) return 1
  const wide = Math.round(columns.length * part)
  const from = Math.round(Math.min(columns.length - wide, Math.max(0, at * columns.length - wide / 2)))
  return columns.slice(from, from + wide).reduce((sum, value) => sum + value, 0) / total
}

export async function wideFit(source: string | Buffer, focus: { x: number; y: number }): Promise<WideFit> {
  const meta = await sharp(source).metadata()
  const turned = (meta.orientation ?? 1) >= 5
  const width = (turned ? meta.height : meta.width) ?? 0
  const height = (turned ? meta.width : meta.height) ?? 0
  const shape = width / height
  if (!width || !height) return { aspect: 1 }
  if (shape <= UPRIGHT) return { fill: true }
  const columns = await detail(source)
  const across = Math.min(width, Math.round(height * 9 / 16))
  if (across >= SHARP_ACROSS && kept(columns, across / width * (1 + PAN_TRAVEL), focus.x) >= FILL_KEEPS) {
    const upright = await sharp(source).rotate()
      .extract({ left: Math.round(Math.min(width - across, Math.max(0, focus.x * width - across / 2))), top: 0, width: across, height })
      .toBuffer()
    if (await pictureFlaw(upright) !== 'buram') return { fill: true }
  }
  // About 4:5, wider only as far as the subject asks for it.
  const aspect = ASPECTS.find((one) => kept(columns, one / shape, focus.x) >= FRAME_KEEPS)
  return { aspect: aspect ?? Math.min(WIDEST, Math.max(ASPECTS[0], Math.round(shape * 1000) / 1000)) }
}
