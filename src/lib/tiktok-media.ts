import 'server-only'
import sharp from 'sharp'
import { downloadMedia } from './assets'
import { decryptToken, encryptToken } from './crypto'
import { env } from './env'
import { signVideoPaths } from './video/storage'

/** TikTok may fetch a file up to an hour after the post was started. */
const LINK_TTL_MS = 2 * 60 * 60_000
/** TikTok takes photos up to 1080p. */
const MAX_WIDTH = 1080
const MAX_HEIGHT = 1920

/** A photo lies in the `media` bucket, a video in the `video` bucket: the key in the link says which. */
const KINDS = { jpg: 'tiktok', mp4: 'tiktokVideo' } as const
export type TikTokFileKind = keyof typeof KINDS

/**
 * Links TikTok fetches a post's photos or video from. It only takes files from a domain the app has proven to own, so
 * they go through our own address, not Storage's. A link is encrypted, names one file and expires. It ends in .jpg or
 * .mp4, which src/proxy.ts lets through without a session.
 */
function link(kind: TikTokFileKind, path: string, now: number): string {
  const token = Buffer.from(encryptToken(JSON.stringify({ [KINDS[kind]]: path, until: now + LINK_TTL_MS }))).toString('base64url')
  return new URL(`/api/tiktok/media/${token}.${kind}`, env('TIKTOK_REDIRECT_URI')).toString()
}
export const tiktokPhotoUrls = (paths: readonly string[], now = Date.now()): string[] => paths.map((path) => link('jpg', path, now))
export const tiktokVideoUrl = (path: string, now = Date.now()): string => link('mp4', path, now)

/** The Storage path a link names, or null for one that is forged, expired or not ours. */
export function readTikTokLink(file: string, now = Date.now()): { kind: TikTokFileKind; path: string } | null {
  const [, token, kind] = /^([\w-]+)\.(jpg|mp4)$/.exec(file) ?? []
  if (!token) return null
  try {
    const value = JSON.parse(decryptToken(Buffer.from(token, 'base64url').toString())) as Record<string, unknown>
    const path = value[KINDS[kind as TikTokFileKind]]
    return typeof path === 'string' && typeof value.until === 'number' && value.until > now ? { kind: kind as TikTokFileKind, path } : null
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

/** The video as Storage answers it, a part of it when TikTok asks for one. Null when it isn't there. */
export async function openTikTokVideo(path: string, range: string | null): Promise<Response | null> {
  const url = (await signVideoPaths([path])).get(path)
  if (!url) return null
  const file = await fetch(url, { ...(range ? { headers: { Range: range } } : {}), cache: 'no-store' })
  if (!file.ok || !file.body) throw new Error(`Supabase Storage: ${file.status}`)
  const headers = new Headers({ 'Content-Type': 'video/mp4', 'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes' })
  for (const name of ['content-length', 'content-range']) {
    const value = file.headers.get(name)
    if (value) headers.set(name, value)
  }
  return new Response(file.body, { status: file.status, headers })
}
