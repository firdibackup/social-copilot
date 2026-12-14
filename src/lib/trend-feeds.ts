import type { TrendCategory } from './trend-options'

/*
 * The news feeds Ide Konten reads every hour: public RSS of Indonesian outlets, by desk. Only what the feed itself
 * carries is read: headline, link, date, short description and the thumbnail address the outlet put in it. Article
 * pages are never fetched and pictures are never downloaded or put in a carousel: the card shows the outlet's own
 * thumbnail from its server, and every idea links back to its source.
 */

export interface TrendFeed {
  url: string
  source: string
  /** The desk's usual category; the AI decides per story. */
  hint: TrendCategory
}

export const TREND_FEEDS: readonly TrendFeed[] = [
  { url: 'https://finance.detik.com/rss', source: 'detikFinance', hint: 'umkm' },
  { url: 'https://inet.detik.com/rss', source: 'detikInet', hint: 'teknologi' },
  { url: 'https://food.detik.com/rss', source: 'detikFood', hint: 'kuliner' },
  { url: 'https://wolipop.detik.com/rss', source: 'Wolipop', hint: 'fashion' },
  { url: 'https://hot.detik.com/rss', source: 'detikHot', hint: 'viral' },
  { url: 'https://health.detik.com/rss', source: 'detikHealth', hint: 'gaya_hidup' },
  { url: 'https://travel.detik.com/rss', source: 'detikTravel', hint: 'gaya_hidup' },
  { url: 'https://sport.detik.com/rss', source: 'detikSport', hint: 'olahraga' },
  { url: 'https://news.detik.com/rss', source: 'detikNews', hint: 'umum' },
  { url: 'https://news.detik.com/internasional/rss', source: 'detikNews', hint: 'dunia' },
  { url: 'https://www.beautynesia.id/rss', source: 'Beautynesia', hint: 'fashion' },
  { url: 'https://www.cnbcindonesia.com/entrepreneur/rss', source: 'CNBC Indonesia', hint: 'umkm' },
  { url: 'https://www.antaranews.com/rss/ekonomi-bisnis.xml', source: 'ANTARA', hint: 'umkm' },
  { url: 'https://feed.liputan6.com/rss/bisnis', source: 'Liputan6', hint: 'umkm' },
  { url: 'https://www.republika.co.id/rss/ekonomi', source: 'Republika', hint: 'umkm' },
  { url: 'https://www.cnnindonesia.com/ekonomi/rss', source: 'CNN Indonesia', hint: 'umkm' },
  { url: 'https://www.cnnindonesia.com/teknologi/rss', source: 'CNN Indonesia', hint: 'teknologi' },
  { url: 'https://www.cnbcindonesia.com/tech/rss', source: 'CNBC Indonesia', hint: 'teknologi' },
  { url: 'https://feed.liputan6.com/rss/tekno', source: 'Liputan6', hint: 'teknologi' },
  { url: 'https://www.antaranews.com/rss/tekno.xml', source: 'ANTARA', hint: 'teknologi' },
  { url: 'https://www.cnnindonesia.com/gaya-hidup/rss', source: 'CNN Indonesia', hint: 'gaya_hidup' },
  { url: 'https://www.cnbcindonesia.com/lifestyle/rss', source: 'CNBC Indonesia', hint: 'gaya_hidup' },
  { url: 'https://www.antaranews.com/rss/lifestyle.xml', source: 'ANTARA', hint: 'gaya_hidup' },
  { url: 'https://feed.liputan6.com/rss/lifestyle', source: 'Liputan6', hint: 'gaya_hidup' },
  { url: 'https://www.cnnindonesia.com/hiburan/rss', source: 'CNN Indonesia', hint: 'viral' },
  { url: 'https://feed.liputan6.com/rss/showbiz', source: 'Liputan6', hint: 'viral' },
  { url: 'https://www.cnnindonesia.com/olahraga/rss', source: 'CNN Indonesia', hint: 'olahraga' },
  { url: 'https://www.antaranews.com/rss/olahraga.xml', source: 'ANTARA', hint: 'olahraga' },
  { url: 'https://feed.liputan6.com/rss/bola', source: 'Liputan6', hint: 'olahraga' },
  { url: 'https://www.cnnindonesia.com/internasional/rss', source: 'CNN Indonesia', hint: 'dunia' },
  { url: 'https://feed.liputan6.com/rss/global', source: 'Liputan6', hint: 'dunia' },
  { url: 'https://www.antaranews.com/rss/terkini.xml', source: 'ANTARA', hint: 'umum' },
  { url: 'https://www.cnbcindonesia.com/news/rss', source: 'CNBC Indonesia', hint: 'umum' },
]

export interface FeedItem {
  url: string
  title: string
  /** The feed's description, tags and entities removed, at most 400 characters. */
  description: string
  publishedAt: string
  source: string
  hint: TrendCategory
  /** The thumbnail the outlet put in the feed (https only), shown on the card from its own server. */
  imageUrl: string | null
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : ''
    }
    return ENTITIES[code.toLowerCase()] ?? match
  })
}

/** Text of a tag's content: CDATA unwrapped, markup dropped, entities decoded, whitespace collapsed. */
export function cleanText(raw: string): string {
  const unwrapped = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  // Entities first: a description can carry escaped markup (&lt;img …&gt;) that must go too.
  return decodeEntities(decodeEntities(unwrapped).replace(/<[^>]*>/g, ' ')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

const tag = (block: string, name: string) => block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'))?.[1] ?? ''

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…`)

/**
 * The item's thumbnail: an enclosure, media:content or media:thumbnail image, else the first <img> of its description
 * or content. Only an absolute https address (an http one would be blocked on the page; detik sometimes leaves only
 * "?w=360"), and detik's at 720 px wide.
 */
export function feedImage(block: string): string | null {
  const unwrapped = decodeEntities(block.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'))
  const candidates = [
    ...unwrapped.matchAll(/<(?:enclosure|media:content|media:thumbnail)\b[^>]*?\burl=["']([^"']+)["'][^>]*>/gi),
    ...unwrapped.matchAll(/<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi),
  ].map((match) => decodeEntities(match[1]).trim())
  const found = candidates.find((url) => /^https:\/\/[^\s"'<>]+$/.test(url) && url.length <= 1000)
  return found ? sharper(found) : null
}

/** detik's CDN sizes by ?w=; its feeds (detik, CNN Indonesia) ask for 360 px, blurry on a phone card, so ask for 720. */
function sharper(url: string): string {
  if (!url.startsWith('https://akcdn.detik.net.id/')) return url
  return url.replace(/([?&]w=)(\d+)(?=&|$)/, (match, key: string, width: string) => (Number(width) < 720 ? `${key}720` : match))
}

/** The items of an RSS 2.0 feed with a web link, a title and a readable date; anything else is skipped. */
export function parseFeed(xml: string, feed: TrendFeed): FeedItem[] {
  const items: FeedItem[] = []
  for (const [, block] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const link = cleanText(tag(block, 'link'))
    const guid = cleanText(tag(block, 'guid'))
    const url = [link, guid].find((value) => /^https?:\/\/\S+$/.test(value) && value.length <= 1000)
    const title = clip(cleanText(tag(block, 'title')), 300)
    const time = Date.parse(cleanText(tag(block, 'pubDate')))
    if (!url || !title || !Number.isFinite(time)) continue
    items.push({
      url,
      title,
      description: clip(cleanText(tag(block, 'description')), 400),
      publishedAt: new Date(time).toISOString(),
      source: feed.source,
      hint: feed.hint,
      imageUrl: feedImage(block),
    })
  }
  return items
}

/**
 * Splits values for `.in()` filters so each query string stays under `budget` bytes once encoded: the gateway in front
 * of the self-hosted Supabase answers 502 when a GET line passes about 4 KB (30 detik links already do).
 */
export function chunkByLength(values: readonly string[], budget = 1500): string[][] {
  const chunks: string[][] = []
  let chunk: string[] = []
  let size = 0
  for (const value of values) {
    const length = encodeURIComponent(value).length + 3
    if (chunk.length && size + length > budget) {
      chunks.push(chunk)
      chunk = []
      size = 0
    }
    chunk.push(value)
    size += length
  }
  if (chunk.length) chunks.push(chunk)
  return chunks
}
