import { beforeEach, describe, expect, it, vi } from 'vitest'
import { encryptToken } from './crypto'
import { openTikTokVideo, readTikTokLink, tiktokPhotoUrls, tiktokVideoUrl } from './tiktok-media'

vi.mock('./assets', () => ({ downloadMedia: vi.fn() }))
vi.mock('./video/storage', () => ({ signVideoPaths: vi.fn(async (paths: string[]) => new Map(paths.map((path) => [path, `https://storage.test/${path}`]))) }))

const NOW = Date.parse('2027-01-12T12:00:00Z')
const HOUR = 60 * 60_000
const fileOf = (url: string) => new URL(url).pathname.split('/').at(-1)!

beforeEach(() => {
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'))
  vi.stubEnv('TIKTOK_REDIRECT_URI', 'https://carousely.ai.id/api/auth/tiktok/callback')
})

describe('TikTok photo links', () => {
  it('name one photo on our own domain without showing its path', () => {
    const [url] = tiktokPhotoUrls(['user-1/foto.jpg'], NOW)

    expect(url).toMatch(/^https:\/\/carousely\.ai\.id\/api\/tiktok\/media\/[\w-]+\.jpg$/)
    expect(url).not.toContain('user-1')
    expect(readTikTokLink(fileOf(url), NOW + HOUR)).toEqual({ kind: 'jpg', path: 'user-1/foto.jpg' })
  })

  it('stop working after two hours', () => {
    const [url] = tiktokPhotoUrls(['user-1/foto.jpg'], NOW)

    expect(readTikTokLink(fileOf(url), NOW + 2 * HOUR)).toBeNull()
  })

  it('refuse a forged link and other values encrypted with the same key', () => {
    const [url] = tiktokPhotoUrls(['user-1/foto.jpg'], NOW)
    const other = Buffer.from(encryptToken('{"path":"user-2/foto.jpg"}')).toString('base64url')
    const file = fileOf(url)

    expect(readTikTokLink(`${file.slice(0, 20)}${file[20] === 'A' ? 'B' : 'A'}${file.slice(21)}`, NOW)).toBeNull()
    expect(readTikTokLink(`${other}.jpg`, NOW)).toBeNull()
    expect(readTikTokLink('user-1/foto.jpg', NOW)).toBeNull()
  })

  it('name a video apart from a photo', () => {
    const url = tiktokVideoUrl('user-1/render.mp4', NOW)

    expect(url).toMatch(/\/api\/tiktok\/media\/[\w-]+\.mp4$/)
    expect(readTikTokLink(fileOf(url), NOW)).toEqual({ kind: 'mp4', path: 'user-1/render.mp4' })
    expect(readTikTokLink(fileOf(url).replace('.mp4', '.jpg'), NOW)).toBeNull()
  })

  it('hand on the part of a video TikTok asks for', async () => {
    const fetcher = vi.fn(async () => new Response('isi', { status: 206, headers: { 'Content-Range': 'bytes 0-2/9', 'Content-Length': '3', 'X-Lain': '1' } }))
    vi.stubGlobal('fetch', fetcher)
    const answer = await openTikTokVideo('user-1/render.mp4', 'bytes=0-2')

    expect(fetcher).toHaveBeenCalledWith('https://storage.test/user-1/render.mp4', { headers: { Range: 'bytes=0-2' }, cache: 'no-store' })
    expect(answer!.status).toBe(206)
    expect(Object.fromEntries(answer!.headers)).toMatchObject({ 'content-type': 'video/mp4', 'content-range': 'bytes 0-2/9', 'content-length': '3' })
    expect(answer!.headers.has('x-lain')).toBe(false)
    vi.unstubAllGlobals()
  })
})
