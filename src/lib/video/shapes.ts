import { CLOSED_SHAPE_KINDS, isLineKind, LINE_KINDS, type ShapeKind } from '../shape-paths'
import { newOverlay, PHOTO_MS } from './defaults'
import { textUnit, VIDEO_SIZES, type Overlay, type VideoRatio } from './doc'

const BASIC: readonly ShapeKind[] = ['rect', 'pill', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star', 'heart']
const LINES: readonly ShapeKind[] = [...LINE_KINDS, 'blockArrow', 'chevron']

/** The shapes of the Shapes panel, the most used first. */
export const SHAPE_GROUPS = [
  { id: 'basic', kinds: BASIC },
  { id: 'lines', kinds: LINES },
  { id: 'more', kinds: CLOSED_SHAPE_KINDS.filter((kind) => !BASIC.includes(kind) && !LINES.includes(kind)) },
] as const satisfies readonly { id: string; kinds: readonly ShapeKind[] }[]

export const SHAPE_COLOR = '#ffd43b'
/** How thick a line starts, as a share of `textUnit`. */
export const LINE_WIDTH = 0.012

/** Width and height a new shape starts with, as shares of `textUnit`. Without one it is as wide as it is high. */
const SIZE: Partial<Record<ShapeKind, readonly [number, number]>> = {
  rect: [0.5, 0.3], pill: [0.5, 0.18], parallelogram: [0.5, 0.26], trapezoid: [0.5, 0.26], halfCircle: [0.44, 0.22], ribbon: [0.56, 0.22],
  speechBubble: [0.5, 0.36], cloud: [0.46, 0.32], blockArrow: [0.44, 0.24], teardrop: [0.26, 0.38], shield: [0.32, 0.38], arch: [0.32, 0.42],
  line: [0.5, 0.05], arrow: [0.5, 0.12], doubleArrow: [0.5, 0.12], curve: [0.44, 0.2], zigzag: [0.5, 0.07], wave: [0.5, 0.07], elbow: [0.36, 0.24],
}

/** A shape in the middle of a video of this size. */
export function newShape(kind: ShapeKind, ratio: VideoRatio, startMs: number, durationMs = PHOTO_MS): Overlay {
  const { width: W, height: H } = VIDEO_SIZES[ratio]
  const unit = textUnit(W, H)
  const [width, height] = SIZE[kind] ?? [0.36, 0.36]
  return newOverlay({ kind: 'color', color: SHAPE_COLOR }, startMs, durationMs, {
    width: (width * unit) / W, height: (height * unit) / H, radius: 0,
    shape: { kind, ...(isLineKind(kind) && { line: { width: LINE_WIDTH } }) },
  })
}
