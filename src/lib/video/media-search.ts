import 'server-only'
import { CommonsBusy, searchCommonsPhotos, searchCommonsVideos, USER_AGENT, type CommonsPhoto, type CommonsVideo } from '../commons'
import { describeError } from '../errors'
import { VideoError } from './error'
import type { MediaHit } from './options'

/**
 * Free photos and videos: Wikimedia Commons always, Pexels and Pixabay once PEXELS_API_KEY or PIXABAY_API_KEY is set.
 * Every result may be used and changed for business; what its credit must say comes with it.
 */
type Kind = MediaHit['kind']
type Provider = MediaHit['provider']

export const providerReady: Record<Provider, () => boolean> = {
  commons: () => true,
  pexels: () => Boolean(process.env.PEXELS_API_KEY?.trim()),
  pixabay: () => Boolean(process.env.PIXABAY_API_KEY?.trim()),
}

/** The only hosts a result's file is fetched from, whatever address the browser sends back. */
const FILE_HOSTS: Record<Provider, readonly string[]> = {
  commons: ['upload.wikimedia.org', 'thumb.wikimedia.org'],
  pexels: ['images.pexels.com', 'videos.pexels.com', 'player.vimeo.com'],
  pixabay: ['pixabay.com', 'cdn.pixabay.com'],
}
/** `url` parsed when the provider serves files from it, else null. */
export function providerFile(provider: Provider, url: string): URL | null {
  if (!URL.canParse(url)) return null
  const parsed = new URL(url)
  return parsed.protocol === 'https:' && !parsed.port && !parsed.username && FILE_HOSTS[provider].includes(parsed.hostname) ? parsed : null
}
export const fileUserAgent = (provider: Provider) => provider === 'commons' ? USER_AGENT : undefined

const fromCommons = (kind: Kind, found: CommonsPhoto & Partial<CommonsVideo>): MediaHit => ({
  key: found.pageUrl, provider: 'commons', kind, title: found.title, about: found.about, thumbUrl: found.thumbUrl, fileUrl: found.imageUrl, pageUrl: found.pageUrl,
  author: found.author, license: found.license, width: found.width, height: found.height, durationMs: found.durationMs ?? 0,
})

async function getJson(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<unknown> {
  // The address can hold the key: only the status is ever logged.
  const response = await fetch(url, { headers, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) })
  if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}`) }
  return response.json()
}

interface PexelsAnswer {
  photos?: { id: number; width: number; height: number; url: string; photographer: string; alt?: string; src: { medium: string; large2x: string } }[]
  videos?: { id: number; duration: number; url: string; image: string; user: { name: string }; video_files: { link: string; file_type: string; width: number | null; height: number | null }[] }[]
}

/** The sharpest file whose short side is 1080 at most. */
const bestFile = <File extends { width: number | null; height: number | null }>(files: readonly File[]): File | undefined => {
  const side = (file: File) => Math.min(file.width ?? 0, file.height ?? 0)
  return files.filter((file) => side(file) >= 480 && side(file) <= 1080).toSorted((a, b) => side(b) - side(a))[0]
}

async function searchPexels(query: string, kind: Kind, max: number, signal: AbortSignal): Promise<MediaHit[]> {
  const search = new URLSearchParams({ query, per_page: String(max), locale: 'id-ID' })
  const body = await getJson(`https://api.pexels.com/${kind === 'video' ? 'videos' : 'v1'}/search?${search}`,
    { authorization: process.env.PEXELS_API_KEY!.trim() }, signal) as PexelsAnswer
  const shared = { provider: 'pexels', license: 'Pexels License' } as const
  if (kind === 'image') {
    return (body.photos ?? []).map((photo) => ({
      ...shared, kind, key: `pexels-${photo.id}`, title: photo.alt ?? '', thumbUrl: photo.src.medium, fileUrl: photo.src.large2x, pageUrl: photo.url,
      author: photo.photographer, width: photo.width, height: photo.height, durationMs: 0,
    }))
  }
  return (body.videos ?? []).flatMap((video) => {
    const file = bestFile(video.video_files.filter((item) => item.file_type === 'video/mp4'))
    return file ? [{
      ...shared, kind, key: `pexels-${video.id}`, title: '', thumbUrl: video.image, fileUrl: file.link, pageUrl: video.url,
      author: video.user.name, width: file.width ?? 0, height: file.height ?? 0, durationMs: video.duration * 1000,
    }] : []
  })
}

interface PixabayAnswer {
  hits?: {
    id: number; pageURL: string; tags: string; user: string; duration?: number; webformatURL?: string; largeImageURL?: string; imageWidth?: number; imageHeight?: number
    videos?: Record<string, { url: string; width: number; height: number; thumbnail?: string }>
  }[]
}

async function searchPixabay(query: string, kind: Kind, max: number, signal: AbortSignal): Promise<MediaHit[]> {
  const search = new URLSearchParams({ key: process.env.PIXABAY_API_KEY!.trim(), q: query.slice(0, 100), per_page: String(Math.max(3, max)), lang: 'id', safesearch: 'true' })
  const body = await getJson(`https://pixabay.com/api/${kind === 'video' ? 'videos/' : ''}?${search}`, {}, signal) as PixabayAnswer
  return (body.hits ?? []).flatMap((hit): MediaHit[] => {
    const shared = { provider: 'pixabay', kind, key: `pixabay-${hit.id}`, title: hit.tags, pageUrl: hit.pageURL, author: hit.user, license: 'Pixabay Content License' } as const
    if (kind === 'image') {
      return hit.largeImageURL && hit.webformatURL
        ? [{ ...shared, thumbUrl: hit.webformatURL, fileUrl: hit.largeImageURL, width: hit.imageWidth ?? 0, height: hit.imageHeight ?? 0, durationMs: 0 }] : []
    }
    const file = bestFile(Object.values(hit.videos ?? {}).filter((item) => item.url))
    return file ? [{ ...shared, thumbUrl: file.thumbnail ?? '', fileUrl: file.url, width: file.width, height: file.height, durationMs: (hit.duration ?? 0) * 1000 }] : []
  }).slice(0, max)
}

const SEARCH: Record<Provider, (query: string, kind: Kind, max: number, signal: AbortSignal, attempts?: number) => Promise<MediaHit[]>> = {
  commons: async (query, kind, max, signal, attempts) => kind === 'video'
    ? (await searchCommonsVideos(query, max, signal, attempts)).map((video) => fromCommons(kind, video))
    : (await searchCommonsPhotos(query, signal, attempts)).slice(0, max).map((photo) => fromCommons(kind, photo)),
  pexels: searchPexels,
  pixabay: searchPixabay,
}

/** Every source was too busy or down: the question may be asked again after `waitMs` (0 when none said how long). */
export class SearchBusy extends VideoError {
  constructor(readonly waitMs: number) { super('source_failed') }
}

/** Free media for one query, the providers mixed so none crowds out the rest. A provider that fails is left out; `SearchBusy` when all did. `attempts`: how often a busy Commons is asked. */
export async function searchMedia(query: string, kind: Kind, max: number, signal: AbortSignal, attempts?: number): Promise<MediaHit[]> {
  const wanted = query.replace(/\s+/g, ' ').trim().slice(0, 100)
  if (!wanted) return []
  const ready = (Object.keys(SEARCH) as Provider[]).filter((provider) => providerReady[provider]())
  let waitMs = 0
  const lists = await Promise.all(ready.map((provider) => SEARCH[provider](wanted, kind, max, signal, attempts).catch((error: unknown) => {
    signal.throwIfAborted()
    if (error instanceof CommonsBusy) waitMs = Math.max(waitMs, error.waitMs)
    console.error(`[video] pencarian ${provider} gagal:`, describeError(error))
    return null
  })))
  const answers = lists.filter((list) => list !== null)
  if (!answers.length) throw new SearchBusy(waitMs)
  return Array.from({ length: max }, (_, rank) => answers.flatMap((list) => list[rank] ?? [])).flat().slice(0, max)
}
