import 'server-only'
import { plain } from './boost-article'

/** A photo on Wikimedia Commons that a customer may change and post for business, with what its credit must say. */
export interface CommonsPhoto {
  title: string
  /** What its maker wrote under it, cut short; '' without one. */
  about: string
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
const ABOUT_MAX = 240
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
      title: (page.title ?? '').replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), about: field('ImageDescription').slice(0, ABOUT_MAX),
      author: field('Artist').slice(0, 80) || 'Wikimedia Commons', license, pageUrl: info.descriptionurl,
      thumbUrl: thumb, imageUrl: large ? thumb.replace(`/${THUMB}px-`, `/${large}px-`) : info.url, width, height,
    }]
  })
}

/** Commons said "too busy" every time, which is not the same as finding nothing. */
export class CommonsBusy extends Error {
  override name = 'CommonsBusy'
  /** How long it asked to be left alone; 0 when it did not say. */
  constructor(readonly waitMs = 0) { super(waitMs ? `Commons sibuk, minta jeda ${Math.round(waitMs / 1000)} detik` : 'Commons sibuk') }
}

/** The wait a `Retry-After` header asks for, given in seconds or as a date; 0 without one. */
export function retryAfterMs(header: string | null | undefined, now = Date.now()): number {
  const value = header?.trim() ?? ''
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now
  return Number.isFinite(ms) ? Math.max(0, ms) : 0
}

/** A longer wait than this is for the caller to plan: it may have something else to do meanwhile. */
const WAIT_HERE_MS = 10_000

/** One question to Commons, asked again when it is too busy, never sooner than it asked for. */
async function ask(params: Record<string, string>, signal: AbortSignal, attempts = 5): Promise<unknown> {
  const url = new URL(API)
  url.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params }).toString()
  // Commons answers "too busy" now and then, with status 200; a moment later it works.
  let asked = 0
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, Math.max(1500 * attempt, asked)))
    signal.throwIfAborted()
    const response = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) }).catch(() => null)
    const body: unknown = response?.ok ? await response.json().catch(() => null) : null
    if (body && !(body as { error?: unknown }).error) return body
    asked = retryAfterMs(response?.headers.get('retry-after'))
    if (!response?.ok) await response?.body?.cancel().catch(() => undefined)
    if (asked > WAIT_HERE_MS) break
  }
  signal.throwIfAborted()
  throw new CommonsBusy(asked)
}
const FILES = { generator: 'search', gsrnamespace: '6' }
const words = (query: string) => query.replace(/[^\p{L}\p{N} -]/gu, ' ')

export const searchCommonsPhotos = async (query: string, signal: AbortSignal, attempts?: number): Promise<CommonsPhoto[]> => readCommonsAnswer(await ask({
  ...FILES, gsrlimit: '20', gsrsearch: `${words(query)} filetype:bitmap haslicense:attribution|unrestricted`,
  prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(THUMB), iiextmetadatafilter: 'LicenseShortName|Artist|Restrictions|ImageDescription',
}, signal, attempts))

/** `imageUrl` is the copy to work from: 1080p at most. */
export interface CommonsVideo extends CommonsPhoto { durationMs: number }

const MIN_VIDEO_SIDE = 480
/** Longer recordings (lectures, whole films) are hundreds of megabytes for a few seconds of use. */
const MAX_VIDEO_SECONDS = 600

interface VideoPage {
  title?: string
  index?: number
  videoinfo?: {
    width?: number; height?: number; duration?: number; size?: number; mime?: string; url?: string; thumburl?: string; descriptionurl?: string
    derivatives?: { src?: string; type?: string; width?: number; height?: number; bandwidth?: number }[]
    extmetadata?: Record<string, { value?: unknown } | undefined>
  }[]
}

/** The usable videos of one search answer, best match first. */
export function readCommonsVideos(body: unknown): CommonsVideo[] {
  const pages = (body as { query?: { pages?: unknown } } | null)?.query?.pages
  if (!Array.isArray(pages)) return []
  return (pages as VideoPage[]).toSorted((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((page) => {
    const info = page.videoinfo?.[0]
    const field = (name: string) => {
      const value = info?.extmetadata?.[name]?.value
      return typeof value === 'string' ? plain(value) : ''
    }
    const license = field('LicenseShortName')
    if (!info?.url || !info.descriptionurl || !info.thumburl || !FREE.test(license) || RESTRICTED.test(field('Restrictions'))) return []
    if (!info.duration || info.duration < 2 || info.duration > MAX_VIDEO_SECONDS) return []
    const files = [
      ...(info.derivatives ?? []).filter((file) => file.src && /^video\/webm/.test(file.type ?? '')),
      { src: info.url, width: info.width, height: info.height },
    ].filter((file) => {
      const side = Math.min(file.width ?? 0, file.height ?? 0)
      return side >= MIN_VIDEO_SIDE && side <= 1080
    }).toSorted((a, b) => (b.height ?? 0) - (a.height ?? 0))
    if (!files[0]?.src) return []
    return [{
      title: (page.title ?? '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, ''), about: field('ImageDescription').slice(0, ABOUT_MAX),
      author: field('Artist').slice(0, 80) || 'Wikimedia Commons', license,
      pageUrl: info.descriptionurl, thumbUrl: info.thumburl, imageUrl: files[0].src, width: files[0].width ?? 0, height: files[0].height ?? 0,
      durationMs: Math.round(info.duration * 1000),
    }]
  })
}

/** Free videos for one query, best match first. `haslicense:` finds no videos, so their licence is read from the answer. */
export async function searchCommonsVideos(query: string, max: number, signal: AbortSignal, attempts?: number): Promise<CommonsVideo[]> {
  return readCommonsVideos(await ask({
    ...FILES, gsrlimit: '20', gsrsearch: `${words(query)} filetype:video`,
    prop: 'videoinfo', viprop: 'url|size|mime|extmetadata|derivatives', viurlwidth: String(THUMB), viextmetadatafilter: 'LicenseShortName|Artist|Restrictions|ImageDescription',
  }, signal, attempts)).slice(0, max)
}

const decoded = (value: string) => { try { return decodeURIComponent(value) } catch { return '' } }
const COMMONS_PAGES = /^commons\.(?:m\.)?wikimedia\.org$/i
const COMMONS_FILES = /^(?:upload|thumb)\.wikimedia\.org$/i
export const isCommonsHost = (hostname: string) => COMMONS_PAGES.test(hostname) || COMMONS_FILES.test(hostname)

/** The file (`File:…`) a Commons address is about: its page, or the file itself in any size. Null for any other address. */
export function commonsTitle(url: URL): string | null {
  const path = decoded(url.pathname)
  const name = COMMONS_FILES.test(url.hostname)
    ? /^\/wikipedia\/commons\/(?:(?:thumb|transcoded)\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(path)?.[1]
    : COMMONS_PAGES.test(url.hostname)
      // A gallery opens its files at `#/media/File:…`, over the page they are on.
      ? [/^#\/media\/File:(.+)$/i.exec(decoded(url.hash)), /^File:(.+)$/i.exec(url.searchParams.get('title') ?? ''),
          /^\/wiki\/(?:File:|Special:FilePath\/|Special:Redirect\/file\/)(.+)$/i.exec(path)].find(Boolean)?.[1]
      : undefined
  // `|` would ask for a second title, and none of these can be in one.
  return name && !/[|<>[\]{}#]/.test(name) ? `File:${name.replaceAll('_', ' ').trim()}` : null
}

/** One file of Commons, whatever its size or length: the owner chose it. */
export interface CommonsFile { kind: 'image' | 'video'; title: string; author: string; license: string; pageUrl: string; fileUrl: string }

/** The file in an answer about one title. `limited`: its licence asks for more than a credit, `sharealike`: that the result is shared the same way. Null: there is none, or it is neither a picture nor a video. */
export function readCommonsFile(body: unknown, maxBytes: number): CommonsFile | 'limited' | 'sharealike' | null {
  const pages = (body as { query?: { pages?: unknown } } | null)?.query?.pages
  const page = Array.isArray(pages) ? pages[0] as VideoPage | undefined : undefined
  const info = page?.videoinfo?.[0]
  const kind = /^(image|video)\//.exec(info?.mime ?? '')?.[1] as CommonsFile['kind'] | undefined ?? (info?.mime === 'application/ogg' && info.height ? 'video' : undefined)
  if (!info?.url || !info.descriptionurl || !info.thumburl || !kind) return null
  const field = (name: string) => {
    const value = info.extmetadata?.[name]?.value
    return typeof value === 'string' ? plain(value) : ''
  }
  const license = field('LicenseShortName')
  if (!FREE.test(license) || RESTRICTED.test(field('Restrictions'))) return /\bsa\b/i.test(license) ? 'sharealike' : 'limited'
  const side = (file: { width?: number; height?: number }) => Math.min(file.width ?? 0, file.height ?? 0)
  // The sharpest copy up to 1080p that isn't too big to take; Commons says how many bits a second each one has.
  const copies = (info.derivatives ?? []).filter((file) => file.src && /^video\/webm/.test(file.type ?? '') && side(file) <= 1080
    && ((file.bandwidth ?? 0) * (info.duration ?? 0)) / 8 <= maxBytes).toSorted((a, b) => side(b) - side(a))
  const whole = side(info) <= 1080 && (info.size ?? 0) <= maxBytes
  return {
    kind, title: (page?.title ?? '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, ''), author: field('Artist').slice(0, 80) || 'Wikimedia Commons', license,
    pageUrl: info.descriptionurl,
    // Whole originals are only handed out a few at a time; a resized picture always is.
    fileUrl: kind === 'image' ? info.thumburl : whole && side(info) >= side(copies[0] ?? {}) ? info.url : copies[0]?.src ?? info.url,
  }
}

export const findCommonsFile = async (title: string, maxBytes: number, signal: AbortSignal) => readCommonsFile(await ask({
  titles: title, redirects: '1', prop: 'videoinfo', viprop: 'url|size|mime|extmetadata|derivatives', viurlwidth: '1280', viextmetadatafilter: 'LicenseShortName|Artist|Restrictions',
}, signal), maxBytes)

/** Free photos for `queries`, a few of each in turn so one broad query can't crowd out the rest; at most `max`. */
export async function searchCommons(queries: readonly string[], max: number, signal: AbortSignal): Promise<CommonsPhoto[]> {
  const found: CommonsPhoto[][] = []
  // One after another: Commons throttles parallel searches.
  for (const query of queries) {
    found.push((await searchCommonsPhotos(query, signal, 3).catch((error: unknown) => { if (error instanceof CommonsBusy) return []; throw error })).slice(0, PER_QUERY))
  }
  const photos = new Map<string, CommonsPhoto>()
  for (let rank = 0; rank < PER_QUERY; rank++) {
    for (const list of found) if (list[rank]) photos.set(list[rank].pageUrl, list[rank])
  }
  return [...photos.values()].slice(0, max)
}
