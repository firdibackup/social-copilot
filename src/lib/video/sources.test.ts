import { describe, expect, it } from 'vitest'
import { readCommonsVideos } from '../commons'
import { isVideoSite, parseLink } from './download'
import { providerFile } from './media-search'

const video = (over: Record<string, unknown> = {}, meta: Record<string, string> = {}) => ({
  title: 'File:Stasiun.webm', index: 1,
  videoinfo: [{
    width: 3840, height: 2160, duration: 30, url: 'https://upload.wikimedia.org/a.webm', thumburl: 'https://upload.wikimedia.org/a.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Stasiun.webm',
    derivatives: [
      { src: 'https://upload.wikimedia.org/a.240p.webm', type: 'video/webm; codecs="vp9"', width: 426, height: 240 },
      { src: 'https://upload.wikimedia.org/a.1080p.webm', type: 'video/webm; codecs="vp9"', width: 1920, height: 1080 },
    ],
    extmetadata: Object.fromEntries(Object.entries({ LicenseShortName: 'CC BY 4.0', Artist: 'Budi', ...meta }).map(([key, value]) => [key, { value }])), ...over,
  }],
})
const read = (page: object) => readCommonsVideos({ query: { pages: [page] } })

describe('readCommonsVideos', () => {
  it('takes the 1080p copy with its maker and licence', () => {
    expect(read(video())).toMatchObject([{ title: 'Stasiun', author: 'Budi', license: 'CC BY 4.0', imageUrl: 'https://upload.wikimedia.org/a.1080p.webm', durationMs: 30_000 }])
  })
  it('leaves out other licences, restricted ones, long films and tiny ones', () => {
    expect(read(video({}, { LicenseShortName: 'CC BY-NC 4.0' }))).toEqual([])
    expect(read(video({}, { LicenseShortName: '' }))).toEqual([])
    expect(read(video({}, { Restrictions: 'personality' }))).toEqual([])
    expect(read(video({ duration: 5400 }))).toEqual([])
    expect(read(video({ derivatives: [], width: 320, height: 240 }))).toEqual([])
  })
})

describe('providerFile', () => {
  it('takes only the https files of that provider', () => {
    expect(providerFile('commons', 'https://upload.wikimedia.org/a.webm')?.hostname).toBe('upload.wikimedia.org')
    // Resized photos come from their own host.
    expect(providerFile('commons', 'https://thumb.wikimedia.org/a.jpg/1280px-a.jpg?utm_source=commons.wikimedia.org')).not.toBeNull()
    for (const url of ['http://upload.wikimedia.org/a', 'https://upload.wikimedia.org:8443/a', 'https://a@upload.wikimedia.org/a', 'https://upload.wikimedia.org.evil.id/a', 'https://127.0.0.1/a', 'bukan tautan']) {
      expect(providerFile('commons', url), url).toBeNull()
    }
    expect(providerFile('commons', 'https://images.pexels.com/a.jpg')).toBeNull()
  })
})

describe('parseLink', () => {
  it('takes a web address, with or without https', () => {
    expect(parseLink(' youtu.be/abc ').href).toBe('https://youtu.be/abc')
    expect(isVideoSite('vt.TikTok.com')).toBe(true)
    expect(isVideoSite('nottiktok.com')).toBe(false)
  })
  it('refuses other schemes, passwords and names without a dot', () => {
    for (const link of ['file:///etc/passwd', 'ftp://a.id/x', 'https://a:b@c.id/x', 'http://localhost/x', '--exec=ls', `https://a.id/${'x'.repeat(2001)}`]) {
      expect(() => parseLink(link), link).toThrow('bad_link')
    }
  })
})
