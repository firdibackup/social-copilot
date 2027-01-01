/** What a drag on the canvas makes of an item. Pure; positions are pixels of the finished video. */
import type { Clip } from '../doc'
import { clamp } from './anim'
import { turn, type Box } from './boxes'

export interface Point { x: number; y: number }

export const SCALE_RANGE = { min: 0.1, max: 6 } as const
export const TEXT_WIDTH_RANGE = { min: 0.1, max: 1.5 } as const
const TURN_STICK = 4
const TURN_STEP = 15

export interface SnapOptions {
  W: number
  H: number
  /** How close counts, in video pixels. */
  threshold: number
  /** The bands the Reels screen covers, as shares of the canvas; `null` when they don't apply. */
  safe: { top: number; bottom: number; side: number } | null
}

export interface Snapped {
  dx: number
  dy: number
  /** Where to draw a guide line, or `null`. */
  guideX: number | null
  guideY: number | null
}

const nearest = (moves: readonly { at: number; line: number }[], threshold: number) => {
  let best: { by: number; line: number } | null = null
  for (const { at, line } of moves) {
    const by = line - at
    if (Math.abs(by) <= threshold && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, line }
  }
  return best
}

/** A box dragged by `dx`, `dy`: its middle sticks to the middle of the canvas, its edges to the safe zone. */
export function snapBox(box: Box, dx: number, dy: number, { W, H, threshold, safe }: SnapOptions): Snapped {
  // The upright rectangle around the turned box.
  const a = turn(box.width / 2, box.height / 2, box.rotation)
  const b = turn(box.width / 2, -box.height / 2, box.rotation)
  const halfW = Math.max(Math.abs(a.x), Math.abs(b.x))
  const halfH = Math.max(Math.abs(a.y), Math.abs(b.y))
  const cx = box.cx + dx
  const cy = box.cy + dy
  const acrossMoves = [{ at: cx, line: W / 2 }]
  const downMoves = [{ at: cy, line: H / 2 }]
  if (safe) {
    acrossMoves.push({ at: cx - halfW, line: safe.side * W }, { at: cx + halfW, line: (1 - safe.side) * W })
    downMoves.push({ at: cy - halfH, line: safe.top * H }, { at: cy + halfH, line: (1 - safe.bottom) * H })
  }
  const across = nearest(acrossMoves, threshold)
  const down = nearest(downMoves, threshold)
  return { dx: dx + (across?.by ?? 0), dy: dy + (down?.by ?? 0), guideX: across?.line ?? null, guideY: down?.line ?? null }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** A corner handle pulled from `from` to `to`: grows and shrinks around the item's position. */
export function scaleBy(start: number, origin: Point, from: Point, to: Point): number {
  const before = distance(origin, from)
  return before < 1 ? start : clamp((start * distance(origin, to)) / before, SCALE_RANGE.min, SCALE_RANGE.max)
}

const angle = (origin: Point, point: Point) => (Math.atan2(point.y - origin.y, point.x - origin.x) * 180) / Math.PI

/** The turn handle. Upright and quarter turns stick; with `steps` (Shift) it moves 15° at a time. */
export function rotateBy(start: number, origin: Point, from: Point, to: Point, steps = false): number {
  // The short way round, so a drag across the ±180° seam doesn't spin the item.
  const delta = ((((angle(origin, to) - angle(origin, from)) % 360) + 540) % 360) - 180
  const free = start + delta
  if (steps) return Math.round(free / TURN_STEP) * TURN_STEP + 0
  const quarter = Math.round(free / 90) * 90 + 0
  return Math.abs(free - quarter) <= TURN_STICK ? quarter : Math.round(free * 10) / 10
}

/**
 * A side handle of a text pulled by `dx`, `dy`: the new wrap width, as a share of the canvas. The text stays
 * centred, so both sides move. `inner` is the widest line now, `side` is -1 for the left handle.
 */
export function widthBy(box: Pick<Box, 'inner' | 'scale' | 'rotation'>, side: -1 | 1, dx: number, dy: number, W: number): number {
  const along = turn(dx, dy, -box.rotation).x
  return clamp(((box.inner ?? 0) + (2 * side * along) / (box.scale || 1)) / W, TEXT_WIDTH_RANGE.min, TEXT_WIDTH_RANGE.max)
}

/**
 * A side handle of a layer pulled by `dx`, `dy`: its new size on that axis before scaling, and how far its middle moves
 * so the opposite side stays where it is. `side` is -1 for the left and the top handle.
 */
export function sizeBy(box: Pick<Box, 'width' | 'height' | 'scale' | 'rotation'>, axis: 'width' | 'height', side: -1 | 1, dx: number, dy: number, least: number): { size: number; dx: number; dy: number } {
  const pulled = turn(dx, dy, -box.rotation)
  const next = Math.max(least, box[axis] + side * (axis === 'width' ? pulled.x : pulled.y))
  const by = (side * (next - box[axis])) / 2
  const middle = axis === 'width' ? turn(by, 0, box.rotation) : turn(0, by, box.rotation)
  return { size: next / (box.scale || 1), dx: middle.x, dy: middle.y }
}

/**
 * Dragging the picture of a `cover` clip moves what it is cropped around. `picture` is the source file's size. The
 * picture follows the pointer; an axis with nothing cropped off keeps its focus.
 */
export function focusBy(
  clip: Pick<Clip, 'focus' | 'zoom' | 'flipX' | 'flipY' | 'fit'>, picture: { width: number; height: number },
  dx: number, dy: number, W: number, H: number,
): { x: number; y: number } {
  if (clip.fit !== 'cover' || !picture.width || !picture.height) return clip.focus
  const scale = Math.max(W / picture.width, H / picture.height) * clamp(clip.zoom, 0.2, 6)
  const axis = (focus: number, frame: number, size: number, by: number) => {
    if (size <= frame + 0.5) return focus
    const edge = frame / 2 / size
    // From where the crop really is, so the drag answers at once.
    return clamp(clamp(focus, edge, 1 - edge) - by / size, edge, 1 - edge)
  }
  return {
    x: axis(clip.focus.x, W, picture.width * scale, clip.flipX ? -dx : dx),
    y: axis(clip.focus.y, H, picture.height * scale, clip.flipY ? -dy : dy),
  }
}
