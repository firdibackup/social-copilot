import type { Overlay, VideoDoc } from '../doc'
import { isCreditOf, newCredit, newOverlay, shortCredit } from '../defaults'
import { clipSpans } from '../timeline'
import { DOC_LIMITS } from '../validate'
import { removeMany } from './arrange'

type Cell = readonly [x: number, y: number, width: number, height: number]
const grid = (across: number, down: number): Cell[] =>
  Array.from({ length: across * down }, (_, i) => [(i % across) / across, Math.floor(i / across) / down, 1 / across, 1 / down])

/** Where each picture stands, shares of the frame. */
export const LAYOUTS = {
  twoV: grid(1, 2), twoH: grid(2, 1), threeV: grid(1, 3), threeH: grid(3, 1),
  oneTwo: [[0, 0, 0.62, 1], [0.62, 0, 0.38, 0.5], [0.62, 0.5, 0.38, 0.5]],
  twoOne: [[0.38, 0, 0.62, 1], [0, 0, 0.38, 0.5], [0, 0.5, 0.38, 0.5]],
  four: grid(2, 2), six: grid(2, 3), nine: grid(3, 3),
  corner: [[0, 0, 1, 1], [0.68, 0.66, 0.29, 0.29], [0.03, 0.66, 0.29, 0.29]],
} as const satisfies Record<string, readonly Cell[]>
export type LayoutName = keyof typeof LAYOUTS

const hasPicture = ({ media }: Pick<Overlay, 'media'>) => media.kind !== 'color' && media.kind !== 'adjust'
/** The photos, films and components among `ids`: the main track's first, in the order they play. */
function pictures(doc: VideoDoc, ids: readonly string[]) {
  const spans = clipSpans(doc)
  const clips = doc.clips.flatMap((item, i) => (hasPicture(item) && ids.includes(item.id) ? [{ item, startMs: spans[i].startMs }] : []))
  const overlays = doc.overlays.filter((item) => hasPicture(item) && ids.includes(item.id)).map((item) => ({ item, startMs: item.startMs }))
  return { clips, all: [...clips, ...overlays] }
}
export const splitCount = (doc: VideoDoc, ids: readonly string[]): number => pictures(doc, ids).all.length

/**
 * Plays the chosen photos and films side by side, for as long as the shortest lasts. They become layers; the first
 * one's place on the main track turns into a black ground, which keeps every credit. Null when they don't fit.
 */
export function splitScreen(doc: VideoDoc, ids: readonly string[], name: LayoutName, gap = 0.01): VideoDoc | null {
  const { clips, all } = pictures(doc, ids)
  const cells: readonly Cell[] = LAYOUTS[name]
  if (all.length < 2 || all.length > cells.length || doc.overlays.length + clips.length > DOC_LIMITS.overlays) return null
  const base = clips[0]
  const startMs = base?.startMs ?? Math.min(...all.map((one) => one.startMs))
  const durationMs = Math.min(...all.map((one) => one.item.durationMs))
  // Every maker stays named: on the picture in one line, and in the caption with the address of each.
  const [own, ...others] = clips.map(({ item }) => item).filter((clip) => clip.credit)
  const credit = [own?.credit, ...others.map((clip) => `${clip.credit.split('\n')[0]} ${clip.sourceUrl}`.trim())].filter(Boolean).join(' · ')
  if (credit.length > 600) return null
  const placed = all.map(({ item }, i) => {
    const [x, y, width, height] = cells[i]
    // The gap only stands between two pictures, never along the frame's edge.
    const left = x > 0 && name !== 'corner' ? gap / 2 : 0
    const right = x + width < 0.999 && name !== 'corner' ? gap / 2 : 0
    const top = y > 0 && name !== 'corner' ? gap / 4 : 0
    const bottom = y + height < 0.999 && name !== 'corner' ? gap / 4 : 0
    return newOverlay(item.media, startMs, durationMs, {
      ...(!('zoom' in item) && { id: item.id }), look: item.look, enter: 'none', exit: 'none', ...(item.effects && { effects: item.effects }), ...(item.crop && { crop: item.crop }),
      width: width - left - right, height: height - top - bottom, radius: name === 'corner' && i > 0 ? 0.02 : 0,
      transform: { x: x + (left + width - right) / 2, y: y + (top + height - bottom) / 2, scale: 1, rotation: 0, opacity: 1 },
    })
  })
  const rest = clips.length > 1 ? removeMany(doc, clips.slice(1).map(({ item }) => item.id)).doc : doc
  const line = [...new Set([own, ...others].filter(Boolean).map((clip) => shortCredit(clip.credit)))].join(' · ')
  const kept = new Set(all.map(({ item }) => item.id))
  return {
    ...rest,
    clips: rest.clips.map((clip) => (clip.id === base?.item.id
      ? { ...clip, media: { kind: 'color' as const, color: '#000000' }, durationMs, credit, sourceUrl: own?.sourceUrl ?? '', motion: 'none' as const, effects: undefined, crop: undefined, frame: undefined }
      : clip)),
    overlays: [...rest.overlays.filter((item) => !kept.has(item.id)), ...placed],
    ...(others.length > 0 && {
      texts: [...rest.texts.filter((text) => !(text.startMs === startMs && isCreditOf(text.text, own.credit))), { ...newCredit(own.credit, startMs, durationMs), text: line }],
    }),
  }
}
