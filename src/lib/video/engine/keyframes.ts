/**
 * Keyframes of a text or overlay, as the editor handles them. Pure: every function returns a new item (or the same
 * one when nothing changes). `localMs` is the time since the item started.
 */
import type { Ease, Keyframe, Transform } from '../doc'
import { clamp, keyframed } from './anim'

/** Points closer than this are one point. */
export const KEY_TOLERANCE_MS = 50
/** The most points one item takes (the document's limit). */
export const MAX_KEYFRAMES = 40

export type KeyProp = 'position' | 'scale' | 'rotation' | 'opacity'
export const PROP_KEYS: Record<KeyProp, readonly (keyof Transform)[]> = {
  position: ['x', 'y'], scale: ['scale'], rotation: ['rotation'], opacity: ['opacity'],
}
const KEYS: readonly (keyof Transform)[] = ['x', 'y', 'scale', 'rotation', 'opacity']

interface Keyed { durationMs: number; transform: Transform; keyframes: Keyframe[] }

const sorted = (frames: Keyframe[]) => frames.sort((a, b) => a.atMs - b.atMs)

/** The point at this time, if there is one. */
export function pointAt(frames: readonly Keyframe[], localMs: number): Keyframe | undefined {
  let best: Keyframe | undefined
  for (const frame of frames) {
    const gap = Math.abs(frame.atMs - localMs)
    if (gap <= KEY_TOLERANCE_MS && (!best || gap < Math.abs(best.atMs - localMs))) best = frame
  }
  return best
}

/** Writes `patch` into the point at `localMs`, adding one if needed. `null` when the item holds no more points. */
function writePoint<T extends Keyed>(item: T, patch: Partial<Transform>, localMs: number): T | null {
  const at = Math.round(clamp(localMs, 0, item.durationMs))
  const found = pointAt(item.keyframes, at)
  if (!found && item.keyframes.length >= MAX_KEYFRAMES) return null
  const frames = found
    ? item.keyframes.map((frame) => (frame === found ? { ...frame, ...patch } : frame))
    : sorted([...item.keyframes, { atMs: at, ease: 'inOut', ...patch }])
  return { ...item, keyframes: frames }
}

/**
 * Moves, resizes, turns or fades an item. With no points the change holds for its whole duration; with points it is
 * written into the one at the playhead. `null` when that needs a point and there is no room.
 */
export function setTransform<T extends Keyed>(item: T, patch: Partial<Transform>, localMs: number): T | null {
  if (item.keyframes.length === 0) return { ...item, transform: { ...item.transform, ...patch } }
  return writePoint(item, patch, localMs)
}

/** `here`: a point at this time sets the property; `elsewhere`: only other points do. */
export function propState(frames: readonly Keyframe[], prop: KeyProp, localMs: number): 'here' | 'elsewhere' | 'none' {
  const has = (frame: Keyframe) => PROP_KEYS[prop].some((key) => frame[key] !== undefined)
  const here = pointAt(frames, localMs)
  if (here && has(here)) return 'here'
  return frames.some(has) ? 'elsewhere' : 'none'
}

/** The diamond button: adds the property's value at this time as a point, or takes it out again. */
export function togglePoint<T extends Keyed>(item: T, prop: KeyProp, localMs: number): T | null {
  const value = keyframed(item.transform, item.keyframes, localMs)
  if (propState(item.keyframes, prop, localMs) !== 'here') {
    return writePoint(item, Object.fromEntries(PROP_KEYS[prop].map((key) => [key, value[key]])), localMs)
  }
  const found = pointAt(item.keyframes, localMs)!
  const rest = { ...found }
  for (const key of PROP_KEYS[prop]) delete rest[key]
  const frames = item.keyframes.flatMap((frame) => (frame !== found ? [frame] : KEYS.some((key) => rest[key] !== undefined) ? [rest] : []))
  // The last point of a property leaves its value behind, so nothing jumps.
  const transform = { ...item.transform }
  for (const key of PROP_KEYS[prop]) if (!frames.some((frame) => frame[key] !== undefined)) transform[key] = value[key]
  return { ...item, transform, keyframes: frames }
}

/** Removes every point; the item stays as it looks at `localMs`. */
export function clearPoints<T extends Keyed>(item: T, localMs: number): T {
  if (item.keyframes.length === 0) return item
  return { ...item, transform: keyframed(item.transform, item.keyframes, clamp(localMs, 0, item.durationMs)), keyframes: [] }
}

export const pointTimes = (frames: readonly Keyframe[]): number[] => [...new Set(frames.map((frame) => frame.atMs))].sort((a, b) => a - b)

/** "Point 2 of 3": `index` is -1 between points. */
export function pointPosition(frames: readonly Keyframe[], localMs: number): { index: number; count: number; previous: number | null; next: number | null } {
  const times = pointTimes(frames)
  const found = pointAt(frames, localMs)
  const at = found?.atMs ?? localMs
  return {
    index: found ? times.indexOf(found.atMs) : -1,
    count: times.length,
    previous: times.findLast((time) => time < at) ?? null,
    next: times.find((time) => time > at) ?? null,
  }
}

/** The movement after a point: the one at `localMs`, else the last one before it. */
export function easeAt(frames: readonly Keyframe[], localMs: number): Keyframe | undefined {
  return pointAt(frames, localMs) ?? [...frames].sort((a, b) => a.atMs - b.atMs).findLast((frame) => frame.atMs <= localMs)
}

export function setEase<T extends Keyed>(item: T, localMs: number, ease: Ease): T {
  const found = easeAt(item.keyframes, localMs)
  if (!found || found.ease === ease) return item
  return { ...item, keyframes: item.keyframes.map((frame) => (frame === found ? { ...frame, ease } : frame)) }
}
