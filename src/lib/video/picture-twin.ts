import sharp from 'sharp'

/** Short side a picture is compared at, and the middle part of one that is looked for in the other. */
const SIDE = 64
const PATCH = 28
/** How much smaller the one may stand inside the other: from a tight crop up to the same size. */
const SCALES = Array.from({ length: 13 }, (_, step) => 0.44 * 1.083 ** step)
/** How alike the two parts have to be, 1 being the same. In five real reels the same photo measured 0.83 and up, two different ones 0.63 at most. */
const ALIKE = 0.72
/** Below this spread of brightness a part is sky or wall, which looks like any other. */
const FLAT = 4
/** Blur, in pixels at the compared size, that leaves only the slow changes of light. */
const SLOW = 3

interface Grey { data: Float32Array; width: number; height: number }
/** One picture at every size it is looked for, and at the size others are looked for in it. */
export interface PictureLook { whole: Grey; parts: { patch: Float32Array; mirrored: Float32Array }[] }

/** Brightness without its slow changes: two bright things on a dark ground are not the same photo, two with the same edges are. */
const greyAt = async (bytes: Buffer, side: number): Promise<Grey> => {
  const { data, info: { width, height } } = await sharp(bytes).resize(side, side, { fit: 'outside' }).greyscale().raw().toBuffer({ resolveWithObject: true })
  const slow = await sharp(data, { raw: { width, height, channels: 1 } }).blur(SLOW).greyscale().raw().toBuffer()
  return { data: Float32Array.from(data, (value, at) => value - slow[at]), width, height }
}

/** The part at x, y with its mean taken off and its length 1, so that a product of two is how alike they are; null for a flat one. */
function partOf({ data, width }: Grey, left: number, top: number): Float32Array | null {
  const part = new Float32Array(PATCH * PATCH)
  let sum = 0
  for (let y = 0, at = 0; y < PATCH; y++) for (let x = 0; x < PATCH; x++, at++) sum += part[at] = data[(top + y) * width + left + x]
  const mean = sum / part.length
  let square = 0
  for (let at = 0; at < part.length; at++) square += (part[at] -= mean) ** 2
  if (Math.sqrt(square / part.length) < FLAT) return null
  const length = Math.sqrt(square)
  for (let at = 0; at < part.length; at++) part[at] /= length
  return part
}
const mirror = (part: Float32Array) => part.map((_, at) => part[at - (at % PATCH) + PATCH - 1 - (at % PATCH)])

export async function lookOf(picture: Buffer | string): Promise<PictureLook> {
  const small = await sharp(picture).rotate().resize(SIDE * 3, SIDE * 3, { fit: 'outside', withoutEnlargement: true }).png().toBuffer()
  const parts: PictureLook['parts'] = []
  for (const scale of SCALES) {
    const grey = await greyAt(small, Math.max(PATCH, Math.round(SIDE * scale)))
    const patch = partOf(grey, (grey.width - PATCH) >> 1, (grey.height - PATCH) >> 1)
    if (patch) parts.push({ patch, mirrored: mirror(patch) })
  }
  return { whole: await greyAt(small, SIDE), parts }
}

/** Every other pixel of every other row: enough to tell a place that isn't it, four times as fast. */
const SOME = Array.from({ length: PATCH * PATCH }, (_, at) => at).filter((at) => at % 2 === 0 && Math.floor(at / PATCH) % 2 === 0)
const LIKELY = 0.45
const dot = (one: Float32Array, other: Float32Array) => {
  let rough = 0
  for (const at of SOME) rough += one[at] * other[at]
  if (rough * 4 < LIKELY) return 0
  let sum = 0
  for (let at = 0; at < one.length; at++) sum += one[at] * other[at]
  return sum
}

function bestIn({ parts }: PictureLook, { whole }: PictureLook): number {
  const at = (left: number, top: number) => {
    const here = left >= 0 && top >= 0 && left + PATCH <= whole.width && top + PATCH <= whole.height ? partOf(whole, left, top) : null
    return here ? Math.max(...parts.flatMap(({ patch, mirrored }) => [dot(here, patch), dot(here, mirrored)]), 0) : 0
  }
  let best = { found: 0, left: 0, top: 0 }
  for (let top = 0; top + PATCH <= whole.height; top += 2) {
    for (let left = 0; left + PATCH <= whole.width; left += 2) {
      const found = at(left, top)
      if (found > best.found) best = { found, left, top }
    }
  }
  // The best place may lie between two steps.
  const { found, left, top } = best
  return found ? Math.max(found, ...[-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => at(left + x, top + y)))) : 0
}

/** How much the middle of one picture is found back in the other, at any size and also mirrored: 1 for the same photo. */
export const likeness = (one: PictureLook, other: PictureLook): number => Math.max(bestIn(one, other), bestIn(other, one))

/** The same photo: from another address, cut differently, turned into another size or mirrored. */
export const isTwin = (one: PictureLook, other: PictureLook): boolean => likeness(one, other) >= ALIKE
