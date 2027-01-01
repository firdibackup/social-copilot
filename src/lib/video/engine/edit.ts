/**
 * Timeline edits. Every function returns a new doc (or the same one when nothing changes), never mutates, and keeps
 * ids stable; new ids come from the caller (`more` makes the ids of what is split or copied along with a clip).
 * What goes with a clip when the main track changes is decided in `attach.ts`.
 */
import { isPlayed, VIDEO_MAX_MS, type AudioItem, type CaptionWord, type Clip, type Keyframe, type Media, type Overlay, type TextItem, type VideoDoc } from '../doc'
import { speaks } from '../nested'
import { clamp, keyframed } from './anim'
import { follow, talkingOver, type ClipChange } from './attach'
import { clipSpans, projectDurationMs, type ClipSpan } from './time'

export const MIN_ITEM_MS = 200
export const MIN_SPEED = 0.25
export const MAX_SPEED = 4

type TimedItem = Overlay | TextItem | AudioItem
type Track = 'overlays' | 'texts' | 'audio'
const TRACKS: readonly Track[] = ['overlays', 'texts', 'audio']

/** The part of the camera motion a clip shows: a split clip carries on where the first half stopped. */
export interface MotionSpan { from: number; to: number }
export const motionSpanOf = (clip: Clip): MotionSpan => clip.motionSpan ?? { from: 0, to: 1 }

function trackOf(doc: VideoDoc, id: string): { track: Track; item: TimedItem } | null {
  for (const track of TRACKS) {
    const item = (doc[track] as TimedItem[]).find((entry) => entry.id === id)
    if (item) return { track, item }
  }
  return null
}

const replaceItem = (doc: VideoDoc, track: Track, id: string, next: TimedItem[]): VideoDoc => ({
  ...doc,
  [track]: (doc[track] as TimedItem[]).flatMap((entry) => (entry.id === id ? next : [entry])),
})

/** Its words in the subtitles go where it goes. */
export const isSpoken = (item: TimedItem) => ('role' in item ? item.role === 'voice' : 'media' in item && item.media.kind === 'group' && speaks(item.media))

const middle = (word: CaptionWord) => (word.startMs + word.endMs) / 2
const withClips = (doc: VideoDoc, clips: Clip[], change?: ClipChange) => follow(doc, { ...doc, clips }, change)

/** Both halves of the keyframes at `atMs`, with the value at the cut written into each so nothing jumps. */
function splitKeyframes(item: Overlay | TextItem, atMs: number): [Keyframe[], Keyframe[]] {
  if (item.keyframes.length === 0) return [[], []]
  const value = keyframed(item.transform, item.keyframes, atMs)
  const ease = [...item.keyframes].sort((a, b) => a.atMs - b.atMs).filter((frame) => frame.atMs <= atMs).at(-1)?.ease ?? 'linear'
  const first = item.keyframes.filter((frame) => frame.atMs < atMs)
  const second = item.keyframes.filter((frame) => frame.atMs > atMs).map((frame) => ({ ...frame, atMs: frame.atMs - atMs }))
  return [[...first, { ...value, atMs, ease }], [{ ...value, atMs: 0, ease }, ...second]]
}

const shiftSource = (media: Media, byMs: number): Media =>
  isPlayed(media) ? { ...media, trimStartMs: Math.max(0, Math.round(media.trimStartMs + byMs * media.speed)) } : media

/** A clip that starts `byMs` later: its own film goes on from there, and so does the one behind its frame. */
function laterSource({ media, frame }: Clip, byMs: number): Pick<Clip, 'media' | 'frame'> {
  const film = frame?.film && { ...frame.film, trimStartMs: Math.max(0, Math.round(frame.film.trimStartMs + byMs * frame.film.speed)) }
  return { media: shiftSource(media, byMs), ...(film && { frame: { ...frame, film } }) }
}

/** Cuts the clip, overlay, text or audio item `id` at `atMs` on the timeline; the second half gets `newId`. */
export function split(doc: VideoDoc, id: string, atMs: number, newId: string, more?: () => string): VideoDoc {
  const span = clipSpans(doc).find((entry) => entry.clip.id === id)
  if (span) return splitClip(doc, span, atMs, newId, more)
  const found = trackOf(doc, id)
  if (!found) return doc
  const { track, item } = found
  const local = Math.round(atMs - item.startMs)
  if (local < MIN_ITEM_MS || item.durationMs - local < MIN_ITEM_MS) return doc
  const rest = item.durationMs - local
  if (track === 'audio') {
    const audio = item as AudioItem
    const first: AudioItem = { ...audio, durationMs: local, fadeOutMs: 0 }
    const second: AudioItem = { ...audio, id: newId, startMs: audio.startMs + local, durationMs: rest, trimStartMs: audio.trimStartMs + local, fadeInMs: 0 }
    return replaceItem(doc, track, id, [first, second])
  }
  const visual = item as Overlay | TextItem
  const [before, after] = splitKeyframes(visual, local)
  const first = { ...visual, durationMs: local, keyframes: before, exit: 'none' as const }
  const second = {
    ...visual, id: newId, startMs: visual.startMs + local, durationMs: rest, keyframes: after, enter: 'none' as const,
    ...('media' in visual ? { media: shiftSource(visual.media, local) } : {}),
  }
  return replaceItem(doc, track, id, [first, second])
}

function splitClip(doc: VideoDoc, span: ClipSpan, atMs: number, newId: string, more?: () => string): VideoDoc {
  const { clip, index, startMs } = span
  const local = Math.round(atMs - startMs)
  if (local < MIN_ITEM_MS || clip.durationMs - local < MIN_ITEM_MS) return doc
  const { from, to } = motionSpanOf(clip)
  const cut = from + ((to - from) * local) / clip.durationMs
  const first = { ...clip, durationMs: local, motionSpan: { from, to: cut } }
  const second = {
    ...clip, id: newId, durationMs: clip.durationMs - local, ...laterSource(clip, local),
    transition: { kind: 'none' as const, durationMs: clip.transition.durationMs }, motionSpan: { from: cut, to },
  }
  const clips = [...doc.clips.slice(0, index), first, second, ...doc.clips.slice(index + 1)]
  return withClips(doc, clips, { split: { of: clip.id, id: newId, atMs: local }, newId: more })
}

/** The longest the main clip may get: its source file and the project limit. */
function maxClipMs(doc: VideoDoc, clip: Clip, sourceMs?: number): number {
  const room = clip.durationMs + Math.max(0, VIDEO_MAX_MS - projectDurationMs(doc))
  if (!isPlayed(clip.media) || sourceMs === undefined) return room
  return Math.min(room, Math.floor((sourceMs - clip.media.trimStartMs) / clip.media.speed))
}

/**
 * Drags one edge by `deltaMs` on the timeline (positive = to the right). `sourceMs` is the length of the item's
 * video or audio file, when it has one.
 */
export function trim(doc: VideoDoc, id: string, edge: 'start' | 'end', deltaMs: number, sourceMs?: number): VideoDoc {
  const index = doc.clips.findIndex((clip) => clip.id === id)
  if (index >= 0) {
    const clip = doc.clips[index]
    const cut = (dragged: number): VideoDoc => {
      let next: Clip
      let headCut = 0
      if (edge === 'start') {
        const room = Math.max(0, VIDEO_MAX_MS - projectDurationMs(doc))
        const earliest = -Math.min(room, isPlayed(clip.media) ? Math.floor(clip.media.trimStartMs / clip.media.speed) : room) + 0
        const by = Math.round(clamp(dragged, earliest, clip.durationMs - MIN_ITEM_MS))
        next = { ...clip, durationMs: clip.durationMs - by, ...laterSource(clip, by) }
        if (isPlayed(clip.media)) headCut = by
      } else {
        next = { ...clip, durationMs: Math.round(clamp(clip.durationMs + dragged, MIN_ITEM_MS, Math.max(MIN_ITEM_MS, maxClipMs(doc, clip, sourceMs)))) }
      }
      return next.durationMs === clip.durationMs ? doc : withClips(doc, doc.clips.map((entry) => (entry === clip ? next : entry)), { headCut: { [id]: headCut } })
    }
    let dragged = deltaMs
    let result = cut(dragged)
    // Shorter than what is said over it, two lines would talk at once: the cut stops where the line ends.
    for (let turn = 0; turn < 3 && result !== doc; turn++) {
      const over = talkingOver(doc, result)
      if (!over || (edge === 'start' ? dragged <= 0 : dragged >= 0)) break
      dragged = edge === 'start' ? Math.max(0, dragged - over.byMs) : Math.min(0, dragged + over.byMs)
      result = cut(dragged)
    }
    return result
  }
  const found = trackOf(doc, id)
  if (!found) return doc
  const { track, item } = found
  const media = 'media' in item ? item.media : null
  const speed = media && isPlayed(media) ? media.speed : 1
  const trimStart = 'trimStartMs' in item ? item.trimStartMs : media && isPlayed(media) ? media.trimStartMs : null
  let next: TimedItem
  if (edge === 'start') {
    const earliest = Math.max(-item.startMs, trimStart === null ? -item.startMs : -Math.floor(trimStart / speed))
    const by = Math.round(clamp(deltaMs, earliest, item.durationMs - MIN_ITEM_MS))
    next = { ...item, startMs: item.startMs + by, durationMs: item.durationMs - by } as TimedItem
    if ('trimStartMs' in item) next = { ...(next as AudioItem), trimStartMs: Math.max(0, item.trimStartMs + by) }
    else if (media) next = { ...(next as Overlay), media: shiftSource(media, by) }
    if ('keyframes' in item && item.keyframes.length) {
      next = { ...(next as Overlay | TextItem), keyframes: item.keyframes.map((frame) => ({ ...frame, atMs: frame.atMs - by })) }
    }
  } else {
    const fromSource = sourceMs !== undefined && trimStart !== null ? Math.floor((sourceMs - trimStart) / speed) : VIDEO_MAX_MS
    const longest = Math.max(MIN_ITEM_MS, Math.min(fromSource, VIDEO_MAX_MS - item.startMs))
    next = { ...item, durationMs: Math.round(clamp(item.durationMs + deltaMs, MIN_ITEM_MS, longest)) } as TimedItem
  }
  return replaceItem(doc, track, id, [next])
}

/**
 * Speed of a video or a component, on the main track or a layer: the same piece of the source, played faster or slower. A clip under narration only
 * goes as fast as leaves every line room to finish before the next one starts, as with a trimmed edge.
 */
export function setSpeed(doc: VideoDoc, id: string, speed: number): VideoDoc {
  const value = clamp(speed, MIN_SPEED, MAX_SPEED)
  const retime = <T extends { durationMs: number; media: Media }>(item: T, rate = value): T => {
    if (!isPlayed(item.media)) return item
    const durationMs = Math.max(MIN_ITEM_MS, Math.round((item.durationMs * item.media.speed) / rate))
    return { ...item, durationMs, media: { ...item.media, speed: rate } }
  }
  const clip = doc.clips.find((entry) => entry.id === id)
  if (!clip) return { ...doc, overlays: doc.overlays.map((item) => (item.id === id ? retime(item) : item)) }
  if (!isPlayed(clip.media)) return doc
  const was = clip.media.speed
  const at = (rate: number) => {
    const next = retime(clip, rate)
    return { next, doc: withClips(doc, doc.clips.map((entry) => (entry === clip ? next : entry)), { stretch: { [id]: next.durationMs / clip.durationMs } }) }
  }
  let rate = value
  let result = at(rate)
  for (let turn = 0; turn < 3 && rate > was; turn++) {
    // No overlap at all: a speed is free to stop a hundredth earlier, unlike an edge the owner is dragging.
    const over = talkingOver(doc, result.doc, 0)
    if (!over) break
    // Down to a whole hundredth, so the line keeps all the room it needs.
    rate = Math.max(was, Math.floor((clip.durationMs * was * 100) / (result.next.durationMs + over.byMs)) / 100)
    if (rate === was) return doc
    result = at(rate)
  }
  return result.doc
}

/** Moves a clip to place `toIndex` on the main track. */
export function reorderClip(doc: VideoDoc, id: string, toIndex: number): VideoDoc {
  const from = doc.clips.findIndex((clip) => clip.id === id)
  const to = clamp(Math.round(toIndex), 0, doc.clips.length - 1)
  if (from < 0 || from === to) return doc
  const clips = [...doc.clips]
  clips.splice(to, 0, ...clips.splice(from, 1))
  return withClips(doc, clips, { hold: true })
}

/** Drags an overlay, text or audio item to start at `startMs`. Caption words of what speaks go along. */
export function moveItem(doc: VideoDoc, id: string, startMs: number): VideoDoc {
  const found = trackOf(doc, id)
  if (!found) return doc
  const { track, item } = found
  const next = Math.round(clamp(startMs, 0, Math.max(0, VIDEO_MAX_MS - item.durationMs)))
  if (next === item.startMs) return doc
  const moved = replaceItem(doc, track, id, [{ ...item, startMs: next }])
  if (!isSpoken(item)) return moved
  const delta = next - item.startMs
  const words = doc.captions.words.map((word) =>
    middle(word) >= item.startMs && middle(word) < item.startMs + item.durationMs
      ? { ...word, startMs: Math.max(0, word.startMs + delta), endMs: Math.max(0, word.endMs + delta) }
      : word)
  words.sort((a, b) => a.startMs - b.startMs)
  return { ...moved, captions: { ...moved.captions, words } }
}

/** A copy right after the original (a clip, with what belongs to it) or right after it on its track. */
export function duplicate(doc: VideoDoc, id: string, newId: string, more?: () => string): VideoDoc {
  const index = doc.clips.findIndex((clip) => clip.id === id)
  if (index >= 0) {
    const copy = { ...structuredClone(doc.clips[index]), id: newId }
    const clips = [...doc.clips.slice(0, index + 1), copy, ...doc.clips.slice(index + 1)]
    // The main track's own end: `projectDurationMs` stops at the limit, so it can never say this is too long.
    return (clipSpans({ clips }).at(-1)?.endMs ?? 0) > VIDEO_MAX_MS ? doc : withClips(doc, clips, { copy: { of: id, id: newId }, newId: more })
  }
  const found = trackOf(doc, id)
  if (!found) return doc
  const { track, item } = found
  const after = item.startMs + item.durationMs
  const copy = { ...structuredClone(item), id: newId, startMs: after + item.durationMs <= VIDEO_MAX_MS ? after : item.startMs } as TimedItem
  return { ...doc, [track]: [...(doc[track] as TimedItem[]), copy] }
}

export function remove(doc: VideoDoc, id: string): VideoDoc {
  if (doc.clips.some((clip) => clip.id === id)) return withClips(doc, doc.clips.filter((clip) => clip.id !== id), { hold: true })
  const found = trackOf(doc, id)
  return found ? replaceItem(doc, found.track, id, []) : doc
}

/** Every edge something can snap to, without the item or items being dragged. */
export function snapPoints(doc: VideoDoc, exclude?: string | ReadonlySet<string>, playheadMs?: number): number[] {
  const skipped = (id: string) => (typeof exclude === 'string' ? id === exclude : !!exclude?.has(id))
  const points = new Set<number>([0, projectDurationMs(doc), ...doc.markers ?? []])
  if (playheadMs !== undefined) points.add(Math.round(playheadMs))
  for (const span of clipSpans(doc)) if (!skipped(span.clip.id)) { points.add(span.startMs); points.add(span.endMs) }
  for (const track of TRACKS) {
    for (const item of doc[track] as TimedItem[]) if (!skipped(item.id)) { points.add(item.startMs); points.add(item.startMs + item.durationMs) }
  }
  return [...points].sort((a, b) => a - b)
}

/** The nearest point within `thresholdMs`, or the value itself. */
export function snap(valueMs: number, points: readonly number[], thresholdMs: number): { ms: number; snappedTo: number | null } {
  let best: number | null = null
  for (const point of points) {
    const gap = Math.abs(point - valueMs)
    if (gap <= thresholdMs && (best === null || gap < Math.abs(best - valueMs))) best = point
  }
  return { ms: best ?? valueMs, snappedTo: best }
}

/** For dragging a whole item: whichever of its two edges is closest to a point wins. */
export function snapMove(startMs: number, durationMs: number, points: readonly number[], thresholdMs: number): { startMs: number; snappedTo: number | null } {
  const head = snap(startMs, points, thresholdMs)
  const tail = snap(startMs + durationMs, points, thresholdMs)
  const headGap = head.snappedTo === null ? Infinity : Math.abs(head.ms - startMs)
  const tailGap = tail.snappedTo === null ? Infinity : Math.abs(tail.ms - startMs - durationMs)
  if (headGap === Infinity && tailGap === Infinity) return { startMs, snappedTo: null }
  return headGap <= tailGap ? { startMs: head.ms, snappedTo: head.snappedTo } : { startMs: tail.ms - durationMs, snappedTo: tail.snappedTo }
}
