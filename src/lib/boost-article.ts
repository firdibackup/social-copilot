/**
 * Boost FYP reads the story it was made from, only when the owner presses Buat (CEO, 15 Dec 2026): the article's full
 * text as material for the script (never shown or stored as is), and its lead photo for the cover when the photo is
 * clearly the outlet's own. Everything here is pure except readArticle, which fetches.
 */

/** Outlets whose terms keep their text out: the script falls back to the RSS summary (CEO §8). */
const EXCLUDED_HOSTS = /(^|\.)(republika\.co\.id|antaranews\.com|antaranews\.co\.id)$/i
/** Photos the outlet does not own: agencies, stock, social posts, handouts, "Istimewa" (CEO §8, Browser Operator 4723). */
const THIRD_PARTY = /\b(reuters|afp|ap(?: photo)?|antara|getty|shutterstock|istock(?:photo)?|pexels|unsplash|freepik|pixabay|instagram|youtube|tiktok|twitter|facebook|pinterest|x\.com|screenshot|tangkapan layar|istimewa|ist|dok\.?\s*pribadi|dokumentasi pribadi|media sosial|courtesy|handout|epa|bloomberg|xinhua|anadolu|via)\b/i
const JUNK = /^(baca juga|lihat juga|simak( juga)? video|advertisement|scroll to continue|gambas|saksikan( juga)? video|tonton juga|ikuti (kami|berita)|follow|dapatkan (berita|update)|download|unduh|berlangganan|subscribe|copyright|©|mau jadi bagian|bergabung|join |artikel ini telah)/i
const MAX_PAGES = 6
const MAX_TEXT = 12_000
/** Below this the page is not the story (paywall, script-only page): the RSS summary is used. */
const MIN_TEXT = 400

const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…',
}
const decode = (text: string) => text
  .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
  .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
const plain = (html: string) => decode(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()

export const isExcludedHost = (url: string) => {
  try {
    return EXCLUDED_HOSTS.test(new URL(url).hostname)
  } catch {
    return true
  }
}

/** The story's paragraphs: every <p> outside scripts, captions, menus and footers, without "Baca juga" and the like. */
export function articleParagraphs(html: string): string[] {
  const body = html.replace(/<(script|style|noscript|figure|figcaption|nav|footer|header|aside|form|table|template)\b[\s\S]*?<\/\1>/gi, ' ')
  const out: string[] = []
  for (const match of body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const text = plain(match[1])
    if (text.length < 40 || JUNK.test(text) || out.includes(text)) continue
    out.push(text)
  }
  return out
}

/** The first page to read: detik's one-page version of a story split over pages. */
export function firstPageUrl(url: string): string {
  const parsed = new URL(url)
  if (/(^|\.)detik\.com$/i.test(parsed.hostname)) parsed.searchParams.set('single', '1')
  return parsed.toString()
}

/** The story's later pages linked from its first: `<path>/2` or `<path>?page=2` (Liputan6, IDX, Fimela, Beautynesia). */
export function nextPageUrls(html: string, url: string): string[] {
  const base = new URL(url)
  const path = base.pathname.replace(/\/$/, '')
  const pages = new Map<number, string>()
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    let link: URL
    try {
      link = new URL(decode(match[1]), base)
    } catch {
      continue
    }
    if (link.hostname !== base.hostname) continue
    const tail = link.pathname.startsWith(`${path}/`) ? /^\/(\d+)\/?$/.exec(link.pathname.slice(path.length))?.[1] : undefined
    const query = link.pathname.replace(/\/$/, '') === path ? link.searchParams.get('page') : null
    const page = Number(tail ?? query)
    if (Number.isInteger(page) && page >= 2 && page <= MAX_PAGES) pages.set(page, link.toString())
  }
  return [...pages.entries()].sort(([a], [b]) => a - b).map(([, link]) => link)
}

const meta = (html: string, property: string) =>
  new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i').exec(html)?.[1]
  ?? new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`, 'i').exec(html)?.[1]

/**
 * Where the cover photo comes from. detik's CDN (detik, CNN Indonesia, CNBC Indonesia) serves the clean photo at any
 * width, so the RSS picture is asked for at 1200 px; its og:image carries the "detikcom" watermark (/api/wm/) and is
 * never used. Other outlets: the article's og:image. Its size is checked once downloaded.
 */
export function newsPhotoUrl(rssImage: string | null, html: string, articleUrl: string): string | null {
  const og = meta(html, 'og:image')
  const candidates = [rssImage, og ? decode(og) : null]
  for (const candidate of candidates) {
    if (!candidate) continue
    let url: URL
    try {
      url = new URL(candidate, articleUrl)
    } catch {
      continue
    }
    if (url.protocol !== 'https:' || /\/api\/wm\//.test(url.pathname) || /gstatic\.com$/.test(url.hostname)) continue
    if (/(^|\.)detik\.net\.id$/.test(url.hostname)) {
      url.searchParams.set('w', '1200')
      url.searchParams.set('q', '90')
      return url.toString()
    }
    if (candidate === og) return url.toString()
  }
  return null
}

/** The lead photo's credit as the outlet printed it, e.g. "Grandyos Zafna/detikcom"; null when there is none to read. */
export function photoCredit(html: string): string | null {
  const body = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
  // The lead photo's caption: a <figcaption>, or the caption block outlets such as Okezone and IDX use instead.
  const caption = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(body)?.[1]
    ?? [...body.matchAll(/<([a-z0-9]+)\b[^>]*class="[^"]*\b(?:caption|desc|keterangan)[^"]*"[^>]*>([\s\S]{0,600}?)<\/\1>/gi)]
      .map((match) => match[2]).find((inner) => /(?:foto|photo|dok|doc)\s*:/i.test(plain(inner)))
  if (!caption) return null
  const text = plain(caption)
  const bracket = /\(([^()]{3,80})\)\s*$/.exec(text)?.[1]?.replace(/^(?:foto|photo|dok|doc)\s*:\s*/i, '')
  const after = /(?:foto|photo|dok|doc)\s*:\s*([^()]{2,80})\)?\s*$/i.exec(text)?.[1]
  const credit = (bracket ?? after)?.trim().replace(/[).\s]+$/, '')
  return credit || null
}

/** The outlet's names a credit of its own carries: "detik" for inet.detik.com, "cnn" for cnnindonesia.com. */
function outletTokens(articleUrl: string, source: string): string[] {
  const parts = new URL(articleUrl).hostname.split('.')
  const label = parts.length >= 3 && parts.at(-2)!.length <= 3 ? parts.at(-3)! : parts.at(-2)!
  const tokens = [label, label.replace(/indonesia$/, ''), label.replace(/news$/, ''), label.replace(/channel$/, ''),
    source.toLowerCase().replace(/[^a-z0-9]/g, '')]
  return [...new Set(tokens)].filter((token) => token.length >= 3)
}

/**
 * A photo goes on the cover only when its credit names the outlet itself and no agency, stock site, social account or
 * "Istimewa": permission from the outlet does not cover those (Browser Operator: ~35% of lead photos).
 */
export function creditAllowed(credit: string | null, articleUrl: string, source: string): boolean {
  if (!credit || THIRD_PARTY.test(credit)) return false
  const flat = credit.toLowerCase().replace(/[^a-z0-9]/g, '')
  return outletTokens(articleUrl, source).some((token) => flat.includes(token))
}

export interface Article {
  /** The story's text over all its pages; '' when it could not be read (the RSS summary is used instead). */
  text: string
  /** The cover photo's address and credit, or null when the story has no photo the cover may use. */
  photo: { url: string; credit: string } | null
}

const USER_AGENT = 'Mozilla/5.0 (compatible; CarouselyBot/1.0; +https://carousely.ai.id)'

async function fetchPage(url: string, signal: AbortSignal): Promise<string | null> {
  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'text/html' }, redirect: 'follow',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) }).catch(() => null)
  if (!response?.ok || !(response.headers.get('content-type') ?? '').includes('html')) return null
  const html = await response.text()
  return html.length > 3_000_000 ? html.slice(0, 3_000_000) : html
}

/** The story at `url` (with its later pages) and its cover photo, best effort: a failure gives an empty Article. */
export async function readArticle(url: string, rssImage: string | null, source: string, signal: AbortSignal): Promise<Article> {
  if (isExcludedHost(url)) return { text: '', photo: null }
  const first = await fetchPage(firstPageUrl(url), signal)
  if (!first) return { text: '', photo: null }
  const paragraphs = articleParagraphs(first)
  for (const next of nextPageUrls(first, url)) {
    if (paragraphs.join('\n').length > MAX_TEXT) break
    const html = await fetchPage(next, signal)
    if (html) paragraphs.push(...articleParagraphs(html).filter((text) => !paragraphs.includes(text)))
  }
  const joined = paragraphs.join('\n\n').slice(0, MAX_TEXT)
  const credit = photoCredit(first)
  const photoUrl = newsPhotoUrl(rssImage, first, url)
  return {
    text: joined.length >= MIN_TEXT ? joined : '',
    photo: photoUrl && credit && creditAllowed(credit, url, source) ? { url: photoUrl, credit } : null,
  }
}
