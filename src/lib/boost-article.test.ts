import { describe, expect, it } from 'vitest'
import { articleParagraphs, creditAllowed, firstPageUrl, isExcludedHost, newsPhotoUrl, nextPageUrls, photoCredit } from './boost-article'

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
})

describe('photo credit', () => {
  it('reads the credit from the caption', () => {
    expect(photoCredit('<figcaption>Suasana stasiun pagi ini (Foto: Tias Budiarto/CNBC Indonesia)</figcaption>')).toBe('Tias Budiarto/CNBC Indonesia')
    expect(photoCredit('<div class="caption-foto">Warga antre. Foto: Okezone/Ravie</div>')).toBe('Okezone/Ravie')
    expect(photoCredit('<p>Tanpa keterangan foto</p>')).toBeNull()
  })

  it("allows only the outlet's own photo", () => {
    expect(creditAllowed('Tias Budiarto/CNBC Indonesia', 'https://www.cnbcindonesia.com/news/1', 'CNBC Indonesia')).toBe(true)
    expect(creditAllowed('Aisyah Kamaliah/detikINET', 'https://inet.detik.com/x', 'detikINET')).toBe(true)
    expect(creditAllowed('REUTERS/Willy Kurniawan', 'https://www.cnbcindonesia.com/news/1', 'CNBC Indonesia')).toBe(false)
    expect(creditAllowed('Istimewa', 'https://news.detik.com/x', 'detikNews')).toBe(false)
    expect(creditAllowed('Dok. Mayapada', 'https://news.okezone.com/read/1', 'Okezone')).toBe(false)
    expect(creditAllowed('Pexels', 'https://www.cnnindonesia.com/x', 'CNN Indonesia')).toBe(false)
    expect(creditAllowed(null, 'https://www.cnnindonesia.com/x', 'CNN Indonesia')).toBe(false)
  })
})
