/**
 * What lies over what. Pure. Items carry an optional `layer`, a higher one in front. Those without lie over the ones
 * with, in the order a project has always been drawn: pictures and shapes, texts, subtitles. Credits are always last.
 */
import type { Overlay, TextItem, VideoDoc } from '../doc'
import { isCredit } from './layout'

export const CAPTIONS_ID = 'captions'

export type Layer = { kind: 'overlay'; id: string; item: Overlay } | { kind: 'text' | 'credit'; id: string; item: TextItem } | { kind: 'captions'; id: string; item: null }

/** Everything over the main track, back to front. */
export function drawOrder(doc: VideoDoc): Layer[] {
  const layers: { at: number; layer: Layer }[] = []
  const add = (layer: Layer, at: number | undefined) => layers.push({ at: at ?? Infinity, layer })
  for (const item of doc.overlays) add({ kind: 'overlay', id: item.id, item }, item.layer)
  const texts = doc.texts.map((item) => ({ item, credit: isCredit(doc, item) }))
  for (const { item, credit } of texts) if (!credit) add({ kind: 'text', id: item.id, item }, item.layer)
  add({ kind: 'captions', id: CAPTIONS_ID, item: null }, doc.captions.layer)
  const sorted = layers.toSorted((a, b) => (a.at === b.at ? 0 : a.at - b.at)).map(({ layer }) => layer)
  for (const { item, credit } of texts) if (credit) sorted.push({ kind: 'credit', id: item.id, item })
  return sorted
}

/** Whether the owner ever changed what lies over what. */
export const isLayered = (doc: VideoDoc): boolean =>
  doc.captions.layer !== undefined || doc.overlays.some((item) => item.layer !== undefined) || doc.texts.some((item) => item.layer !== undefined)

/** One row of the timeline: items of one kind that never show at the same time. */
export interface Lane { kind: Layer['kind']; ids: string[] }

type Span = readonly [startMs: number, endMs: number]
const meets = (a: Span, b: Span) => a[0] < b[1] && b[0] < a[1]

function spansOf(doc: VideoDoc): Map<string, Span> {
  const spans = new Map<string, Span>([...doc.overlays, ...doc.texts].map((item) => [item.id, [item.startMs, item.startMs + item.durationMs]]))
  const { words } = doc.captions
  if (words.length) spans.set(CAPTIONS_ID, [words[0].startMs, words.at(-1)!.endMs])
  return spans
}

/** The rows, back to front. Two items that show at the same time and share a layer get a row each, the later drawn one in front. */
export function lanes(doc: VideoDoc): Lane[] {
  const spans = spansOf(doc)
  const found: Lane[] = []
  let group = ''
  let from = 0
  for (const { kind, id, item } of drawOrder(doc)) {
    if (kind === 'captions' && !doc.captions.words.length) continue
    const key = `${kind} ${item?.layer ?? ''}`
    if (key !== group) [group, from] = [key, found.length]
    const span = spans.get(id)
    let at = from
    for (let i = from; i < found.length; i++) if (span && found[i].ids.some((other) => meets(spans.get(other)!, span))) at = i + 1
    if (at === found.length) found.push({ kind, ids: [] })
    found[at].ids.push(id)
  }
  return found
}

/** `doc` with its rows in this order. Subtitles in front of the rest stay without a number, so new items go under them. */
function stamp(doc: VideoDoc, rows: readonly (readonly string[])[]): VideoDoc {
  const at = new Map(rows.filter((ids) => ids.length).flatMap((ids, i) => ids.map((id) => [id, i + 1] as const)))
  const set = <T extends Overlay | TextItem>(item: T): T => ({ ...item, layer: at.get(item.id) })
  const words = at.get(CAPTIONS_ID)
  const front = Math.max(0, ...[...at.values()])
  return {
    ...doc, overlays: doc.overlays.map(set), texts: doc.texts.map((item) => (isCredit(doc, item) ? item : set(item))),
    captions: { ...doc.captions, layer: words === front ? undefined : words },
  }
}

const movable = (rows: readonly Lane[]) => rows.filter(({ kind }) => kind !== 'credit')

/** What shows while `id` does, itself included, front to back. */
export function around(doc: VideoDoc, id: string): Layer[] {
  const spans = spansOf(doc)
  const own = spans.get(id)
  return own ? drawOrder(doc).filter((layer) => spans.has(layer.id) && meets(spans.get(layer.id)!, own)).toReversed() : []
}

/** Whether any of these can change layer: not clips, sound or credits. */
export const hasLayer = (doc: VideoDoc, ids: readonly string[]): boolean => movable(lanes(doc)).some((row) => row.ids.some((id) => ids.includes(id)))

/** `onto` a row, or into the `gap` before the row of that number: 0 is behind every row. */
export type Spot = { onto: number } | { gap: number }

/** Where an item dropped at `share` of the height of a row goes, 0 its front edge. A row that is taken makes room for a new one. */
export function spotFor(doc: VideoDoc, id: string, row: number, share: number): Spot | null {
  const rows = movable(lanes(doc))
  const own = rows.findIndex(({ ids }) => ids.includes(id))
  if (own < 0) return null
  // Over the credits is in front of all the rest.
  const target = rows[row]
  if (!target) return shaped(rows, own, { gap: row < 0 ? 0 : rows.length })
  if (row === own) return null
  const spans = spansOf(doc)
  const span = spans.get(id)
  const free = target.kind === rows[own].kind && id !== CAPTIONS_ID && !!span && target.ids.every((other) => !meets(spans.get(other)!, span))
  if (free && share > 0.2 && share < 0.8) return { onto: row }
  return shaped(rows, own, { gap: share < 0.5 ? row + 1 : row })
}

/** Null for a gap beside a row that holds nothing else: the item would stay where it is. */
const shaped = (rows: readonly Lane[], own: number, spot: { gap: number }): Spot | null =>
  rows[own].ids.length === 1 && (spot.gap === own || spot.gap === own + 1) ? null : spot

/** As `spotFor`, for a clip that comes from the main track and has no row yet. */
export function landing(doc: VideoDoc, span: Span, row: number, share: number): Spot {
  const rows = movable(lanes(doc))
  const target = rows[row]
  if (!target) return { gap: row < 0 ? 0 : rows.length }
  const spans = spansOf(doc)
  const free = target.kind === 'overlay' && target.ids.every((other) => !meets(spans.get(other)!, span))
  return free && share > 0.2 && share < 0.8 ? { onto: row } : { gap: share < 0.5 ? row + 1 : row }
}

/** One item to another row, or to a row of its own; `next` when the project around those rows has changed with it. */
export function moveToSpot(doc: VideoDoc, id: string, spot: Spot, next: VideoDoc = doc): VideoDoc {
  const rows = movable(lanes(doc)).map(({ ids }) => ids.filter((one) => one !== id))
  return stamp(next, 'onto' in spot ? rows.map((ids, i) => (i === spot.onto ? [...ids, id] : ids)) : rows.toSpliced(spot.gap, 0, [id]))
}

/** A whole row to the gap before the row of that number. */
export function moveLane(doc: VideoDoc, row: number, gap: number): VideoDoc {
  const rows: (readonly string[])[] = movable(lanes(doc)).map(({ ids }) => ids)
  const to = Math.max(0, Math.min(rows.length, gap))
  if (!rows[row] || to === row || to === row + 1) return doc
  const [moved] = rows.splice(row, 1)
  return stamp(doc, rows.toSpliced(to > row ? to - 1 : to, 0, moved))
}

export type Shift = 'front' | 'forward' | 'backward' | 'back'

/**
 * The chosen items to the front or the back, or past the next thing that shows while they do: a step that changes
 * nothing on the picture is only taken when there is no other. The same `doc` when they are there already.
 */
export function shift(doc: VideoDoc, chosen: readonly string[], where: Shift): VideoDoc {
  const rows: (readonly string[])[] = movable(lanes(doc)).map(({ ids }) => ids)
  const has = (id: string) => chosen.includes(id)
  const mine = rows.flatMap((ids, i) => (ids.some(has) ? [i] : []))
  if (!mine.length) return doc
  const spans = spansOf(doc)
  const rest = rows.map((ids) => ids.filter((id) => !has(id)))
  const others = rest.flatMap((ids, i) => (ids.length ? [i] : []))
  const crossed = (row: number) => rest[row].some((id) => mine.some((i) => rows[i].some((one) => has(one) && spans.has(one) && spans.has(id) && meets(spans.get(one)!, spans.get(id)!))))
  const forward = where === 'front' || where === 'forward'
  // Rows still to pass, the nearest first.
  const ahead = forward ? others.filter((row) => row > mine[0]) : others.filter((row) => row < mine.at(-1)!).toReversed()
  if (!ahead.length) return doc
  const beyond = ahead.filter((row) => (forward ? row > mine.at(-1)! : row < mine[0]))
  const last = where === 'front' || where === 'back' ? ahead.at(-1)! : beyond.find(crossed) ?? beyond[0] ?? ahead.at(-1)!
  return stamp(doc, rest.toSpliced(forward ? last + 1 : last, 0, ...mine.map((i) => rows[i].filter(has))))
}

/** `next` with the rows of `doc`, those of `inside` in the place of `holder`: right over its row, or behind all without one. */
export function unfold(doc: VideoDoc, holder: string, inside: readonly (readonly string[])[], next: VideoDoc): VideoDoc {
  const rows: (readonly string[])[] = movable(lanes(doc)).map(({ ids }) => ids)
  const at = rows.findIndex((ids) => ids.includes(holder))
  return stamp(next, rows.map<readonly string[]>((ids) => ids.filter((id) => id !== holder)).toSpliced(at + 1, 0, ...inside))
}
