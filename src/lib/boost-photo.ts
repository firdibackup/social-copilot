import 'server-only'
import sharp, { type Sharp } from 'sharp'

/** Narrower than this, a news photo would have to be blown up: the cover is the big-text one instead (CEO §8). */
export const MIN_NEWS_PHOTO_WIDTH = 1000
const MAX_BYTES = 12_000_000

/** The news photo's bytes when it is wide enough, else null. Never sent to any AI model. */
export async function fetchNewsPhoto(url: string, signal: AbortSignal): Promise<Buffer | null> {
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; CarouselyBot/1.0; +https://carousely.ai.id)' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) }).catch(() => null)
  if (!response?.ok || !(response.headers.get('content-type') ?? '').startsWith('image/')) return null
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length > MAX_BYTES) return null
  const { width } = await sharp(bytes).metadata().catch(() => ({ width: 0 }))
  return (width ?? 0) >= MIN_NEWS_PHOTO_WIDTH ? bytes : null
}

/**
 * The cover's picture for a photo slot of `width`×`height` whose top `top` px lie above the page: the whole news photo
 * as a 16:9 band across the visible top, and below it the same photo blurred and darkened, where the hook sits. A slot
 * already about 16:9 (Editorial serif) just takes the photo. Only resizing (lanczos3) and a light sharpen: the
 * picture itself is never changed.
 */
export async function newsCover(photo: Buffer, width: number, height: number, top = 0): Promise<Buffer> {
  const w = Math.round(width)
  const h = Math.round(height)
  const enhance = (image: Sharp) => image.sharpen({ sigma: 0.8 }).jpeg({ quality: 88 })
  if (w / h >= 1.5) {
    return enhance(sharp(photo).rotate().resize(w, h, { fit: 'cover', position: 'centre', kernel: 'lanczos3' })).toBuffer()
  }
  const bandHeight = Math.round((w * 9) / 16)
  const band = await sharp(photo).rotate().resize(w, bandHeight, { fit: 'cover', position: 'centre', kernel: 'lanczos3' })
    .sharpen({ sigma: 0.8 }).toBuffer()
  const backdrop = await sharp(photo).rotate().resize(w, h, { fit: 'cover', position: 'centre' })
    .blur(28).modulate({ brightness: 0.55 }).toBuffer()
  return sharp(backdrop).composite([{ input: band, top: Math.max(0, Math.min(h - bandHeight, Math.round(top))), left: 0 }])
    .jpeg({ quality: 88 }).toBuffer()
}
