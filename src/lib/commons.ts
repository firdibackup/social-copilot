import 'server-only'
import { plain } from './boost-article'

/** A photo on Wikimedia Commons that a customer may change and post for business, with what its credit must say. */
export interface CommonsPhoto {
  title: string
  author: string
  license: string
  /** The file's page: where its author and licence are stated. */
  pageUrl: string
  /** 500 px wide for a contact sheet, and as large as it needs to be to work from. */
  thumbUrl: string
  imageUrl: string
  width: number
  height: number
}

const API = 'https://commons.wikimedia.org/w/api.php'
/** Wikimedia refuses servers that don't say who they are and where to reach them, so its photos are fetched with this too. */
export const USER_AGENT = 'CarouselyBot/1.0 (+https://carousely.ai.id)'
const MIN_SIDE = 700
/**
 * CC0, public domain and CC BY only. CC BY-SA is left out: a cover made from such a photo would have to carry the same
 * licence, which a customer's own post can't promise.
 */
const FREE = /^(cc0\b|public domain$|pd\b|cc[ -]by[ -]\d)/i
/** Files whose use is limited by something other than copyright: a living person's likeness, insignia, Nazi symbols. */
const RESTRICTED = /personality|insignia|communist|nazi/i
const PER_QUERY = 5
const THUMB = 500

interface ApiPage {
  title?: string
  index?: number
  imageinfo?: {
    width?: number; height?: number; mime?: string; url?: string; thumburl?: string; descriptionurl?: string
    extmetadata?: Record<string, { value?: unknown } | undefined>
  }[]
}

/** The usable photos of one search answer, best match first. */
export function readCommonsAnswer(body: unknown): CommonsPhoto[] {
  const pages = (body as { query?: { pages?: unknown } } | null)?.query?.pages
  if (!Array.isArray(pages)) return []
  return (pages as ApiPage[]).toSorted((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((page) => {
    const info = page.imageinfo?.[0]
    const field = (name: string) => {
      const value = info?.extmetadata?.[name]?.value
      return typeof value === 'string' ? plain(value) : ''
    }
    if (!info?.url || !info.descriptionurl || !/^image\/(jpeg|png)$/.test(info.mime ?? '')) return []
    const { width = 0, height = 0 } = info
    const license = field('LicenseShortName')
    if (!FREE.test(license) || RESTRICTED.test(field('Restrictions')) || Math.min(width, height) < MIN_SIDE) return []
    // Maps, scans of whole pages and panoramas make no cover.
    if (width / height > 2.6 || height / width > 2.2) return []
    const thumb = info.thumburl ?? info.url
    // Wikimedia serves a resized copy freely, but stops answering (429) after a few whole originals.
    const large = width > 1280 ? 1280 : width > 960 ? 960 : 0
    return [{
      title: (page.title ?? '').replace(/^File:/, '').replace(/\.[a-z]+$/i, ''),
      author: field('Artist').slice(0, 80) || 'Wikimedia Commons', license, pageUrl: info.descriptionurl,
      thumbUrl: thumb, imageUrl: large ? thumb.replace(`/${THUMB}px-`, `/${large}px-`) : info.url, width, height,
    }]
  })
}

async function search(query: string, signal: AbortSignal): Promise<CommonsPhoto[]> {
  const url = new URL(API)
  url.search = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrnamespace: '6', gsrlimit: '20',
    gsrsearch: `${query.replace(/[^\p{L}\p{N} -]/gu, ' ')} filetype:bitmap haslicense:attribution|unrestricted`,
    prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(THUMB),
    iiextmetadatafilter: 'LicenseShortName|Artist|Restrictions',
  }).toString()
  // Commons answers "too busy" now and then, with status 200; a moment later it works.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1200 * attempt))
    signal.throwIfAborted()
    const response = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) }).catch(() => null)
    const body: unknown = response?.ok ? await response.json().catch(() => null) : null
    if (body && !(body as { error?: unknown }).error) return readCommonsAnswer(body)
  }
  signal.throwIfAborted()
  return []
}

/** Free photos for `queries`, a few of each in turn so one broad query can't crowd out the rest; at most `max`. */
export async function searchCommons(queries: readonly string[], max: number, signal: AbortSignal): Promise<CommonsPhoto[]> {
  const found: CommonsPhoto[][] = []
  // One after another: Commons throttles parallel searches.
  for (const query of queries) found.push((await search(query, signal)).slice(0, PER_QUERY))
  const photos = new Map<string, CommonsPhoto>()
  for (let rank = 0; rank < PER_QUERY; rank++) {
    for (const list of found) if (list[rank]) photos.set(list[rank].pageUrl, list[rank])
  }
  return [...photos.values()].slice(0, max)
}
