import 'server-only'
import sharp from 'sharp'
import { fetchImage } from './web-fetch'

/** Narrower than this, a news photo would be blown up more than twice: the cover is an AI picture instead. */
export const MIN_NEWS_PHOTO_WIDTH = 600
const MAX_BYTES = 12_000_000

/** The news photo's bytes when it is wide enough, else null. Public addresses only, as every remote file. */
export async function fetchNewsPhoto(url: string): Promise<Buffer | null> {
  const { bytes } = await fetchImage(url, MAX_BYTES)
  const { width = 0, height = 0 } = await sharp(bytes).metadata()
  return width >= MIN_NEWS_PHOTO_WIDTH && height >= MIN_NEWS_PHOTO_WIDTH / 2 ? Buffer.from(bytes) : null
}

/** A cover slot: its size, and how many of its top pixels lie above the page. */
export interface CoverSlot { width: number; height: number; top: number }

/** The photo takes this share of a tall cover's width as its height (3:2); the AI draws what lies below. */
const PHOTO_RATIO = 2 / 3
/** The photo's lower edge fades into the drawn part over this many pixels. */
const FEATHER = 110
/** What the image model gets and returns: 4:5, small enough for 9Router's 1 MB request limit. */
const CANVAS = { width: 1088, height: 1360, size: '1088x1360' }

/** The photo's height on the cover: 3:2 on a tall slot, all of a slot about as wide as a photo. */
export function photoHeight({ width, height, top }: CoverSlot): number {
  const visible = Math.round(height - top)
  const natural = Math.round(width * PHOTO_RATIO)
  return visible <= natural * 1.2 ? visible : natural
}

/** The outlet's photo at `width`×`height`, enlarged with lanczos3, its contrast evened out a little and sharpened. */
function sharpPhoto(photo: Buffer, width: number, height: number): Promise<Buffer> {
  return sharp(photo).rotate().resize(width, height, { fit: 'cover', position: sharp.strategy.attention, kernel: 'lanczos3' })
    .linear(1.04, -4).modulate({ saturation: 1.06 }).sharpen({ sigma: 1 }).jpeg({ quality: 92 }).toBuffer()
}

export const EXTEND_PROMPT = [
  'The top half of this canvas is a finished news photograph. The blurred area below it is unfinished.',
  'Continue the photograph downward into the blurred area so the whole canvas reads as one tall photograph: same place, same light, same lens, same colours, sharp and natural.',
  'Keep the photograph at the top exactly as it is: same position, same size, same people, same objects.',
  'In the new area show only plain surroundings: floor, table, wall, road, fabric or soft out-of-focus background that fits the photo. Let it get calmer and darker towards the bottom, where a text card will cover it.',
  'Where a person is cut off by the lower edge of the photograph, let the new area fall into soft shadow and blur there. Do not draw new people, faces, hands or body parts.',
  'No text, letters, numbers, logos, watermarks, frames or borders.',
].join('\n')

/**
 * The cover's picture from the outlet's photo. On a tall slot the photo fills the top and `extend` (the image model)
 * draws its surroundings below; the photo's own pixels are then laid back over the top with a soft lower edge, so the
 * people and the event in it stay exactly as photographed. `extended` is false when the photo fills the slot alone or
 * the model failed: below the photo lies a blurred, darkened copy of it then.
 */
export async function newsCover(
  photo: Buffer,
  slot: CoverSlot,
  extend: ((prompt: string, image: string, size: string) => Promise<Buffer>) | null,
  onError: (error: unknown) => void = () => {},
): Promise<{ image: Buffer; extended: boolean }> {
  const w = Math.round(slot.width)
  const h = Math.round(slot.height)
  const top = Math.max(0, Math.round(slot.top))
  const visible = h - top
  const tall = photoHeight({ width: w, height: h, top })
  const own = await sharpPhoto(photo, w, tall)
  const backdrop = () => sharp(photo).rotate().resize(w, h, { fit: 'cover', position: 'centre' }).blur(28).modulate({ brightness: 0.55 }).toBuffer()
  if (tall >= visible) {
    return { image: await sharp(await backdrop()).composite([{ input: own, left: 0, top }]).jpeg({ quality: 90 }).toBuffer(), extended: false }
  }
  let drawn: Buffer | null = null
  if (extend) {
    try {
      drawn = await extend(EXTEND_PROMPT, await unfinishedCanvas(own, w, tall), CANVAS.size)
    } catch (error) {
      onError(error)
    }
  }
  if (!drawn) {
    return { image: await sharp(await backdrop()).composite([{ input: own, left: 0, top }]).jpeg({ quality: 90 }).toBuffer(), extended: false }
  }
  // The canvas is 4:5; the slot shows its upper part, at the same scale as the photo it was given.
  const scaled = await sharp(drawn).resize(w, Math.round(w * CANVAS.height / CANVAS.width), { fit: 'cover', position: 'top', kernel: 'lanczos3' }).toBuffer()
  const { height: scaledHeight = visible } = await sharp(scaled).metadata()
  const lower = scaledHeight >= visible
    ? await sharp(scaled).extract({ left: 0, top: 0, width: w, height: visible }).toBuffer()
    : await sharp(scaled).resize(w, visible, { fit: 'cover', position: 'top' }).toBuffer()
  const fade = Math.min(FEATHER, Math.round(tall / 4))
  const mask = Buffer.from(`<svg width="${w}" height="${tall}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="${(tall - fade) / tall}" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <rect width="${w}" height="${tall}" fill="url(#g)"/></svg>`)
  const faded = await sharp(own).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer()
  const image = await sharp(await backdrop())
    .composite([{ input: lower, left: 0, top }, { input: faded, left: 0, top }])
    .jpeg({ quality: 90 }).toBuffer()
  return { image, extended: true }
}

/** A drawn cover picture (4:5) in its slot: all of it on the page, none lost above its top edge. */
export async function drawnCover(picture: Buffer, slot: CoverSlot): Promise<Buffer> {
  const width = Math.round(slot.width)
  const top = Math.max(0, Math.round(slot.top))
  const height = Math.round(slot.height) - top
  return sharp(await sharp(picture).resize(width, height, { fit: 'cover', position: 'top', kernel: 'lanczos3' }).toBuffer())
    .extend({ top, extendWith: 'copy' }).jpeg({ quality: 90 }).toBuffer()
}

/** The photo on top of a 4:5 canvas over a blur of its own lower part, as a data URL for the image model. */
async function unfinishedCanvas(own: Buffer, width: number, tall: number): Promise<string> {
  const height = Math.round(CANVAS.width * tall / width)
  const top = await sharp(own).resize(CANVAS.width, height, { fit: 'fill' }).toBuffer()
  const below = CANVAS.height - height
  const strip = Math.max(1, Math.round(height / 4))
  const blurred = await sharp(await sharp(top).extract({ left: 0, top: height - strip, width: CANVAS.width, height: strip }).toBuffer())
    .resize(CANVAS.width, below, { fit: 'fill' }).blur(30).toBuffer()
  const canvas = await sharp({ create: { width: CANVAS.width, height: CANVAS.height, channels: 3, background: '#777' } })
    .composite([{ input: top, left: 0, top: 0 }, { input: blurred, left: 0, top: height }]).jpeg({ quality: 88 }).toBuffer()
  return `data:image/jpeg;base64,${canvas.toString('base64')}`
}
