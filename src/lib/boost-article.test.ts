import { describe, expect, it } from 'vitest'
import { articleParagraphs, articlePhotos, creditAllowed, firstPageUrl, isExcludedHost, newsPhotoUrl, nextPageUrls, photoCredit, publishedDay, saysRelativeDay, sourceAndDay, withoutRelativeDay } from './boost-article'

const LONG = 'Pemerintah resmi menaikkan tarif angkutan umum mulai pekan depan setelah rapat bersama operator.'

describe('articleParagraphs', () => {
  it('keeps the story and drops captions, scripts, "Baca juga" and short lines', () => {
    const html = `<html><body><nav><p>${LONG} (menu)</p></nav>
      <figure><img src="a.jpg"><figcaption><p>${LONG} (caption)</p></figcaption></figure>
      <p>${LONG}</p><p>Baca juga: ${LONG}</p><p>Pendek.</p><script>var p = "<p>${LONG} (script)</p>"</script>
      <p>Menurut Kepala Dinas, kenaikan ini <b>sudah</b> dibahas sejak awal tahun bersama &amp; para pengemudi.</p><p>${LONG}</p></body></html>`
    expect(articleParagraphs(html)).toEqual([LONG, 'Menurut Kepala Dinas, kenaikan ini sudah dibahas sejak awal tahun bersama & para pengemudi.'])
  })
})

describe('a story broken with <br> in one block (SINDOnews)', () => {
  it('is read line by line, without the related stories after it', () => {
    const lines = Array.from({ length: 5 }, (_, index) => `${LONG} (${index + 1})`)
    const html = `<body><div class="detail-desc" id="detail-desc">${lines.join('<br><br>')}<br>Baca Juga: ${LONG}</div><div class="paging"><a href="/x/6">2</a> ${LONG} (lain)</div></body>`
    expect(articleParagraphs(html)).toEqual(lines)
  })

  it('finds its pages, linked by paragraph number', () => {
    const url = 'https://tekno.sindonews.com/read/1/judul'
    const html = `<a href="${url}/5" data-ci-pagination-page="2">2</a><a href="${url}/10" data-ci-pagination-page="3">3</a>`
    expect(nextPageUrls(html, url)).toEqual([`${url}/5`, `${url}/10`])
  })
})

describe('pages', () => {
  it('asks detik for its one-page version', () => {
    expect(firstPageUrl('https://news.detik.com/berita/d-123/judul')).toBe('https://news.detik.com/berita/d-123/judul?single=1')
    expect(firstPageUrl('https://www.liputan6.com/news/read/1/judul')).toBe('https://www.liputan6.com/news/read/1/judul')
  })

  it('finds the later pages of the same story, in order, and nothing else', () => {
    const url = 'https://www.liputan6.com/news/read/1/judul'
    const html = `<a href="/news/read/1/judul/3">3</a><a href="/news/read/1/judul/2">2</a><a href="/news/read/1/judul/2">2</a>
      <a href="/news/read/1/lain/2">lain</a><a href="https://example.com/news/read/1/judul/2">luar</a><a href="/news/read/1/judul/40">40</a>
      <a href="https://www.liputan6.com/news/read/1/judul?page=4">4</a>`
    expect(nextPageUrls(html, url)).toEqual([
      'https://www.liputan6.com/news/read/1/judul/2',
      'https://www.liputan6.com/news/read/1/judul/3',
      'https://www.liputan6.com/news/read/1/judul?page=4',
    ])
  })

  it('never reads Republika or ANTARA', () => {
    expect(isExcludedHost('https://ekonomi.republika.co.id/berita/x')).toBe(true)
    expect(isExcludedHost('https://www.antaranews.com/berita/1')).toBe(true)
    expect(isExcludedHost('https://www.cnbcindonesia.com/news/1')).toBe(false)
  })
})

describe('newsPhotoUrl', () => {
  it('takes the clean detik CDN photo at 1200 px, never the watermarked og:image', () => {
    const html = '<meta property="og:image" content="https://cdn.detik.net.id/api/wm/2026/12/15/foto.jpeg?w=650">'
    expect(newsPhotoUrl('https://akcdn.detik.net.id/community/media/visual/2026/12/15/foto.jpeg?w=720', html, 'https://news.detik.com/x'))
      .toBe('https://akcdn.detik.net.id/community/media/visual/2026/12/15/foto.jpeg?w=1200&q=90')
    expect(newsPhotoUrl(null, html, 'https://news.detik.com/x')).toBeNull()
  })

  it("takes another outlet's og:image", () => {
    const html = '<meta content="https://img.okezone.com/content/2026/12/15/foto.jpg" property="og:image">'
    expect(newsPhotoUrl(null, html, 'https://news.okezone.com/read/1')).toBe('https://img.okezone.com/content/2026/12/15/foto.jpg')
  })

  it('falls back to the RSS picture on a page without one', () => {
    expect(newsPhotoUrl('https://pict.sindonews.net/foto.jpg', '<html></html>', 'https://tekno.sindonews.com/read/1')).toBe('https://pict.sindonews.net/foto.jpg')
    expect(newsPhotoUrl('http://pict.sindonews.net/foto.jpg', '<html></html>', 'https://tekno.sindonews.com/read/1')).toBeNull()
  })
})

describe('photo credit', () => {
  it('reads the credit from the caption', () => {
    expect(photoCredit('<figcaption>Suasana stasiun pagi ini (Foto: Tias Budiarto/CNBC Indonesia)</figcaption>')).toBe('Tias Budiarto/CNBC Indonesia')
    expect(photoCredit('<div class="caption-foto">Warga antre. Foto: Okezone/Ravie</div>')).toBe('Okezone/Ravie')
    expect(photoCredit('<p>Tanpa keterangan foto</p>')).toBeNull()
  })

  it('reads the other ways outlets print it', () => {
    expect(photoCredit('<div class="photo-caption">WhatsApp di ponsel. FOTO/Dok. SINDOnews</div>')).toBe('Dok. SINDOnews')
    expect(photoCredit('<figcaption>Gedung bank sentral. (Dok. Bank Indonesia)</figcaption>')).toBe('Dok. Bank Indonesia')
  })

  it('refuses photos the outlet cannot speak for, and takes the rest', () => {
    for (const credit of ['Tias Budiarto/CNBC Indonesia', 'Dok. Mayapada', 'Grandyos Zafna/detikcom']) expect(creditAllowed(credit)).toBe(true)
    for (const credit of ['REUTERS/Willy Kurniawan', 'ANTARA FOTO/Budi', 'Istimewa', 'Pexels', 'Instagram @warung']) expect(creditAllowed(credit)).toBe(false)
  })

  it('searches a caption without a readable credit for an agency', () => {
    expect(creditAllowed(null)).toBe(true)
    expect(creditAllowed(null, 'Warga antre di antara dua stasiun')).toBe(true)
    expect(creditAllowed(null, 'Warga antre, foto ANTARA')).toBe(false)
    expect(creditAllowed(null, 'Warga antre. Reuters')).toBe(false)
  })
})

describe('the day of a story', () => {
  const NOW = Date.parse('2026-12-28T05:00:00Z')
  const tag = (time: string) => `<html lang="id"><meta property="article:published_time" content="${time}">`

  it('is the day the page itself gives, the meta tag before the JSON-LD', () => {
    expect(publishedDay(tag('2026-12-08T09:30:00+07:00'), NOW)).toBe('2026-12-08')
    expect(publishedDay('<script type="application/ld+json">{"datePublished": "2026-12-08 10:00:00"}</script>', NOW)).toBe('2026-12-08')
    // Written in UTC on an Indonesian page: already the next day in Jakarta.
    expect(publishedDay(tag('2026-12-08T18:30:00Z'), NOW)).toBe('2026-12-09')
  })

  it('is unknown without one, or when the page names a day still to come', () => {
    expect(publishedDay('<html lang="id"><p>8 Desember 2026</p>', NOW)).toBeNull()
    expect(publishedDay(tag('2027-03-01T00:00:00+07:00'), NOW)).toBeNull()
    expect(sourceAndDay({ source: 'detikNews', date: '' })).toBe('detikNews')
    expect(sourceAndDay({ source: 'detikNews', date: '8 Desember 2026' })).toBe('detikNews · 8 Desember 2026')
  })

  it('is never told as today or tomorrow', () => {
    expect(withoutRelativeDay('Mulai besok, tarif KRL naik. Hari ini loket tetap buka.')).toBe('Tarif KRL naik. Loket tetap buka.')
    expect(withoutRelativeDay('Konsernya hari ini, 27 Desember, di GBK.')).toBe('Konsernya, 27 Desember, di GBK.')
    expect(withoutRelativeDay('Tarif KRL naik.\n\nBerlaku 1 Januari.')).toBe('Tarif KRL naik.\n\nBerlaku 1 Januari.')
    expect(saysRelativeDay('Beasiswa Lusaka untuk pelajar')).toBe(false)
  })
})

describe('articlePhotos', () => {
  const figure = (file: string, caption: string) => `<figure><img src="https://cdn.test.id/${file}"><figcaption>${caption}</figcaption></figure>`

  it('takes every captioned photo in the story but the cover and those lent by others', () => {
    const html = [
      figure('cover.jpg', 'Gerbang konser di GBK, Jakarta. (Foto: Rina/Media Uji)'),
      figure('antre.jpg', 'Penggemar mengantre di pintu 5 GBK. (Foto: Rina/Media Uji)'),
      figure('antre.jpg', 'Penggemar mengantre di pintu 5 GBK. (Foto: Rina/Media Uji)'),
      figure('ig.jpg', 'Suasana konser tadi malam. (Foto: Instagram @someone)'),
      '<img src="https://cdn.test.id/iklan.jpg"><p>Baca juga berita lain</p>',
    ].join('')
    const photos = articlePhotos(html, 'https://media.test.id/konser', 'https://cdn.test.id/cover.jpg')
    expect(photos.map(({ url }) => url)).toEqual(['https://cdn.test.id/antre.jpg'])
    expect(photos[0].caption).toContain('Penggemar mengantre')
  })
})
