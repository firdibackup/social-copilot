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
