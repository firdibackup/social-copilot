import { describe, expect, it } from 'vitest'
import { chunkByLength, cleanText, feedImage, parseFeed } from './trend-feeds'

const feed = { url: 'https://example.com/rss', source: 'Contoh', hint: 'umkm' as const }

describe('parseFeed', () => {
  it('reads link or guid, CDATA, entities, and drops markup from the description', () => {
    const xml = `<rss><channel>
      <item><guid>https://www.cnnindonesia.com/teknologi/1/a</guid><pubDate>Mon, 14 Dec 2026 00:30:00 +0700</pubDate>
        <title><![CDATA[Harga &amp; Promo HP]]></title>
        <description><![CDATA[ <img src="https://x/y.jpg"/> Ringkasan &quot;singkat&quot;.]]></description></item>
      <item><link>https://www.liputan6.com/bisnis/read/2</link><guid isPermaLink="false">2</guid>
        <title>Kedua</title><description>&lt;p&gt;Teks&lt;/p&gt;</description><pubDate>Sun, 13 Dec 2026 23:26:08 +0700</pubDate></item>
    </channel></rss>`
    expect(parseFeed(xml, feed)).toEqual([
      { url: 'https://www.cnnindonesia.com/teknologi/1/a', title: 'Harga & Promo HP', description: 'Ringkasan "singkat".',
        publishedAt: '2026-12-13T17:30:00.000Z', source: 'Contoh', hint: 'umkm', imageUrl: 'https://x/y.jpg' },
      { url: 'https://www.liputan6.com/bisnis/read/2', title: 'Kedua', description: 'Teks',
        publishedAt: '2026-12-13T16:26:08.000Z', source: 'Contoh', hint: 'umkm', imageUrl: null },
    ])
  })

  it('skips items without a web link, a title or a readable date', () => {
    const xml = `<item><guid>123</guid><title>A</title><pubDate>Mon, 14 Dec 2026 00:30:00 +0700</pubDate></item>
      <item><link>https://a.id/1</link><title></title><pubDate>Mon, 14 Dec 2026 00:30:00 +0700</pubDate></item>
      <item><link>https://a.id/2</link><title>B</title><pubDate>kemarin</pubDate></item>`
    expect(parseFeed(xml, feed)).toEqual([])
  })

  it("takes the outlet's https thumbnail, from an enclosure first, and ignores relative or http ones", () => {
    // detik: the enclosure, with its query escaped.
    expect(feedImage(`<description><![CDATA[ <img src="https://a.net/x_169.webp?w=360&q=90"/> Teks]]></description>
      <enclosure length="25000" type="image/jpeg" url="https://a.net/x_169.webp?w=360&amp;q=90"/>`)).toBe('https://a.net/x_169.webp?w=360&q=90')
    // detik's broken items carry only "?w=360": the card shows its icon.
    expect(feedImage('<description><![CDATA[ <img src="?w=360&q=90"/> Teks]]></description><enclosure url="?w=360&amp;q=90"/>')).toBeNull()
    expect(feedImage('<media:content url="https://static.republika.co.id/a.jpg" medium="image"/>')).toBe('https://static.republika.co.id/a.jpg')
    expect(feedImage('<description>&lt;img src="https://img.antaranews.com/b.jpg"&gt; Teks</description>')).toBe('https://img.antaranews.com/b.jpg')
    expect(feedImage('<enclosure url="http://a.id/c.jpg"/>')).toBeNull()
    expect(feedImage('<description>Tanpa foto</description>')).toBeNull()
    // detik's CDN: 360 px becomes 720, a bigger width or another host stays as the feed gave it.
    expect(feedImage('<enclosure url="https://akcdn.detik.net.id/visual/a_169.jpeg?w=360&amp;q=90"/>')).toBe('https://akcdn.detik.net.id/visual/a_169.jpeg?w=720&q=90')
    expect(feedImage('<enclosure url="https://akcdn.detik.net.id/visual/b_169.jpeg?w=1200&amp;q=90"/>')).toBe('https://akcdn.detik.net.id/visual/b_169.jpeg?w=1200&q=90')
    expect(feedImage('<enclosure url="https://akcdn.detik.net.id/visual/c_169.jpeg?q=90&amp;w=360"/>')).toBe('https://akcdn.detik.net.id/visual/c_169.jpeg?q=90&w=720')
  })

  it('cleans numeric entities and collapses whitespace', () => {
    expect(cleanText('  Kopi&#160;&#x2014;\n senja  ')).toBe('Kopi — senja')
  })
})

describe('chunkByLength', () => {
  it('keeps every value, in order, with each chunk under the budget once encoded', () => {
    const urls = Array.from({ length: 100 }, (_, i) => `https://finance.detik.com/berita-ekonomi-bisnis/d-${8000000 + i}/judul-berita-yang-cukup-panjang-${i}`)
    const chunks = chunkByLength(urls)
    expect(chunks.flat()).toEqual(urls)
    expect(chunks.length).toBeGreaterThan(5)
    for (const chunk of chunks) expect(chunk.reduce((sum, url) => sum + encodeURIComponent(url).length + 3, 0)).toBeLessThanOrEqual(1500)
    // A value longer than the budget still goes, alone.
    expect(chunkByLength(['a', 'x'.repeat(2000), 'b'])).toEqual([['a'], ['x'.repeat(2000)], ['b']])
    expect(chunkByLength([])).toEqual([])
  })
})
