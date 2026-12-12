import 'server-only'
import { BlogError } from './blog'
import { storeCover, storeImage, MAX_UPLOAD_BYTES } from './blog-images'
import type { BlogCover, BlogImageData } from './blog-options'
import type { ImageCredit } from './blog-render'

/**
 * Stock photos for the image dialog, from Pexels: its license allows commercial use and downloading, so a chosen
 * photo is stored like an upload (WebP, every width) with the photographer credited in the caption and the page's
 * ImageObject. Without PEXELS_API_KEY the tab says so instead of failing.
 */
const API = 'https://api.pexels.com/v1'
const LICENSE = 'https://www.pexels.com/license/'

export interface StockPhoto {
  id: string
  /** For the dialog's grid. */
  thumb: string
  width: number
  height: number
  alt: string
  credit: ImageCredit
}

export const stockConfigured = () => Boolean(process.env.PEXELS_API_KEY)

export class StockNotConfiguredError extends BlogError {
  constructor() {
    super('Stok foto belum dikonfigurasi: PEXELS_API_KEY belum diisi di server. Pakai Unggah atau Generate AI dulu.')
  }
}

interface PexelsPhoto {
  id: number
  width: number
  height: number
  url: string
  alt: string | null
  photographer: string
  photographer_url: string
  src: { large2x: string; large: string; medium: string; original: string }
}

async function pexels<T>(path: string): Promise<T> {
  const key = process.env.PEXELS_API_KEY
  if (!key) throw new StockNotConfiguredError()
  const response = await fetch(`${API}${path}`, { headers: { Authorization: key }, signal: AbortSignal.timeout(15_000), cache: 'no-store' })
  if (response.status === 401 || response.status === 403) throw new BlogError('Kunci API Pexels ditolak. Periksa PEXELS_API_KEY.')
  if (response.status === 429) throw new BlogError('Batas pencarian Pexels tercapai. Coba lagi beberapa saat lagi.')
  if (!response.ok) throw new BlogError(`Pexels tidak menjawab (${response.status}). Coba lagi.`)
  return (await response.json()) as T
}

const toPhoto = (photo: PexelsPhoto): StockPhoto => ({
  id: String(photo.id),
  thumb: photo.src.medium,
  width: photo.width,
  height: photo.height,
  alt: photo.alt?.trim() ?? '',
  credit: { name: photo.photographer, url: photo.photographer_url, source: 'Pexels', sourceUrl: photo.url, license: LICENSE },
})

export async function searchStock(query: string, page = 1): Promise<StockPhoto[]> {
  const words = query.trim().slice(0, 100)
  if (words.length < 2) return []
  const result = await pexels<{ photos: PexelsPhoto[] }>(`/search?query=${encodeURIComponent(words)}&per_page=24&page=${Math.max(1, Math.min(page, 20))}&orientation=landscape`)
  return result.photos.map(toPhoto)
}

/** Downloads the chosen photo (looked up again by id, never a URL from the browser) and stores it with its credit. */
export async function pickStock(id: string, input: { alt: string; caption: string; cover: boolean }): Promise<BlogImageData | BlogCover> {
  if (!/^\d{1,15}$/.test(id)) throw new BlogError('Foto tidak dikenal.')
  const photo = await pexels<PexelsPhoto>(`/photos/${id}`)
  const response = await fetch(photo.src.large2x || photo.src.original, { signal: AbortSignal.timeout(30_000), cache: 'no-store' })
  if (!response.ok) throw new BlogError('Foto gagal diunduh dari Pexels. Coba lagi.')
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length > MAX_UPLOAD_BYTES) throw new BlogError('Foto terlalu besar.')
  const source = { kind: 'stock' as const, alt: input.alt, nameHint: photo.alt ?? 'foto', caption: input.caption, credit: toPhoto(photo).credit }
  return input.cover ? storeCover(bytes, source) : storeImage(bytes, source)
}
