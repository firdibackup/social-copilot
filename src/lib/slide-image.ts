import 'server-only'
import sharp, { type Sharp } from 'sharp'
import { fitToInstagram, storedJpegAttempts, TARGET_STORED_BYTES, type StoredJpegAttempt } from './image'
import { IMAGE_FORMATS, type ImageFormat } from './image-options'

const JPEG_QUALITY = 90
/** Slides sent back to 9Router as references: small enough that another slide, a brand reference and the logo fit 1 MB. */
const REFERENCE_WIDTH = 640
const REFERENCE_QUALITY = 80
const SYSTEM_EDGE = 768
const SYSTEM_QUALITY = 72
const WEBSITE_QUALITY = 85
const PHOTO_MAX_EDGE = 1600
/** Above any photo the app takes; a small file declaring huge dimensions would otherwise be decoded in full. */
const MAX_INPUT_PIXELS = 40_000_000
const WEBSITE_MIN_EDGE = 240

/** The provider's bytes were not an image. */
export class SlideImageError extends Error {
  override name = 'SlideImageError'
}

export interface SlideImage {
  bytes: Uint8Array
  width: number
  height: number
}

/** `build` runs inside the try: sharp throws synchronously for empty bytes, e.g. from base64 that decodes to nothing. */
async function encode(build: () => Sharp): Promise<Buffer> {
  try {
    return await build().toBuffer()
  } catch (error) {
    throw new SlideImageError(error instanceof Error ? error.message : 'Gambar tidak bisa dibaca')
  }
}

/** A centre crop towards `aspect` (width / height) that takes at most `edgeTrim` of the cut side off each edge. */
async function trimTowards(png: Buffer, aspect: number, edgeTrim: number): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(png).metadata()
  const tall = width / height < aspect
  const side = tall ? height : width
  const cut = Math.min(Math.round(side - (tall ? width / aspect : height * aspect)), Math.floor(side * edgeTrim) * 2)
  if (cut < 2) return png
  const start = Math.floor(cut / 2)
  const region = tall ? { left: 0, top: start, width, height: height - cut } : { left: start, top: 0, width: width - cut, height }
  return encode(() => sharp(png).extract(region).png({ compressionLevel: 1 }))
}

const PROCESSING_ERROR = 'Foto tidak bisa diproses. Coba foto lain.'

async function encodeStoredJpeg(
  attempts: StoredJpegAttempt[],
  build: (attempt: StoredJpegAttempt) => Sharp,
): Promise<{ data: Buffer; attempt: StoredJpegAttempt }> {
  for (const attempt of attempts) {
    const data = await encode(() => build(attempt))
    if (data.length <= TARGET_STORED_BYTES) return { data, attempt }
  }
  throw new SlideImageError(PROCESSING_ERROR)
}

/**
 * The provider's image as an Instagram-ready JPEG of the format's exact size, whatever size and type it came in:
 * centre-cropped, white behind any transparency. This is the server's version of the browser's toInstagramJpeg.
 */
export async function toSlideJpeg(bytes: Uint8Array, format: ImageFormat): Promise<SlideImage> {
  const { width, height } = IMAGE_FORMATS[format]
  const { data, attempt } = await encodeStoredJpeg(storedJpegAttempts(width, height, JPEG_QUALITY / 100, true), ({ width, height, quality }) =>
    sharp(bytes).rotate().resize(width, height, { fit: 'cover' }).flatten({ background: '#ffffff' }).jpeg({ quality: Math.round(quality * 100) }),
  )
  return { bytes: new Uint8Array(data), width: attempt.width, height: attempt.height }
}

/**
 * The provider's image fitted whole into the format (pola slides): scaled down, never cropped, the sides filled with
 * the colour of its left edge, so a 3:4 image keeps its top logo row and its bottom button and dots. The edge colour is
 * the per-channel median of the pixels 2–7 px in from the left, between 35% and 62% of the height (SPEK-POLA-GPT.md).
 * Returns a PNG, so the slide is compressed only once, afterwards.
 *
 * `edgeTrim` lets each edge lose up to that fraction first, towards the format: a template slide that comes back a
 * little off 4:5 (1056×1392 instead of 1122×1402) then fills the frame instead of getting coloured side bars
 * (owner, 2026-12-23). Only what the trim cannot reach is padded. A pola slide keeps 0, so its logo row and button stay.
 */
export async function padToFormat(bytes: Uint8Array, format: ImageFormat, edgeTrim = 0): Promise<Uint8Array> {
  const { width, height } = IMAGE_FORMATS[format]
  const whole = await encode(() => sharp(bytes).rotate().flatten({ background: '#ffffff' }).png({ compressionLevel: 1 }))
  const upright = edgeTrim > 0 ? await trimTowards(whole, width / height, edgeTrim) : whole
  const { data, info } = await sharp(upright).raw().toBuffer({ resolveWithObject: true })
  const channels: number[][] = [[], [], []]
  for (let x = 2; x < Math.min(8, info.width); x += 1) {
    for (let y = Math.floor((info.height * 35) / 100); y < Math.floor((info.height * 62) / 100); y += 10) {
      const offset = (y * info.width + x) * info.channels
      for (let channel = 0; channel < 3; channel += 1) channels[channel].push(data[offset + channel])
    }
  }
  const [r, g, b] = channels.map((values) => values.sort((first, second) => first - second)[Math.floor(values.length / 2)] ?? 255)
  return new Uint8Array(
    await encode(() => sharp(upright).resize(width, height, { fit: 'contain', background: { r, g, b } }).png({ compressionLevel: 1 })),
  )
}

export async function toWebsiteJpeg(bytes: Uint8Array): Promise<SlideImage> {
  try {
    const source = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
    const metadata = await source.metadata()
    const width = metadata.autoOrient.width
    const height = metadata.autoOrient.height
    if (width < WEBSITE_MIN_EDGE || height < WEBSITE_MIN_EDGE) throw new SlideImageError('Gambar terlalu kecil.')
    const fit = fitToInstagram(width, height)
    const { data, attempt } = await encodeStoredJpeg(
      storedJpegAttempts(fit.width, fit.height, WEBSITE_QUALITY / 100, true),
      ({ width, height, quality }) =>
        sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
          .autoOrient()
          .extract({ left: fit.sx, top: fit.sy, width: fit.sw, height: fit.sh })
          .resize(width, height)
          .flatten({ background: '#ffffff' })
          .jpeg({ quality: Math.round(quality * 100) }),
    )
    return { bytes: new Uint8Array(data), width: attempt.width, height: attempt.height }
  } catch (error) {
    if (error instanceof SlideImageError) throw error
    throw new SlideImageError(error instanceof Error ? error.message : 'Gambar tidak bisa dibaca')
  }
}

/** The owner's attached photo as it goes into a template: upright, uncropped, at most 1600 px on the long edge. */
export async function toPhotoJpeg(bytes: Uint8Array): Promise<SlideImage> {
  try {
    const { autoOrient } = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()
    const scale = Math.min(1, PHOTO_MAX_EDGE / Math.max(autoOrient.width, autoOrient.height))
    const { data, attempt } = await encodeStoredJpeg(
      storedJpegAttempts(Math.max(1, Math.round(autoOrient.width * scale)), Math.max(1, Math.round(autoOrient.height * scale)), JPEG_QUALITY / 100),
      ({ width, height, quality }) => sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).autoOrient().resize(width, height)
        .flatten({ background: '#ffffff' }).jpeg({ quality: Math.round(quality * 100) }),
    )
    return { bytes: new Uint8Array(data), width: attempt.width, height: attempt.height }
  } catch (error) {
    if (error instanceof SlideImageError) throw error
    throw new SlideImageError(error instanceof Error ? error.message : 'Gambar tidak bisa dibaca')
  }
}

/** A small JPEG data URL of a stored slide, for 9Router to keep its look in another image. */
export async function imageSize(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  const { width, height } = await sharp(bytes).metadata()
  return { width, height }
}

/**
 * A design image for template mode (SPEK-TEMPLATE-SISTEM §7): 768 px on its long side at quality 72, so three
 * template slides, the cover and the slide before fit one request with room to spare.
 */
export async function toSystemDataUrl(bytes: Uint8Array): Promise<string> {
  try {
    const data = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).autoOrient()
      .resize(SYSTEM_EDGE, SYSTEM_EDGE, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: SYSTEM_QUALITY }).toBuffer()
    return `data:image/jpeg;base64,${data.toString('base64')}`
  } catch (error) {
    throw new SlideImageError(error instanceof Error ? error.message : 'Gambar tidak bisa dibaca')
  }
}

export async function toReferenceDataUrl(bytes: Uint8Array, maxWidth = REFERENCE_WIDTH): Promise<string> {
  try {
    const metadata = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()
    const sourceWidth = metadata.autoOrient.width
    const sourceHeight = metadata.autoOrient.height
    const width = Math.min(sourceWidth, maxWidth)
    const height = Math.max(1, Math.round((sourceHeight * width) / sourceWidth))
    const { data } = await encodeStoredJpeg(
      storedJpegAttempts(width, height, REFERENCE_QUALITY / 100),
      ({ width, height, quality }) =>
        sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).autoOrient().resize(width, height).jpeg({ quality: Math.round(quality * 100) }),
    )
    return `data:image/jpeg;base64,${data.toString('base64')}`
  } catch (error) {
    if (error instanceof SlideImageError) throw error
    throw new SlideImageError(error instanceof Error ? error.message : 'Gambar tidak bisa dibaca')
  }
}
