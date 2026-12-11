import type { Locale } from '@/i18n/locale-config'
import imageSizes from '@/content/panduan/images.json'

const SIZES: Record<string, { width: number; height: number }> = imageSizes

/**
 * A synced guide or tour screenshot (gambar/<path> in the shared folder): the English one (`1-en.png`) when there is
 * one for English, else the shared one; null until it is synced (images.json). Apart from guide.ts so the tours
 * don't carry every article's text.
 */
export function guideImage(path: string | undefined, locale: Locale): { src: string; width: number; height: number } | null {
  if (!path) return null
  const english = path.replace(/\.png$/, '-en.png')
  const key = locale === 'en' && SIZES[english] ? english : path
  const size = SIZES[key]
  return size ? { src: `/panduan/${key.replace(/\.png$/, '.webp')}`, ...size } : null
}

/** The tours' looping animations (public/panduan-anim, from Video Studio): 768×480, an English cut of each. */
const TOUR_VIDEOS = new Set(['brand-label', 'brand-isi-otomatis', 'aset-unggah', 'aset-produk', 'kalender-slot'])

/** A tour step's animation and its still poster (shown instead when the reader prefers reduced motion). */
export function tourVideo(name: string | undefined, locale: Locale): { webm: string; mp4: string; poster: string; width: number; height: number } | null {
  if (!name || !TOUR_VIDEOS.has(name)) return null
  const base = `/panduan-anim/${name}${locale === 'en' ? '-en' : ''}`
  return { webm: `${base}.webm`, mp4: `${base}.mp4`, poster: `${base}-poster.webp`, width: 768, height: 480 }
}
