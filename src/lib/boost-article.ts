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
    const url = candidate && cleanPhotoUrl(candidate, articleUrl)
    if (url) return url
  }
  return null
}

/** The address a photo is fetched at, or null for one that is never used (a watermark, a search thumbnail, no HTTPS). */
function cleanPhotoUrl(address: string, articleUrl: string): string | null {
  let url: URL
  try {
    url = new URL(address, articleUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || /\/api\/wm\//.test(url.pathname) || /gstatic\.com$/.test(url.hostname)) return null
  if (/(^|\.)detik\.net\.id$/.test(url.hostname)) {
    url.searchParams.set('w', '1200')
    url.searchParams.set('q', '90')
  }
  return url.toString()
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

/** The credit in a caption as the outlet printed it, e.g. "Grandyos Zafna/detikcom"; null when there is none to read. */
export function captionCredit(caption: string): string | null {
  const bracket = /\(([^()]{3,80})\)\s*\.?$/.exec(caption)?.[1]
  const after = /\b(?:foto|photo)\s*[:/]\s*([^()]{2,80})$/i.exec(caption)?.[1] ?? /\b((?:dok|doc)\s*[:.]\s*[^()]{2,80})$/i.exec(caption)?.[1]
  const credit = (bracket ?? after)?.trim().replace(/^(?:foto|photo|doc)\s*[:/]\s*/i, '').replace(/[).\s]+$/, '')
  return credit || null
}

/** The lead photo's credit; null when there is none to read. */
export const photoCredit = (html: string) => captionCredit(photoCaption(html))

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

/** A photo of the article: its address, what the outlet wrote under it, and whose it is (null: not readable). */
export interface ArticlePhoto { url: string; caption: string; credit: string | null }

/** A social account's picture or a handout, wherever the caption says so: not the outlet's to share. */
const LENT = /(?:^|\s|\()@\w|\b(?:threads|courtesy|handout|(?:press|pr|publicity) (?:photo|picture))\b/i
/** Photos of one story a reel looks at besides the lead one. */
const MAX_PHOTOS = 8

/**
 * The photos inside the story that carry a caption of their own, in order and without the lead one (`lead`, its
 * address). The caption is what tells them from a banner or a related story's thumbnail, and what they may be shown
 * for; one whose credit the outlet can't speak for is left out, as for the cover.
 */
export function articlePhotos(html: string, articleUrl: string, lead: string | null = null): ArticlePhoto[] {
  const body = html.replace(/<(script|style|noscript|nav|footer|aside|form|template)\b[\s\S]*?<\/\1>/gi, ' ')
  const file = (url: string) => new URL(url).pathname.replace(/^.*\//, '').replace(/[-_]\d+x\d+(?=\.\w+$)|_169(?=\.\w+$)/, '')
  const taken = new Set(lead ? [file(lead)] : [])
  const out: ArticlePhoto[] = []
  const images = [...body.matchAll(/<img\b[^>]*>/gi)]
  for (const [index, match] of images.entries()) {
    const address = ['data-src', 'data-original', 'data-lazy-src', 'src']
      .map((name) => new RegExp(`\\s${name}=["']([^"']+)["']`, 'i').exec(match[0])?.[1]).find((value) => value && !/^data:|\.(?:gif|svg)(?:$|\?)/i.test(value))
    const url = address ? cleanPhotoUrl(decode(address), articleUrl) : null
    if (!url || taken.has(file(url))) continue
    const after = body.slice(match.index + match[0].length, Math.min(images[index + 1]?.index ?? Infinity, match.index + match[0].length + 1_500))
    const caption = captionAfter(after)
    const credit = captionCredit(caption)
    if (caption.length < 15 || LENT.test(caption) || !creditAllowed(credit, caption)) continue
    taken.add(file(url))
    out.push({ url, caption, credit })
    if (out.length === MAX_PHOTOS) break
  }
  return out
}

/** The caption right after a picture: its <figcaption>, a caption block, or the cell of detik's inserted photo table. */
function captionAfter(html: string): string {
  // A table is only a picture's frame when its text gives a credit: related stories come in tables too.
  const cell = plain(/^([\s\S]{0,900}?)<\/table>/i.exec(html)?.[1] ?? '')
  const inner = /^(?:(?!<\/figure>)[\s\S])*?<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(html)?.[1]
    ?? /^(?:\s|<\/?(?:a|div|span|picture|source|p|br|center)\b[^>]*>)*?<([a-z0-9]+)\b[^>]*class="[^"]*(?:caption|keterangan)[^"]*"[^>]*>([\s\S]{0,900}?)<\/\1>/i.exec(html)?.[2]
    ?? (CREDIT_LABEL.test(cell) || captionCredit(cell) ? cell : '')
  return inner ? plain(inner).replace(/\\+$/, '').trim().slice(0, 400) : ''
}

/**
 * The day the story came out, as YYYY-MM-DD: the page's `article:published_time`, else its JSON-LD `datePublished`;
 * null without either. The day is the one the page itself wrote; only an Indonesian page that writes UTC is read in
 * Jakarta's time. A feed's date is never used: it can be the day the feed picked the story up (QA, 28 Dec 2026).
 */
export function publishedDay(html: string, now = Date.now()): string | null {
  const jsonLd = [...html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => /"datePublished"\s*:\s*"([^"]+)"/.exec(match[1])?.[1])
  for (const written of [meta(html, 'article:published_time'), ...jsonLd]) {
    const day = /^\s*(\d{4}-\d{2}-\d{2})(?:$|[T ])/.exec(written ?? '')?.[1]
    const time = day ? Date.parse(day) : NaN
    if (!written || Number.isNaN(time) || time > now + 86_400_000) continue
    const exact = Date.parse(written)
    if (/(?:Z|[+-]00:?00)\s*$/.test(written) && /<html\b[^>]*\blang=["']id/i.test(html) && !Number.isNaN(exact)) {
      return new Date(exact + 7 * 3_600_000).toISOString().slice(0, 10)
    }
    return day ?? null
  }
  return null
}

export interface Article {
  /** The story's text over all its pages; '' when it could not be read (the RSS summary is used instead). */
  text: string
  /** The cover photo with its printed credit (null: none could be read), or null when the cover may use no photo. */
  photo: ArticlePhoto | null
  /** The other photos inside the story that have a caption, for a reel's scenes. */
  photos: ArticlePhoto[]
  /** YYYY-MM-DD, or null when the page doesn't say when the story came out. */
  published: string | null
}

/** The source as it is printed: the outlet and the story's day, or the outlet alone when the day isn't known. */
export const sourceAndDay = (story: { source: string; date: string }) => [story.source, story.date].filter(Boolean).join(' · ')

/**
 * Days said from today's side ("hari ini", "besok", "yesterday"): a post is read days after its story, and by then they
 * are wrong (QA, 28 Dec 2026). "Mulai besok" goes whole; a "today's" is left, since cutting it breaks the sentence.
 */
const RELATIVE_DAY = /(?:\b(?:(?:mulai|sejak|per|pada|untuk|starting|since|as of) )?(?:(?:hari ini|siang ini|sore ini|malam ini|pagi ini|besok lusa|besok|esok hari|lusa|kemarin lusa|kemarin|tadi (?:pagi|siang|sore|malam)|tadi|semalam)(?: (?:pagi|siang|sore|malam))?|today|tonight|tomorrow|yesterday|this (?:morning|afternoon|evening)|last night))(?![\w'’-])/gi

export const saysRelativeDay = (text: string) => text.search(RELATIVE_DAY) >= 0

/** The text without them, its spaces, commas and capital put right; a text that is nothing else stays as it was. */
export function withoutRelativeDay(text: string): string {
  if (!saysRelativeDay(text)) return text
  const cut = text.replace(RELATIVE_DAY, '').replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:!?])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1')
    .replace(/(^|[.!?]\s+|\n)[ ,;:]+/g, '$1').replace(/[,;:]+([.!?])/g, '$1').replace(/\( +/g, '(').replace(/\(\)\s*/g, '').trim()
  if (!/[\p{L}\d]/u.test(cut)) return text
  return cut.replace(/(^|[.!?]\s+)(\p{Ll})/gu, (whole, before: string, letter: string, at: number) =>
    at === 0 && !/^\P{L}*\p{Lu}/u.test(text) ? whole : before + letter.toUpperCase())
}

export const NO_ARTICLE: Article = { text: '', photo: null, photos: [], published: null }

const USER_AGENT = 'Mozilla/5.0 (compatible; CarouselyBot/1.0; +https://carousely.ai.id)'

async function fetchPage(url: string, signal: AbortSignal): Promise<string | null> {
  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'text/html' }, redirect: 'follow',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) }).catch(() => null)
  if (!response?.ok || !(response.headers.get('content-type') ?? '').includes('html')) return null
  const html = await response.text()
  return html.length > 3_000_000 ? html.slice(0, 3_000_000) : html
}

/** The story at `url` (with its later pages), its photos and its day, best effort: a failure gives an empty Article. */
export async function readArticle(url: string, rssImage: string | null, signal: AbortSignal): Promise<Article> {
  if (isExcludedHost(url)) return NO_ARTICLE
  const first = await fetchPage(firstPageUrl(url), signal)
  if (!first) return NO_ARTICLE
  const paragraphs = articleParagraphs(first)
  const photoUrl = newsPhotoUrl(rssImage, first, url)
  const photos = articlePhotos(first, url, photoUrl)
  for (const next of nextPageUrls(first, url)) {
    if (paragraphs.join('\n').length > MAX_TEXT) break
    const html = await fetchPage(next, signal)
    if (!html) continue
    paragraphs.push(...articleParagraphs(html).filter((text) => !paragraphs.includes(text)))
    photos.push(...articlePhotos(html, url, photoUrl).filter((photo) => !photos.some((known) => known.url === photo.url)))
  }
  const joined = paragraphs.join('\n\n').slice(0, MAX_TEXT)
  const caption = photoCaption(first)
  const credit = captionCredit(caption)
  return {
    text: joined.length >= MIN_TEXT ? joined : '',
    photo: photoUrl && creditAllowed(credit, caption) ? { url: photoUrl, caption, credit } : null,
    photos: photos.slice(0, MAX_PHOTOS),
    published: publishedDay(first),
  }
}
