/**
 * Timeline commands on a selection, and the arithmetic of the timeline view. Pure. Ids name clips, overlays, texts
 * or audio items; `CAPTIONS_ID` names the subtitles.
 */
import { VIDEO_FPS, VIDEO_MAX_MS, type AudioItem, type CaptionWord, type Look, type Overlay, type TextItem, type Transition, type VideoDoc } from '../doc'
import { CAPTIONS_ID } from './boxes'
import { clamp } from './anim'
import { clipOf, follow } from './attach'
import { duplicate, MIN_ITEM_MS, remove, reorderClip, snap, split, trim } from './edit'
import { freshGroups } from './groups'
import { pictureSpan } from '../timeline'
import { clipSpans, projectDurationMs } from './time'

type Timed = Overlay | TextItem | AudioItem

export const FRAME_MS = 1000 / VIDEO_FPS

/**
 * The first frame that shows what starts at `ms`. Preview and render draw the frame at or before a time, so a jump to
 * a start between two frames would show what was there before it.
 */
export const frameAtOrAfter = (ms: number) => Math.max(0, Math.ceil(ms / FRAME_MS - 1e-6)) * FRAME_MS

/** Where the playhead goes to show a clip that was picked; null when it is the picture already, or for anything else. */
export function showClipAt(doc: VideoDoc, id: string, atMs: number): number | null {
  const spans = clipSpans(doc)
  const index = spans.findIndex((span) => span.clip.id === id)
  if (index < 0) return null
  const picture = pictureSpan(spans, index)
  if (atMs >= picture.startMs && atMs < picture.endMs) return null
  // Past the transition into it, where it stands on its own.
  return frameAtOrAfter(spans[index].startMs + spans[index].transitionMs)
}

const timedItems = (doc: VideoDoc): Timed[] => [...doc.overlays, ...doc.texts, ...doc.audio]

/** Where an item sits on the timeline, a clip or anything else. */
export function itemSpan(doc: VideoDoc, id: string): { startMs: number; endMs: number; clip: boolean } | null {
  const span = clipSpans(doc).find((entry) => entry.clip.id === id)
  if (span) return { startMs: span.startMs, endMs: span.endMs, clip: true }
  const item = timedItems(doc).find((entry) => entry.id === id)
  return item ? { startMs: item.startMs, endMs: item.startMs + item.durationMs, clip: false } : null
}

/** The free-moving items among `ids`: everything but clips and subtitles. */
const movable = (doc: VideoDoc, ids: readonly string[]) => timedItems(doc).filter((item) => ids.includes(item.id))

/** How far the group may move together without any item leaving the timeline. */
export function clampMove(doc: VideoDoc, ids: readonly string[], deltaMs: number): number {
  const items = movable(doc, ids)
  if (!items.length) return 0
  const first = Math.min(...items.map((item) => item.startMs))
  const last = Math.max(...items.map((item) => item.startMs + item.durationMs))
  return Math.round(clamp(deltaMs, -first, Math.max(0, VIDEO_MAX_MS - last))) + 0
}

/** Moves a group, keeping its spacing. Caption words of a moved voice line go along. */
export function moveMany(doc: VideoDoc, ids: readonly string[], deltaMs: number): VideoDoc {
  const delta = clampMove(doc, ids, deltaMs)
  if (!delta) return doc
  const shift = <T extends Timed>(item: T): T => (ids.includes(item.id) ? { ...item, startMs: item.startMs + delta } : item)
  const voices = movable(doc, ids).filter((item) => 'role' in item && item.role === 'voice')
  // Membership is read from where the voices are now, so a moved word is never picked up twice.
  const spoken = (word: CaptionWord) => {
    const middle = (word.startMs + word.endMs) / 2
    return voices.some((voice) => middle >= voice.startMs && middle < voice.startMs + voice.durationMs)
  }
  const words = voices.length
    ? doc.captions.words.map((word) => (spoken(word) ? { ...word, startMs: Math.max(0, word.startMs + delta), endMs: Math.max(0, word.endMs + delta) } : word))
      .sort((a, b) => a.startMs - b.startMs)
    : doc.captions.words
  return { ...doc, overlays: doc.overlays.map(shift), texts: doc.texts.map(shift), audio: doc.audio.map(shift), captions: { ...doc.captions, words } }
}

/** The group move that puts whichever edge is closest onto a snap point. */
export function snapMany(doc: VideoDoc, ids: readonly string[], deltaMs: number, points: readonly number[], thresholdMs: number): { deltaMs: number; snappedTo: number | null } {
  let best: { deltaMs: number; snappedTo: number; gap: number } | null = null
  for (const item of movable(doc, ids)) {
    for (const edge of [item.startMs, item.startMs + item.durationMs]) {
      const found = snap(edge + deltaMs, points, thresholdMs)
      if (found.snappedTo === null) continue
      const gap = Math.abs(found.ms - edge - deltaMs)
      if (!best || gap < best.gap) best = { deltaMs: found.ms - edge, snappedTo: found.snappedTo, gap }
    }
  }
  return best ? { deltaMs: best.deltaMs, snappedTo: best.snappedTo } : { deltaMs, snappedTo: null }
}

/** What a cut at the playhead works on: the selected items under it, else the clip under it. */
export function cutTargets(doc: VideoDoc, selected: readonly string[], atMs: number): string[] {
  const under = (id: string) => {
    const span = itemSpan(doc, id)
    return !!span && atMs > span.startMs && atMs < span.endMs
  }
  const chosen = selected.filter(under)
  if (chosen.length) return chosen
  const clip = clipSpans(doc).findLast((span) => atMs > span.startMs && atMs < span.endMs)
  return clip ? [clip.clip.id] : []
}

/** Splits at the playhead. `tooClose`: there was something to cut, but too near one of its ends. */
export function splitAt(doc: VideoDoc, selected: readonly string[], atMs: number, newId: () => string): { doc: VideoDoc; ids: string[]; tooClose: boolean } {
  let next = doc
  const ids: string[] = []
  const targets = cutTargets(doc, selected, atMs)
  for (const id of targets) {
    const fresh = newId()
    const cut = split(next, id, atMs, fresh, newId)
    if (cut !== next) { next = cut; ids.push(fresh) }
  }
  return { doc: next, ids, tooClose: targets.length > 0 && ids.length === 0 }
}

/**
 * Trims what is under the playhead up to it (`before`) or from it on (`after`). `sourceMs` gives a video or audio
 * file's length. `atMs` in the result is where the playhead belongs: a trimmed clip moves up to its new start.
 */
export function trimAt(
  doc: VideoDoc, selected: readonly string[], atMs: number, side: 'before' | 'after',
  sourceMs: (id: string) => number | undefined = () => undefined,
): { doc: VideoDoc; atMs: number; tooClose: boolean } {
  let next = doc
  let playhead = atMs
  const targets = cutTargets(doc, selected, atMs)
  for (const id of targets) {
    const span = itemSpan(next, id)
    if (!span) continue
    const keeps = side === 'before' ? span.endMs - atMs : atMs - span.startMs
    if (keeps < MIN_ITEM_MS) continue
    const cut = trim(next, id, side === 'before' ? 'start' : 'end', side === 'before' ? atMs - span.startMs : atMs - span.endMs, sourceMs(id))
    if (cut === next) continue
    next = cut
    if (side === 'before' && span.clip) playhead = itemSpan(next, id)!.startMs
  }
  return { doc: next, atMs: playhead, tooClose: targets.length > 0 && next === doc }
}

/** Copies every selected item. `full`: a clip could not be copied because the video is at its longest. */
export function duplicateMany(doc: VideoDoc, ids: readonly string[], newId: () => string): { doc: VideoDoc; ids: string[]; full: boolean } {
  let next = doc
  const made: string[] = []
  const copied: string[] = []
  let full = false
  const clips = ids.filter((id) => doc.clips.some((clip) => clip.id === id))
  // Clips first: what belongs to a selected one is copied with it, not a second time by itself.
  for (const id of [...clips, ...ids.filter((id) => !clips.includes(id))]) {
    const home = clipOf(doc, id)
    if (home && copied.includes(home)) continue
    const fresh = newId()
    const after = duplicate(next, id, fresh, newId)
    if (after !== next) {
      next = after
      made.push(fresh)
      if (clips.includes(id)) copied.push(id)
    } else if (clips.includes(id)) full = true
  }
  return { doc: next === doc ? doc : freshGroups(doc, next, newId), ids: made, full }
}

/** Deletes the selection. Subtitles are only switched off: their words stay. `attached`: what went along unselected. */
export function removeMany(doc: VideoDoc, ids: readonly string[]): { doc: VideoDoc; removed: number; attached: number; captionsOff: boolean } {
  // All clips at once, so that something over several of them isn't left to the last one and deleted with it.
  const clips = doc.clips.filter((clip) => !ids.includes(clip.id))
  let removed = doc.clips.length - clips.length
  let next = removed ? follow(doc, { ...doc, clips }, { hold: true }) : doc
  for (const id of ids) {
    if (doc.clips.some((clip) => clip.id === id)) continue
    const without = remove(next, id)
    if (without !== next) { next = without; removed++ }
  }
  const captionsOff = ids.includes(CAPTIONS_ID) && next.captions.on
  if (captionsOff) next = { ...next, captions: { ...next.captions, on: false } }
  const left = new Set(timedItems(next).map((item) => item.id))
  const attached = timedItems(doc).filter((item) => !ids.includes(item.id) && !left.has(item.id)).length
  return { doc: next, removed, attached, captionsOff }
}

/** Alt + arrow: one frame to the side; a clip swaps places with its neighbour. */
export function nudge(doc: VideoDoc, ids: readonly string[], direction: -1 | 1): VideoDoc {
  const index = doc.clips.findIndex((clip) => ids.includes(clip.id))
  if (index >= 0 && ids.length === 1) return reorderClip(doc, ids[0], index + direction)
  const items = movable(doc, ids)
  if (!items.length) return doc
  // Stepped from the frame the first item is on, so repeated presses don't drift.
  const first = Math.min(...items.map((item) => item.startMs))
  const target = Math.round((Math.round(first / FRAME_MS) + direction) * FRAME_MS)
  return moveMany(doc, ids, target - first)
}

/** Where a dragged clip lands: before the first clip whose middle is right of the pointer. */
export function dropIndex(doc: VideoDoc, id: string, atMs: number): number {
  const others = clipSpans(doc).filter((span) => span.clip.id !== id)
  const found = others.findIndex((span) => atMs < (span.startMs + span.endMs) / 2)
  return found < 0 ? others.length : found
}

export interface Joint {
  /** The clip the transition leads into. */
  clipId: string
  /** 1 for the joint between the first and second clip. */
  index: number
  atMs: number
  kind: Transition
  /** What plays; less than asked for when a clip is short. */
  playsMs: number
  shortened: boolean
}

export function joints(doc: VideoDoc): Joint[] {
  return clipSpans(doc).slice(1).map((span) => ({
    clipId: span.clip.id,
    index: span.index,
    atMs: span.startMs + span.transitionMs / 2,
    kind: span.clip.transition.kind,
    playsMs: span.transitionMs,
    shortened: span.clip.transition.kind !== 'none' && span.transitionMs < span.clip.transition.durationMs,
  }))
}

export function nearestJoint(doc: VideoDoc, atMs: number): Joint | null {
  return joints(doc).reduce<Joint | null>((best, joint) => (!best || Math.abs(joint.atMs - atMs) < Math.abs(best.atMs - atMs) ? joint : best), null)
}

export interface TransitionStep { kind: Transition; durationMs: number }

/** Puts transitions on every joint, going round the steps of a pack. */
export function transitionsToAll(doc: VideoDoc, steps: readonly TransitionStep[]): VideoDoc {
  if (!steps.length || doc.clips.length < 2) return doc
  return { ...doc, clips: doc.clips.map((clip, i) => (i === 0 ? clip : { ...clip, transition: { ...steps[(i - 1) % steps.length] } })) }
}

/**
 * `after` with other transitions, every clip still starting where it did in `before`: a transition overlaps two clips,
 * so the one in front plays on for as long. A film without that much left (`filmMs`: how long its file is) is the exception.
 */
export function keepStarts(before: VideoDoc, after: VideoDoc, filmMs: (assetId: string) => number | undefined): VideoDoc {
  const spans = clipSpans(before)
  const clips = [...after.clips]
  for (let i = clips.length - 1; i > 0; i--) {
    const { transition, durationMs } = clips[i]
    const front = clips[i - 1]
    const step = spans[i].startMs - spans[i - 1].startMs
    const overlap = transition.kind === 'none' ? 0 : Math.min(transition.durationMs, Math.floor(durationMs / 2), step)
    const film = front.media.kind === 'video' ? filmMs(front.media.assetId) : undefined
    const most = front.media.kind === 'video' && film ? Math.max(front.durationMs, Math.floor((film - front.media.trimStartMs) / front.media.speed)) : Infinity
    clips[i - 1] = { ...front, durationMs: Math.min(most, step + overlap) }
  }
  return follow(before, { ...after, clips })
}

/** The filter and colour of one look on every clip. */
export function lookToAll(doc: VideoDoc, look: Look): VideoDoc {
  return { ...doc, clips: doc.clips.map((clip) => ({ ...clip, look: { ...look } })) }
}

export const ZOOM = { min: 8, max: 300 } as const
export const clampZoom = (pxPerSec: number) => clamp(pxPerSec, ZOOM.min, ZOOM.max)

/** The scroll position after zooming so the time at `pointerX` (from the left of the lanes) stays put. */
export function zoomAt(fromPxPerSec: number, toPxPerSec: number, scrollLeft: number, pointerX: number): number {
  return Math.max(0, ((scrollLeft + pointerX) / fromPxPerSec) * toPxPerSec - pointerX)
}

/** The zoom at which the whole video fits `width`, with a little room after the end. */
export const fitZoom = (durationMs: number, width: number) => clampZoom((Math.max(1, width - 24) * 1000) / Math.max(1000, durationMs))

/** Seconds between ruler labels: the smallest round step that leaves them room. */
export const rulerStep = (pxPerSec: number) => [0.5, 1, 2, 5, 10].find((step) => step * pxPerSec >= 56) ?? 10

/** The row each item goes on so that none overlap; earlier rows fill first. */
export function stackRows(items: readonly { startMs: number; durationMs: number }[]): number[] {
  const ends: number[] = []
  const rows = new Array<number>(items.length).fill(0)
  for (const index of [...items.keys()].sort((a, b) => items[a].startMs - items[b].startMs)) {
    const { startMs, durationMs } = items[index]
    let row = ends.findIndex((end) => end <= startMs)
    if (row < 0) row = ends.length
    ends[row] = startMs + durationMs
    rows[index] = row
  }
  return rows
}

/** The end of the video, where `End` puts the playhead. */
export const lastFrameMs = (doc: VideoDoc) => Math.max(0, projectDurationMs(doc) - FRAME_MS)
