/**
 * Boost FYP reads the story it was made from, only when the owner presses Buat (CEO, 15 Dec 2026): the article's full
 * text as material for the script (never shown or stored as is), and its lead photo for the cover unless its credit
 * names someone the outlet can't speak for. Everything here is pure except readArticle, which fetches.
 */

/** Outlets whose terms keep their text out: the script falls back to the RSS summary (CEO §8). */
const EXCLUDED_HOSTS = /(^|\.)(republika\.co\.id|antaranews\.com|antaranews\.co\.id)$/i
/** Photos the outlet does not own: agencies, stock, social posts, handouts, "Istimewa" (CEO §8, Browser Operator 4723). */
const THIRD_PARTY = /\b(reuters|afp|ap(?: photo)?|antara|getty|shutterstock|istock(?:photo)?|pexels|unsplash|freepik|magnific|pixabay|instagram|youtube|tiktok|twitter|facebook|pinterest|x\.com|screenshot|tangkapan layar|istimewa|ist|dok\.?\s*pribadi|dokumentasi pribadi|media sosial|courtesy|handout|epa|bloomberg|xinhua|anadolu|via)\b/i
/** The same owners named anywhere in a caption that has no readable credit. ANTARA in capitals: "antara" is a word. */
const AGENCY = /\b(reuters|afp|getty|shutterstock|istock(?:photo)?|pexels|unsplash|freepik|magnific|pixabay|pinterest|istimewa|epa|xinhua|anadolu)\b/i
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
export const plain = (html: string) => decode(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()

export const isExcludedHost = (url: string) => {
  try {
    return EXCLUDED_HOSTS.test(new URL(url).hostname)
  } catch {
    return true
  }
}

/** Where the story's text starts on a page that breaks it with <br> in one block (SINDOnews) instead of <p>. */
const ARTICLE_BLOCK = /<(?:div|article|section)\b[^>]*(?:(?:id|class)="[^"]*\b(?:detail-desc|detail[-_]?text|detail[-_]?content|article[-_]?(?:body|content|text)|content[-_]?article|read__content|entry-content|post-content)\b[^"]*"|itemprop="articleBody")[^>]*>/i
/** What follows the story in that block's neighbourhood: paging, related stories, tags. */
const AFTER_BLOCK = /<(?:div|section|ul)\b[^>]*class="[^"]*\b(?:paging|pagination|lihat-juga|baca-juga|related|terkait|tags?|komentar|comments?)\b/i

/** The story's paragraphs: every <p> outside scripts, captions, menus and footers, without "Baca juga" and the like. */
export function articleParagraphs(html: string): string[] {
  const body = html.replace(/<(script|style|noscript|figure|figcaption|nav|footer|header|aside|form|table|template)\b[\s\S]*?<\/\1>/gi, ' ')
  const paragraphs = taggedParagraphs(body)
  if (paragraphs.join('\n').length >= MIN_TEXT) return paragraphs
  const broken = brokenParagraphs(body)
  return broken.join('\n').length > paragraphs.join('\n').length ? broken : paragraphs
}

/** The story's lines when its block has no <p>: split at <br> and at every block tag. */
function brokenParagraphs(body: string): string[] {
  const start = ARTICLE_BLOCK.exec(body)
  if (!start) return []
  const rest = body.slice(start.index + start[0].length)
  const end = AFTER_BLOCK.exec(rest)?.index ?? rest.length
  const out: string[] = []
  for (const line of rest.slice(0, end).split(/<br\s*\/?>|<\/?(?:div|section|article|ul|ol|li|h[1-6]|p|blockquote)\b[^>]*>/i)) {
    const text = plain(line)
    if (text.length < 40 || JUNK.test(text) || out.includes(text)) continue
    out.push(text)
  }
  return out
}

function taggedParagraphs(body: string): string[] {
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

/**
 * The story's later pages linked from its first: `<path>/2` or `<path>?page=2` (Liputan6, IDX, Fimela, Beautynesia).
 * SINDOnews links them by paragraph (`<path>/6`, `<path>/12`) and names the page in an attribute.
 */
export function nextPageUrls(html: string, url: string): string[] {
  const base = new URL(url)
  const path = base.pathname.replace(/\/$/, '')
  const pages = new Map<number, string>()
  for (const match of html.matchAll(/<[a-z]+\b[^>]*?\bhref="([^"]+)"[^>]*>/gi)) {
    let link: URL
    try {
      link = new URL(decode(match[1]), base)
    } catch {
      continue
    }
    if (link.hostname !== base.hostname) continue
    const tail = link.pathname.startsWith(`${path}/`) ? /^\/(\d+)\/?$/.exec(link.pathname.slice(path.length))?.[1] : undefined
    const query = link.pathname.replace(/\/$/, '') === path ? link.searchParams.get('page') : null
    const named = tail ? /data-ci-pagination-page="(\d+)"/.exec(match[0])?.[1] : undefined
    const page = Number(named ?? tail ?? query)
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
 * never used. Other outlets: the article's og:image, else the RSS picture. Its size is checked once downloaded.
 */
export function newsPhotoUrl(rssImage: string | null, html: string, articleUrl: string): string | null {
  const og = meta(html, 'og:image')
  const ogImage = og ? decode(og) : null
  const detik = (value: string | null) => Boolean(value && /\bdetik\.net\.id\//.test(value))
  // detik's clean photo is the RSS one; elsewhere the RSS one is often a small thumbnail of the og:image.
  const candidates = detik(rssImage) ? [rssImage, ogImage] : [ogImage, rssImage]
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
    return url.toString()
  }
  return null
}

/** Words that introduce a photo's credit: "Foto: …", "FOTO/dok…", "Dok. …", "(Doc: …)". */
const CREDIT_LABEL = /\b(?:foto|photo|dok|doc)\s*[:/.]/i

/** The lead photo's caption: a <figcaption>, or the first caption block (Okezone, IDX, Kompas, SINDO) that has a credit. */
function photoCaption(html: string): string {
  const body = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
  const figure = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(body)?.[1]
  const blocks = [...body.matchAll(/<([a-z0-9]+)\b[^>]*class="[^"]*(?:\b|_)(?:caption|desc|keterangan)[^"]*"[^>]*>([\s\S]{0,900}?)<\/\1>/gi)]
  return [...(figure ? [figure] : []), ...blocks.map((match) => match[2])].map((inner) => plain(inner).replace(/\\+$/, '').trim())
    .find((text) => CREDIT_LABEL.test(text) || /\([^()]{3,80}\)\.?$/.test(text) || AGENCY.test(text)) ?? ''
}

/** The lead photo's credit as the outlet printed it, e.g. "Grandyos Zafna/detikcom"; null when there is none to read. */
export function photoCredit(html: string): string | null {
  const text = photoCaption(html)
  const bracket = /\(([^()]{3,80})\)\s*\.?$/.exec(text)?.[1]
  const after = /\b(?:foto|photo)\s*[:/]\s*([^()]{2,80})$/i.exec(text)?.[1] ?? /\b((?:dok|doc)\s*[:.]\s*[^()]{2,80})$/i.exec(text)?.[1]
  const credit = (bracket ?? after)?.trim().replace(/^(?:foto|photo|doc)\s*[:/]\s*/i, '').replace(/[).\s]+$/, '')
  return credit || null
}

/**
 * The cover may use the outlet's lead photo unless its credit names an agency, a stock site, a social account or
 * "Istimewa" (unknown owner): those the outlet can't speak for. A caption without a readable credit is searched for
 * the same names. The credit is always printed on the photo (the owner's decision of 15 Dec 2026, over CEO §8, which
 * asked for the outlet's own name and left nine stories in ten without a picture).
 */
export function creditAllowed(credit: string | null, caption = ''): boolean {
  if (credit) return !THIRD_PARTY.test(credit)
  return !AGENCY.test(caption) && !/\bANTARA\b/.test(caption)
}

export interface Article {
  /** The story's text over all its pages; '' when it could not be read (the RSS summary is used instead). */
  text: string
  /** The cover photo's address and printed credit (null: none could be read), or null when the cover may use no photo. */
  photo: { url: string; credit: string | null } | null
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
export async function readArticle(url: string, rssImage: string | null, signal: AbortSignal): Promise<Article> {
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
    photo: photoUrl && creditAllowed(credit, photoCaption(first)) ? { url: photoUrl, credit } : null,
  }
}
