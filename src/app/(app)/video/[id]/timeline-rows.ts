import type { Overlay, VideoDoc } from '@/lib/video/doc'
import { lanes, type Lane } from '@/lib/video/engine/layers'
import { pictureOf } from '@/lib/video/nested'

/** Room between two rows; the line where something will land is drawn in it. */
const GAP = 6
const HEIGHT = { overlay: 28, text: 26, credit: 26, captions: 26 } as const
/** Room for its name and the pictures of a film or a photo. */
const FILM_HEIGHT = 44

/** Whether its pictures show on the timeline, as those of a clip do. */
export const showsFilm = ({ media }: Pick<Overlay, 'media'>) => !!pictureOf(media)

/** A row over the main track. `at` counts the layers from the back; a row without one holds only a button or the credits. */
export interface Shelf extends Lane { at: number | null; top: number; height: number }

/** The rows over the main track as they are seen: what is in front is on top. */
export function shelves(doc: VideoDoc): { rows: Shelf[]; height: number } {
  const found: Omit<Shelf, 'top' | 'height'>[] = lanes(doc).map((lane, i) => ({ ...lane, at: lane.kind === 'credit' ? null : i })).toReversed()
  // Nothing there yet: the button that adds the first one.
  if (!doc.texts.length) found.unshift({ kind: 'text', ids: [], at: null })
  if (!doc.captions.words.length) found.unshift({ kind: 'captions', ids: [], at: null })
  const films = new Set(doc.overlays.filter(showsFilm).map((item) => item.id))
  let top = 0
  const rows = found.map((row) => {
    const placed = { ...row, top, height: row.ids.some((id) => films.has(id)) ? FILM_HEIGHT : HEIGHT[row.kind] }
    top += placed.height + GAP
    return placed
  })
  return { rows, height: Math.max(0, top - GAP) }
}

/** The layer at height `y`, and how far down its row that is. Above them all is one more than there are, below them -1. */
export function shelfAt(rows: readonly Shelf[], y: number): { at: number; share: number } {
  const layers = rows.filter((row) => row.at !== null)
  const row = layers.find(({ top, height }) => y < top + height + GAP / 2)
  if (!row) return { at: -1, share: 0 }
  if (row === layers[0] && y < row.top - GAP / 2) return { at: layers.length, share: 0 }
  return { at: row.at!, share: Math.max(0, Math.min(1, (y - row.top) / row.height)) }
}
