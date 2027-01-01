import { describe, expect, it } from 'vitest'
import { commonsTitle, readCommonsFile, readCommonsVideos } from '../commons'
import { parseLink } from './download'
import { isVideoSite } from './options'
import { hitCredit } from './fetch-hit'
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

describe('a pasted Commons link', () => {
  it('names the file, from its page or from the file in any size', () => {
    for (const link of [
      'https://commons.wikimedia.org/wiki/File:Kopi_%26_susu.webm', 'https://commons.m.wikimedia.org/wiki/File:Kopi_%26_susu.webm?uselang=id',
      'https://commons.wikimedia.org/w/index.php?title=File:Kopi_%26_susu.webm', 'https://commons.wikimedia.org/wiki/Special:FilePath/Kopi_%26_susu.webm',
      'https://commons.wikimedia.org/wiki/Category:Kopi#/media/File:Kopi_%26_susu.webm',
      'https://upload.wikimedia.org/wikipedia/commons/a/ab/Kopi_%26_susu.webm',
      'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/ab/Kopi_%26_susu.webm/Kopi_%26_susu.webm.480p.vp9.webm',
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Kopi_%26_susu.webm/640px--Kopi_%26_susu.webm.jpg',
    ]) expect(commonsTitle(new URL(link)), link).toBe('File:Kopi & susu.webm')
  })
  it('is null for anything that is not one file of Commons', () => {
    for (const link of ['https://commons.wikimedia.org/wiki/Category:Kopi', 'https://commons.wikimedia.org/', 'https://commons.wikimedia.org/wiki/File:a%7CFile:b', 'https://commons.wikimedia.org/wiki/File:%E0%A4%A',
      'https://upload.wikimedia.org/wikipedia/en/a/ab/Logo.png', 'https://commons.wikimedia.org.evil.id/wiki/File:Kopi.webm']) expect(commonsTitle(new URL(link)), link).toBeNull()
  })

  const file = (page: object, maxBytes = 200_000_000) => readCommonsFile({ query: { pages: [page] } }, maxBytes)
  it('takes a film however long, in the sharpest copy that is not too big', () => {
    const copies = (bandwidth: number) => ({ mime: 'video/webm', duration: 1200, size: 3_000_000_000, derivatives: [
      { src: 'https://upload.wikimedia.org/a.240p.webm', type: 'video/webm; codecs="vp9"', width: 426, height: 240, bandwidth: 100_000 },
      { src: 'https://upload.wikimedia.org/a.1080p.webm', type: 'video/webm; codecs="vp9"', width: 1920, height: 1080, bandwidth },
    ] })
    expect(file(video(copies(1_000_000)))).toMatchObject({ kind: 'video', title: 'Stasiun', author: 'Budi', license: 'CC BY 4.0', fileUrl: 'https://upload.wikimedia.org/a.1080p.webm', pageUrl: 'https://commons.wikimedia.org/wiki/File:Stasiun.webm' })
    expect(file(video(copies(3_000_000)))).toMatchObject({ fileUrl: 'https://upload.wikimedia.org/a.240p.webm' })
  })
  it('takes a photo in the resized copy', () => {
    expect(file(video({ mime: 'image/jpeg', derivatives: undefined, duration: undefined }))).toMatchObject({ kind: 'image', fileUrl: 'https://upload.wikimedia.org/a.jpg' })
  })
  it('keeps the licence rule of the search, and tells it apart from a file that is not there', () => {
    expect(file(video({ mime: 'video/webm' }, { LicenseShortName: 'CC BY-SA 4.0' }))).toBe('sharealike')
    expect(file(video({ mime: 'video/webm' }, { LicenseShortName: 'GFDL' }))).toBe('limited')
    expect(file(video({ mime: 'video/webm' }, { Restrictions: 'personality' }))).toBe('limited')
    expect(file({ title: 'File:Tidak ada.webm', missing: true })).toBeNull()
    expect(file(video({ mime: 'application/pdf' }))).toBeNull()
  })
})

describe('hitCredit', () => {
  it('names the author once, without a label Commons put before the name', () => {
    expect(hitCredit({ kind: 'video', author: 'Foto: Jonn Leffmann', license: 'CC BY 3.0' }, 'en')).toBe('Video: Jonn Leffmann / CC BY 3.0')
    expect(hitCredit({ kind: 'image', author: 'Photoshop Budi', license: 'CC0' }, 'en')).toBe('Photo: Photoshop Budi / CC0')
    expect(hitCredit({ kind: 'image', author: 'Unknown author Unknown author', license: 'CC BY 4.0' }, 'id')).toBe('Foto: Unknown author / CC BY 4.0')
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
