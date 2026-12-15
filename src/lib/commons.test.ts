import { describe, expect, it } from 'vitest'
import { readCommonsAnswer } from './commons'

const page = (title: string, license: string, extra: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({
  title: `File:${title}.jpg`, index: 1,
  imageinfo: [{
    width: 2000, height: 1500, mime: 'image/jpeg', url: `https://upload.wikimedia.org/${title}.jpg`,
    thumburl: `https://upload.wikimedia.org/thumb/${title}.jpg/500px-${title}.jpg`,
    descriptionurl: `https://commons.wikimedia.org/wiki/File:${title}.jpg`,
    extmetadata: { LicenseShortName: { value: license }, Artist: { value: '<a href="//x">Budi &amp; Ani</a>' }, ...meta }, ...extra,
  }],
})
const titles = (...pages: unknown[]) => readCommonsAnswer({ query: { pages } }).map((photo) => photo.title)

describe('readCommonsAnswer', () => {
  it('gives the author without markup, and a small and a large address', () => {
    expect(readCommonsAnswer({ query: { pages: [page('Truk', 'CC BY 4.0')] } })).toEqual([{
      title: 'Truk', author: 'Budi & Ani', license: 'CC BY 4.0', pageUrl: 'https://commons.wikimedia.org/wiki/File:Truk.jpg',
      thumbUrl: 'https://upload.wikimedia.org/thumb/Truk.jpg/500px-Truk.jpg',
      imageUrl: 'https://upload.wikimedia.org/thumb/Truk.jpg/1280px-Truk.jpg', width: 2000, height: 1500,
    }])
  })

  it('works from a resized copy, and from the original only when that is small already', () => {
    const large = (width: number) => readCommonsAnswer({ query: { pages: [page('a', 'CC0', { width })] } })[0].imageUrl
    expect(large(1200)).toBe('https://upload.wikimedia.org/thumb/a.jpg/960px-a.jpg')
    expect(large(900)).toBe('https://upload.wikimedia.org/a.jpg')
  })

  it('keeps only licences that allow a changed, commercial post', () => {
    expect(titles(page('a', 'CC0'), page('b', 'Public domain'), page('c', 'CC BY 2.0'), page('d', 'CC BY-SA 4.0'),
      page('e', 'CC BY-NC 2.0'), page('f', 'GFDL'), page('g', ''))).toEqual(['a', 'b', 'c'])
  })

  it("drops small files, maps, other formats and a living person's likeness", () => {
    expect(titles(page('small', 'CC0', { height: 400 }), page('wide', 'CC0', { width: 9000 }), page('svg', 'CC0', { mime: 'image/svg+xml' }),
      page('person', 'CC0', {}, { Restrictions: { value: 'personality' } }))).toEqual([])
  })

  it('reads an answer without pages as nothing found', () => {
    expect(readCommonsAnswer({ error: { code: 'cirrussearch-too-busy-error' } })).toEqual([])
    expect(readCommonsAnswer(null)).toEqual([])
  })
})
