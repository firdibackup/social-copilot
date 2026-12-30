import 'server-only'
import sharp from 'sharp'
import { downloadMedia } from './assets'
import { decryptToken, encryptToken } from './crypto'
import { env } from './env'

/** TikTok may fetch a photo up to an hour after the post was started. */
const LINK_TTL_MS = 2 * 60 * 60_000
/** TikTok takes photos up to 1080p. */
const MAX_WIDTH = 1080
const MAX_HEIGHT = 1920

/**
 * Links TikTok fetches a post's photos from. It only takes photos from a domain the app has proven to own, so they go
 * through our own address, not Storage's. A link is encrypted, names one photo and expires. It ends in .jpg, which
 * src/proxy.ts lets through without a session.
 */
export function tiktokPhotoUrls(paths: readonly string[], now = Date.now()): string[] {
  return paths.map((path) => {
    const token = Buffer.from(encryptToken(JSON.stringify({ tiktok: path, until: now + LINK_TTL_MS }))).toString('base64url')
    return new URL(`/api/tiktok/media/${token}.jpg`, env('TIKTOK_REDIRECT_URI')).toString()
  })
}

/** The Storage path a link names, or null for one that is forged, expired or not ours. */
export function readTikTokPhotoLink(file: string, now = Date.now()): string | null {
  try {
    const value: unknown = JSON.parse(decryptToken(Buffer.from(file.replace(/\.jpg$/, ''), 'base64url').toString()))
    const { tiktok, until } = value as { tiktok?: unknown; until?: unknown }
    return typeof tiktok === 'string' && typeof until === 'number' && until > now ? tiktok : null
  } catch {
    return null
  }
}

export async function loadTikTokPhoto(path: string): Promise<Buffer> {
  return sharp(await downloadMedia(path))
    .resize({ width: MAX_WIDTH, height: MAX_HEIGHT, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer()
}
