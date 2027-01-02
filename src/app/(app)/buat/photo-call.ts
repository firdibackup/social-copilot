import type { Asset } from '@/lib/assets'
import { rankPhotos, type PhotoGroup } from '@/lib/slide-photos'
import type { ScriptSlide } from '@/lib/script-options'
import { findPhotos } from './slide-photo-options'

const MAX_QUERY = 40
/** What fits above a phone's keyboard without hiding what was typed. */
export const CALL_ROWS = 4

/** The "@…" the cursor stands in, only at the start of a line or after a space: an email address is not a call. */
export function photoCallAt(text: string, caret: number): { start: number; query: string } | null {
  const line = text.slice(text.lastIndexOf('\n', caret - 1) + 1, caret)
  const found = /(?:^|\s)@([^@]*)$/.exec(line)
  if (!found || found[1].length > MAX_QUERY || /^\s/.test(found[1])) return null
  return { start: caret - found[1].length - 1, query: found[1] }
}

/** The owner's photos a call can mean, the one that fits the slide best first; an empty slide keeps the newest first. */
export function calledPhotos(slide: ScriptSlide, library: readonly Asset[], groups: PhotoGroup[], query: string): { photos: Asset[]; best: string | null } {
  const fit = new Map(rankPhotos(slide, groups).map((photo) => [photo.id, photo.fit]))
  const photos = findPhotos(library, query, null).sort((one, other) => (fit.get(other.id) ?? 0) - (fit.get(one.id) ?? 0))
  return { photos, best: photos[0] && (fit.get(photos[0].id) ?? 0) > 0 ? photos[0].id : null }
}

/** Which slide a message is about: the one it names, else the one that was touched, else the first. */
export function slideCalled(message: string, touched: number | null, count: number): number {
  const named = [...message.matchAll(/\bslide\s*(\d{1,2})\b/gi)].map((match) => Number(match[1]) - 1).findLast((index) => index >= 0 && index < count)
  return named ?? touched ?? 0
}
