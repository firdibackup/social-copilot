import type { TrendCategory } from './trend-options'

/*
 * The news feeds Ide Konten reads every hour: public RSS of Indonesian outlets, by desk, and Google Trends Indonesia
 * and its provinces (what people search for now, each with the news Google links to it; only Indonesian outlets, no
 * betting pages). Only what the feed itself carries is read:
 * headline, link, date, short description and the thumbnail address the outlet put in it. Article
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
  { url: 'https://feed.fimela.com/rss/food', source: 'Fimela', hint: 'kuliner' },
  { url: 'https://www.detik.com/properti/rss', source: 'detikProperti', hint: 'umkm' },
  { url: 'https://www.detik.com/pop/rss', source: 'detikPop', hint: 'viral' },
  { url: 'https://wolipop.detik.com/rss', source: 'Wolipop', hint: 'fashion' },
  { url: 'https://hot.detik.com/rss', source: 'detikHot', hint: 'viral' },
  { url: 'https://health.detik.com/rss', source: 'detikHealth', hint: 'gaya_hidup' },
  { url: 'https://travel.detik.com/rss', source: 'detikTravel', hint: 'gaya_hidup' },
  { url: 'https://sport.detik.com/rss', source: 'detikSport', hint: 'olahraga' },
  { url: 'https://trends.google.com/trending/rss?geo=ID', source: 'Google Trends', hint: 'viral' },
  // Provinces: the national list has only 10 terms; these add what people search for in each region.
  { url: 'https://trends.google.com/trending/rss?geo=ID-JK', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-JB', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-JT', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-JI', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-YO', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-BT', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-BA', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-SU', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-SN', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-KT', source: 'Google Trends', hint: 'viral' },
  { url: 'https://trends.google.com/trending/rss?geo=ID-RI', source: 'Google Trends', hint: 'viral' },
  { url: 'https://news.detik.com/rss', source: 'detikNews', hint: 'umum' },
  { url: 'https://news.detik.com/internasional/rss', source: 'detikNews', hint: 'dunia' },
  { url: 'https://www.beautynesia.id/rss', source: 'Beautynesia', hint: 'fashion' },
  { url: 'https://feed.fimela.com/rss/fashion', source: 'Fimela', hint: 'fashion' },
  { url: 'https://sindikasi.okezone.com/index.php/rss/12/RSS2.0', source: 'Okezone', hint: 'fashion' },
  { url: 'https://editorial.femaledaily.com/feed', source: 'Female Daily', hint: 'fashion' },
  { url: 'https://oto.detik.com/rss', source: 'detikOto', hint: 'teknologi' },
  { url: 'https://www.detik.com/edu/rss', source: 'detikEdu', hint: 'umum' },
  { url: 'https://www.cnbcindonesia.com/entrepreneur/rss', source: 'CNBC Indonesia', hint: 'umkm' },
  { url: 'https://www.antaranews.com/rss/ekonomi-bisnis.xml', source: 'ANTARA', hint: 'umkm' },
  { url: 'https://feed.liputan6.com/rss/bisnis', source: 'Liputan6', hint: 'umkm' },
  { url: 'https://sindikasi.okezone.com/index.php/rss/11/RSS2.0', source: 'Okezone', hint: 'umkm' },
  { url: 'https://ekbis.sindonews.com/rss', source: 'SINDOnews', hint: 'umkm' },
  { url: 'https://katadata.co.id/rss', source: 'Katadata', hint: 'umkm' },
  { url: 'https://www.idxchannel.com/rss', source: 'IDX Channel', hint: 'umkm' },
  { url: 'https://www.cnbcindonesia.com/market/rss', source: 'CNBC Indonesia', hint: 'umkm' },
  { url: 'https://www.republika.co.id/rss/ekonomi', source: 'Republika', hint: 'umkm' },
  { url: 'https://www.cnnindonesia.com/ekonomi/rss', source: 'CNN Indonesia', hint: 'umkm' },
  { url: 'https://www.cnnindonesia.com/teknologi/rss', source: 'CNN Indonesia', hint: 'teknologi' },
  { url: 'https://www.cnbcindonesia.com/tech/rss', source: 'CNBC Indonesia', hint: 'teknologi' },
  { url: 'https://feed.liputan6.com/rss/tekno', source: 'Liputan6', hint: 'teknologi' },
  { url: 'https://feed.liputan6.com/rss/otomotif', source: 'Liputan6', hint: 'teknologi' },
  { url: 'https://sindikasi.okezone.com/index.php/rss/16/RSS2.0', source: 'Okezone', hint: 'teknologi' },
  { url: 'https://tekno.sindonews.com/rss', source: 'SINDOnews', hint: 'teknologi' },
  { url: 'https://gizmologi.id/feed/', source: 'Gizmologi', hint: 'teknologi' },
  { url: 'https://www.antaranews.com/rss/tekno.xml', source: 'ANTARA', hint: 'teknologi' },
  { url: 'https://www.cnnindonesia.com/gaya-hidup/rss', source: 'CNN Indonesia', hint: 'gaya_hidup' },
  { url: 'https://www.cnbcindonesia.com/lifestyle/rss', source: 'CNBC Indonesia', hint: 'gaya_hidup' },
  { url: 'https://www.antaranews.com/rss/lifestyle.xml', source: 'ANTARA', hint: 'gaya_hidup' },
  { url: 'https://feed.liputan6.com/rss/lifestyle', source: 'Liputan6', hint: 'gaya_hidup' },
  { url: 'https://feed.liputan6.com/rss/health', source: 'Liputan6', hint: 'gaya_hidup' },
  { url: 'https://feed.liputan6.com/rss/citizen6', source: 'Liputan6', hint: 'gaya_hidup' },
  { url: 'https://www.hipwee.com/feed/', source: 'Hipwee', hint: 'gaya_hidup' },
  { url: 'https://lifestyle.sindonews.com/rss', source: 'SINDOnews', hint: 'gaya_hidup' },
  { url: 'https://www.cnnindonesia.com/hiburan/rss', source: 'CNN Indonesia', hint: 'viral' },
  { url: 'https://feed.liputan6.com/rss/showbiz', source: 'Liputan6', hint: 'viral' },
  { url: 'https://www.antaranews.com/rss/hiburan.xml', source: 'ANTARA', hint: 'viral' },
  { url: 'https://sindikasi.okezone.com/index.php/rss/13/RSS2.0', source: 'Okezone', hint: 'viral' },
  { url: 'https://www.kapanlagi.com/feed/index.xml', source: 'KapanLagi', hint: 'viral' },
  { url: 'https://www.cnnindonesia.com/olahraga/rss', source: 'CNN Indonesia', hint: 'olahraga' },
  { url: 'https://www.antaranews.com/rss/olahraga.xml', source: 'ANTARA', hint: 'olahraga' },
  { url: 'https://feed.liputan6.com/rss/bola', source: 'Liputan6', hint: 'olahraga' },
  { url: 'https://sports.sindonews.com/rss', source: 'SINDOnews', hint: 'olahraga' },
  { url: 'https://sindikasi.okezone.com/index.php/rss/2/RSS2.0', source: 'Okezone', hint: 'olahraga' },
  { url: 'https://sindikasi.okezone.com/index.php/rss/14/RSS2.0', source: 'Okezone', hint: 'olahraga' },
  { url: 'https://www.cnnindonesia.com/internasional/rss', source: 'CNN Indonesia', hint: 'dunia' },
  { url: 'https://feed.liputan6.com/rss/global', source: 'Liputan6', hint: 'dunia' },
  { url: 'https://feeds.bbci.co.uk/indonesia/rss.xml', source: 'BBC News Indonesia', hint: 'dunia' },
  { url: 'https://international.sindonews.com/rss', source: 'SINDOnews', hint: 'dunia' },
  { url: 'https://www.antaranews.com/rss/terkini.xml', source: 'ANTARA', hint: 'umum' },
  { url: 'https://www.cnbcindonesia.com/news/rss', source: 'CNBC Indonesia', hint: 'umum' },
  { url: 'https://www.cnnindonesia.com/nasional/rss', source: 'CNN Indonesia', hint: 'umum' },
  { url: 'https://sindikasi.okezone.com/index.php/rss/1/RSS2.0', source: 'Okezone', hint: 'umum' },
  { url: 'https://lapi.kumparan.com/v2.0/rss/', source: 'kumparan', hint: 'umum' },
  { url: 'https://www.inews.id/feed', source: 'iNews', hint: 'umum' },
  { url: 'https://nasional.sindonews.com/rss', source: 'SINDOnews', hint: 'umum' },
  { url: 'https://feed.liputan6.com/rss/news', source: 'Liputan6', hint: 'umum' },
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

const httpsUrl = (value: string) => (/^https:\/\/[^\s"'<>]+$/.test(value) && value.length <= 1000 ? value : null)

/** Betting and odds pages ride on sports trends; never an idea's link. */
const GAMBLING = /\b(odds|betting|taruhan|slot|togel|judi|casino|kasino|gacor|prediksi skor|prediksi-skor)\b|oddsportal|dongqiudi/i

/** Indonesian outlets Google links to: a .id domain, or a known outlet on .com/.net/.co. */
const OUTLET_HOSTS = /(^|\.)(detik|kompas|cnnindonesia|cnbcindonesia|liputan6|tribunnews|okezone|sindonews|kumparan|tempo|antaranews|suara|viva|idntimes|merdeka|bola|kapanlagi|jpnn|beritasatu|bisnis|kontan|katadata|republika|jawapos|grid|fimela|hipwee|brilio|dream|wolipop|beautynesia|haibunda|insertlive|cnbc|medcom|metrotvnews|kompasiana|tvonenews|idxchannel|inews|okezone|celebrities|matamata|herstory|popbela|femaledaily|bolasport|goal)\.(com|net|co|tv)$/i

export function isIndonesianOutlet(url: string): boolean {
  const host = new URL(url).hostname.toLowerCase()
  return host.endsWith('.id') || OUTLET_HOSTS.test(host)
}

/**
 * A Google Trends item: a search term with its rough search count and the news Google links to it. The story is the
 * first linked article (its link, headline, outlet and picture); the term and the other headlines become its
 * description, so the model knows people are searching for it.
 */
function trendsItem(block: string, feed: TrendFeed): FeedItem | null {
  const news = [...block.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/gi)].map(([, item]) => ({
    url: httpsUrl(cleanText(tag(item, 'ht:news_item_url'))),
    title: cleanText(tag(item, 'ht:news_item_title')),
    source: cleanText(tag(item, 'ht:news_item_source')),
    picture: httpsUrl(cleanText(tag(item, 'ht:news_item_picture'))),
  })).filter((item) => item.url && item.title && isIndonesianOutlet(item.url) && !GAMBLING.test(`${item.url} ${item.title}`))
  const term = cleanText(tag(block, 'title'))
  const time = Date.parse(cleanText(tag(block, 'pubDate')))
  // A term with only betting, foreign or unknown sites behind it isn't an idea for an Indonesian shop.
  if (!news.length || !term || GAMBLING.test(term) || !Number.isFinite(time)) return null
  const traffic = cleanText(tag(block, 'ht:approx_traffic'))
  const others = news.slice(1).map((item) => item.title).join('; ')
  return {
    url: news[0].url!,
    title: clip(news[0].title, 300),
    description: clip(`Sedang ramai dicari di Google Indonesia: "${term}"${traffic ? ` (${traffic} pencarian)` : ''}.${others ? ` Berita lain: ${others}` : ''}`, 400),
    publishedAt: new Date(time).toISOString(),
    source: clip(news[0].source || feed.source, 80),
    hint: feed.hint,
    imageUrl: httpsUrl(cleanText(tag(block, 'ht:picture'))) ?? news[0].picture,
  }
}

/** The items of an RSS 2.0 feed with a web link, a title and a readable date; anything else is skipped. */
export function parseFeed(xml: string, feed: TrendFeed): FeedItem[] {
  const items: FeedItem[] = []
  for (const [, block] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    if (/<ht:news_item>/i.test(block)) {
      const item = trendsItem(block, feed)
      if (item) items.push(item)
      continue
    }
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

/**
 * At most `max` stories for a run, shared fairly: every feed's newest story first (newest feeds first), then every
 * feed's second, and so on, so a busy desk can't take the whole run and a quiet one still gets judged.
 */
export function fairPick(items: readonly FeedItem[], max: number): FeedItem[] {
  const byFeed = new Map<string, FeedItem[]>()
  for (const item of [...items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))) {
    const key = `${item.source}|${item.hint}`
    byFeed.set(key, [...(byFeed.get(key) ?? []), item])
  }
  const queues = [...byFeed.values()]
  const picked: FeedItem[] = []
  for (let round = 0; picked.length < max && queues.some((queue) => queue.length > round); round++) {
    for (const queue of queues) {
      if (picked.length >= max) break
      if (queue[round]) picked.push(queue[round])
    }
  }
  return picked
}
