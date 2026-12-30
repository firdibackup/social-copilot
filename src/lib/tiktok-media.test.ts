import { beforeEach, describe, expect, it, vi } from 'vitest'
import { encryptToken } from './crypto'
import { readTikTokPhotoLink, tiktokPhotoUrls } from './tiktok-media'

vi.mock('./assets', () => ({ downloadMedia: vi.fn() }))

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
    expect(readTikTokPhotoLink(fileOf(url), NOW + HOUR)).toBe('user-1/foto.jpg')
  })

  it('stop working after two hours', () => {
    const [url] = tiktokPhotoUrls(['user-1/foto.jpg'], NOW)

    expect(readTikTokPhotoLink(fileOf(url), NOW + 2 * HOUR)).toBeNull()
  })

  it('refuse a forged link and other values encrypted with the same key', () => {
    const [url] = tiktokPhotoUrls(['user-1/foto.jpg'], NOW)
    const other = Buffer.from(encryptToken('{"path":"user-2/foto.jpg"}')).toString('base64url')
    const file = fileOf(url)

    expect(readTikTokPhotoLink(`${file.slice(0, 20)}${file[20] === 'A' ? 'B' : 'A'}${file.slice(21)}`, NOW)).toBeNull()
    expect(readTikTokPhotoLink(`${other}.jpg`, NOW)).toBeNull()
    expect(readTikTokPhotoLink('user-1/foto.jpg', NOW)).toBeNull()
  })
})
