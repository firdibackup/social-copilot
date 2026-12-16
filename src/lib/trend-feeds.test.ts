import { describe, expect, it } from 'vitest'
import { chunkByLength, cleanText, fairPick, feedImage, isIndonesianOutlet, parseFeed, type FeedItem } from './trend-feeds'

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

  it("drops an entity the outlet escaped twice or cut the & from (Okezone's titles)", () => {
    const title = (raw: string) => parseFeed(`<item><title>${raw}</title><link>https://a.id/1</link><pubDate>Tue, 15 Dec 2026 10:00:00 +0700</pubDate></item>`,
      { url: 'https://a.id/rss', source: 'A', hint: 'umum' })[0].title
    expect(title('Beri Kepastian Eksporamp;nbsp;')).toBe('Beri Kepastian Ekspor')
    expect(title('Harga&amp;amp;nbsp;Beras &amp;amp;quot;Naik&amp;amp;quot;')).toBe('Harga Beras "Naik"')
    expect(title('Promo R&amp;B di Lamp; Kafe')).toBe('Promo R&B di Lamp; Kafe')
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

describe('parseFeed with Google Trends', () => {
  const trends = { url: 'https://trends.google.com/trending/rss?geo=ID', source: 'Google Trends', hint: 'viral' as const }

  it('makes each search term a story from its first Indonesian article (no betting or foreign sites), the term and other headlines as description', () => {
    const xml = `<rss xmlns:ht="https://trends.google.com/trending/rss"><channel>
      <link>https://trends.google.com/trending/rss?geo=ID</link>
      <item><title>persib vs jdt</title><ht:approx_traffic>200+</ht:approx_traffic><description/>
        <link>https://trends.google.com/trending/rss?geo=ID</link><pubDate>Mon, 14 Dec 2026 05:20:00 -0800</pubDate>
        <ht:picture>https://encrypted-tbn2.gstatic.com/images?q=tbn:A</ht:picture><ht:picture_source>Kabar Terdepan</ht:picture_source>
        <ht:news_item><ht:news_item_title>Persib Tantang Johor Darul Ta&#8217;zim</ht:news_item_title><ht:news_item_snippet/>
          <ht:news_item_url>https://bola.kompas.com/persib-jdt/</ht:news_item_url>
          <ht:news_item_picture>https://encrypted-tbn2.gstatic.com/images?q=tbn:B</ht:news_item_picture>
          <ht:news_item_source>Kompas.com</ht:news_item_source></ht:news_item>
        <ht:news_item><ht:news_item_title>Jadwal Persib Vs JDT</ht:news_item_title>
          <ht:news_item_url>https://www.bola.net/persib/1</ht:news_item_url><ht:news_item_source>Bola.net</ht:news_item_source></ht:news_item>
      </item>
      <item><title>super league</title><pubDate>Mon, 14 Dec 2026 05:15:00 -0800</pubDate><link>https://trends.google.com/trending/rss?geo=ID</link>
        <ht:news_item><ht:news_item_title>PSIM vs Arema Odds: 1X2</ht:news_item_title><ht:news_item_url>https://aktualita.co.id/odds/1</ht:news_item_url></ht:news_item>
        <ht:news_item><ht:news_item_title>Doctor Doom Playable</ht:news_item_title><ht:news_item_url>https://www.gameinformer.com/x</ht:news_item_url></ht:news_item></item>
      <item><title>tanpa berita</title><pubDate>Mon, 14 Dec 2026 05:10:00 -0800</pubDate><link>https://trends.google.com/trending/rss?geo=ID</link>
        <ht:news_item><ht:news_item_title>Link http</ht:news_item_title><ht:news_item_url>http://a.id/x</ht:news_item_url></ht:news_item></item>
      <item><title>magrib hari ini</title><ht:approx_traffic>500+</ht:approx_traffic><pubDate>Mon, 14 Dec 2026 05:05:00 -0800</pubDate>
        <link>https://trends.google.com/trending/rss?geo=ID</link></item>
    </channel></rss>`
    expect(parseFeed(xml, trends)).toEqual([{
      url: 'https://bola.kompas.com/persib-jdt/',
      title: 'Persib Tantang Johor Darul Ta\u2019zim',
      description: 'Sedang ramai dicari di Google Indonesia: "persib vs jdt" (200+ pencarian). Berita lain: Jadwal Persib Vs JDT',
      publishedAt: '2026-12-14T13:20:00.000Z',
      source: 'Kompas.com',
      hint: 'viral',
      imageUrl: 'https://encrypted-tbn2.gstatic.com/images?q=tbn:A',
    }])
  })
})

describe('isIndonesianOutlet', () => {
  it('accepts .id domains and known outlets, not foreign or unknown sites', () => {
    expect(isIndonesianOutlet('https://kabarterdepan.com/x')).toBe(false)
    expect(isIndonesianOutlet('https://www.kompas.com/x')).toBe(true)
    expect(isIndonesianOutlet('https://money.kompas.com/x')).toBe(true)
    expect(isIndonesianOutlet('https://onefootball.com/id/berita/1')).toBe(false)
    expect(isIndonesianOutlet('https://www.bola.net/x')).toBe(true)
    expect(isIndonesianOutlet('https://aktualita.co.id/x')).toBe(true)
    expect(isIndonesianOutlet('https://notdetik.com/x')).toBe(false)
    expect(isIndonesianOutlet('https://www.antaranews.com/berita/1')).toBe(false)
    expect(isIndonesianOutlet('https://jatim.antaranews.com/berita/1')).toBe(false)
    expect(isIndonesianOutlet('https://www.republika.co.id/berita/1')).toBe(false)
    expect(isIndonesianOutlet('https://www.bbc.com/indonesia/articles/1')).toBe(false)
    expect(isIndonesianOutlet('https://www.cnbc.com/2026/12/14/x.html')).toBe(false)
    expect(isIndonesianOutlet('https://www.cnbcindonesia.com/news/1')).toBe(true)
  })
})

describe('fairPick', () => {
  const item = (source: string, hour: number): FeedItem => ({
    url: `https://${source}.id/${hour}`, title: `${source} ${hour}`, description: '', source, hint: 'umum', imageUrl: null,
    publishedAt: new Date(Date.UTC(2026, 11, 14, hour)).toISOString(),
  })

  it("takes every feed's newest story before any feed's second, newest first, up to the limit", () => {
    const busy = [10, 9, 8, 7, 6].map((hour) => item('detik', hour))
    const quiet = [item('bbc', 3), item('bbc', 1)]
    const titles = (items: FeedItem[]) => items.map((entry) => entry.title)
    expect(titles(fairPick([...busy, ...quiet], 4))).toEqual(['detik 10', 'bbc 3', 'detik 9', 'bbc 1'])
    expect(titles(fairPick([...quiet, ...busy], 20))).toEqual(['detik 10', 'bbc 3', 'detik 9', 'bbc 1', 'detik 8', 'detik 7', 'detik 6'])
    expect(fairPick([], 5)).toEqual([])
  })
})
