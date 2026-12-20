/**
 * The layers of an editable slide (slide_layers.doc), shared by the browser editor and the server. Pure: no DOM, no
 * database. Every position is in canvas px of the stored image; layers[0] is drawn first (furthest back).
 */
import { isCuratedFont, type FontName } from './design-styles'
import { isGoogleFont } from './google-fonts'
import { isFieldConfig, type FieldConfig } from './design-fields'
import {
  copyPathPoints, isLineKind, isPathPoints, isShapeKind, isStrokeDash, pathBounds, PATH_LIMITS,
  type ClosedShapeKind, type PathPoint, type PathVector, type ShapeKind, type StrokeDash,
} from './shape-paths'
import { copyGradient, parseGradient, type Gradient, type GradientPreset } from './gradients'
import { isNeutralAdjust, parseImageAdjust, type ImageAdjust } from './image-adjust'
import { isEffectList, type Effect } from './effects'
export type { ImageAdjust } from './image-adjust'
export type { ClosedShapeKind, PathPoint, PathVector, ShapeKind, StrokeDash } from './shape-paths'
export type { Gradient, GradientStop, GradientPreset } from './gradients'

export interface Box { id: string; x: number; y: number; w: number; h: number }
export interface LayerFlags {
  field?: FieldConfig
  name?: string
  rotation?: number
  locked?: boolean
  hidden?: boolean
  groupId?: string
  /** Blur, fade, backdrop blur (closed outlines only) and shadow, drawn as on a design node; absent means none. */
  effects?: Effect[]
}

export type TextAlign = 'left' | 'center' | 'right'

export const TEXT_WEIGHTS = [300, 400, 500, 600, 700, 800] as const
export type TextWeight = (typeof TEXT_WEIGHTS)[number]

export interface TextLayer extends Box, LayerFlags {
  kind: 'text'
  /** Plain text; '\n' starts a new line. Never rendered as HTML. */
  text: string
  font: FontName
  size: number
  weight: TextWeight
  color: string
  align: TextAlign
  lineHeight: number
  // Optional styling: absent means the default, so docs stored before these existed stay valid.
  italic?: boolean
  underline?: boolean
  uppercase?: boolean
  /** In em: a fraction of `size`. Default 0. */
  letterSpacing?: number
  /** 0.1–1, default 1. */
  opacity?: number
  /** A soft drop shadow. */
  shadow?: boolean
  /** Fills the glyphs (and underline) across the layer box instead of `color`. */
  gradient?: Gradient
}

export type ImageRole = 'logo' | 'product' | 'object' | 'upload'

/**
 * The visible part of the source image, as fractions 0..1 of its natural width and height: x + w ≤ 1, y + h ≤ 1,
 * w and h ≥ LAYER_LIMITS.crop.min.
 */
export interface ImageCrop { x: number; y: number; w: number; h: number }

export interface ImageLayer extends Box, LayerFlags {
  kind: 'image'
  assetId: string
  role: ImageRole
  /** 0.1–1, default 1. */
  opacity?: number
  /**
   * Absent shows the whole image. The cropped region is drawn stretched into the box, so a box of another aspect
   * than the region squashes the image (a free resize).
   */
  crop?: ImageCrop
  /** Brightness, contrast, saturation and blur; absent means none. */
  adjust?: ImageAdjust
  /** Mirrored left to right / top to bottom; absent means not. */
  flipX?: true
  flipY?: true
}

export interface ShapeLayer extends Box, LayerFlags {
  kind: 'shape'
  /** Geometry lives in shape-paths.ts; line kinds (LINE_KINDS) are stroked only, never filled. */
  shape: ShapeKind
  color: string
  /** Corner radius in px; only 'rect' uses it. */
  radius: number
  strokeColor: string
  strokeWidth: number
  /** Absent means a solid stroke. */
  dash?: StrokeDash
  opacity?: number
  /** Fills across the box instead of `color` (closed kinds only; line kinds are never filled). */
  gradient?: Gradient
}

/**
 * A free vector shape. Every point and handle is a fraction of the layer box (may stray to -1..2), so resizing the
 * box scales the shape. Consecutive points join with a cubic bezier through `prev.out` / `next.in` when present.
 */
export interface PathLayer extends Box, LayerFlags {
  kind: 'path'
  /** 2–100 points. */
  points: PathPoint[]
  /** Joins the last point back to the first. */
  closed: boolean
  /** Fill colour, used when `fill` is on. */
  color: string
  fill: boolean
  strokeColor: string
  strokeWidth: number
  dash?: StrokeDash
  opacity?: number
  /** Fills across the box instead of `color`, when `fill` is on. */
  gradient?: Gradient
}

/**
 * An image frame: a closed shape the user drops a picture into. The picture covers the shape (centred, cropped to
 * fill) and is clipped to it; with no picture the shape shows `color` as a placeholder.
 */
export interface FrameLayer extends Box, LayerFlags {
  kind: 'frame'
  shape: ClosedShapeKind
  /** The picture inside; absent is an empty frame. */
  assetId?: string
  /** The part of the picture shown, as fractions of the source; absent covers the frame from the centre. */
  crop?: ImageCrop
  /** The empty frame's placeholder colour. */
  color: string
  /** Corner radius in px; only 'rect' uses it. */
  radius: number
  strokeColor: string
  strokeWidth: number
  opacity?: number
}

export type Layer = TextLayer | ImageLayer | ShapeLayer | PathLayer | FrameLayer

export interface LayerDoc {
  v: 1
  width: number
  height: number
  layers: Layer[]
}

export const LAYER_LIMITS = {
  layers: 30,
  text: 500,
  size: { min: 12, max: 400 },
  lineHeight: { min: 0.8, max: 2 },
  /** In em (a fraction of the font size). */
  letterSpacing: { min: -0.1, max: 0.5 },
  opacity: { min: 0.1, max: 1 },
  /** Canvas sides: Instagram's stored sizes fall well inside. */
  side: { min: 100, max: 2000 },
  /** The smallest box a resize leaves, in canvas px. */
  minBox: 24,
  /** An image crop's smallest side, as a fraction of the source image. */
  crop: { min: 0.01 },
  history: 30,
} as const

/** Snapping tolerance in screen px (§7.1); divide by the display scale for canvas px. */
export const SNAP_SCREEN_PX = 6

const HEX = /^#[0-9a-fA-F]{6}$/
const ID = /^[A-Za-z0-9_-]{1,40}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROLES: ReadonlySet<string> = new Set(['logo', 'product', 'object', 'upload'])
const ALIGNS: ReadonlySet<string> = new Set(['left', 'center', 'right'])
const BOX_KEYS = ['id', 'x', 'y', 'w', 'h', 'kind', 'name', 'rotation', 'locked', 'hidden', 'field', 'groupId', 'effects']
const TEXT_FLAGS = ['italic', 'underline', 'uppercase', 'shadow'] as const
const TEXT_KEYS = new Set([...BOX_KEYS, 'text', 'font', 'size', 'weight', 'color', 'align', 'lineHeight',
  ...TEXT_FLAGS, 'letterSpacing', 'opacity', 'gradient'])
const IMAGE_KEYS = new Set([...BOX_KEYS, 'assetId', 'role', 'opacity', 'crop', 'adjust', 'flipX', 'flipY'])
const SHAPE_KEYS = new Set([...BOX_KEYS, 'shape', 'color', 'radius', 'strokeColor', 'strokeWidth', 'dash', 'opacity', 'gradient'])
const PATH_KEYS = new Set([...BOX_KEYS, 'points', 'closed', 'color', 'fill', 'strokeColor', 'strokeWidth', 'dash', 'opacity', 'gradient'])
const FRAME_KEYS = new Set([...BOX_KEYS, 'shape', 'assetId', 'crop', 'color', 'radius', 'strokeColor', 'strokeWidth', 'opacity'])
const CROP_KEYS: ReadonlySet<string> = new Set(['x', 'y', 'w', 'h'])
/** Float slack for a crop edge computed by the gesture math. */
const CROP_EPSILON = 1e-9
const WEIGHTS: ReadonlySet<unknown> = new Set(TEXT_WEIGHTS)
const DOC_KEYS = new Set(['v', 'width', 'height', 'layers'])

/** A curated font or any family of the Google Fonts catalogue. */
export const isFontName = (value: unknown): value is FontName => isCuratedFont(value) || isGoogleFont(value)

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const onlyKeys = (value: Json, keys: ReadonlySet<string>) => Object.keys(value).every((key) => keys.has(key))
const finite = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

/** A stored crop checked strictly, as a fresh copy, or null. */
export function parseImageCrop(value: unknown): ImageCrop | null {
  if (!isObject(value) || !onlyKeys(value, CROP_KEYS)) return null
  const { x, y, w, h } = value
  const min = LAYER_LIMITS.crop.min
  if (!finite(x, 0, 1 - min) || !finite(y, 0, 1 - min) || !finite(w, min, 1) || !finite(h, min, 1)) return null
  if (x + w > 1 + CROP_EPSILON || y + h > 1 + CROP_EPSILON) return null
  return { x, y, w, h }
}

/** Why a doc was refused; the server answers with one generic message. */
export type LayerDocError = 'shape' | 'size' | 'too_many' | 'layer' | 'duplicate_id'

/** A doc from the browser or the database, checked field by field; unknown keys are refused, not dropped. */
export function parseLayerDoc(value: unknown): { doc: LayerDoc } | { error: LayerDocError } {
  if (!isObject(value) || !onlyKeys(value, DOC_KEYS) || value.v !== 1 || !Array.isArray(value.layers)) return { error: 'shape' }
  const { side } = LAYER_LIMITS
  if (!Number.isInteger(value.width) || !Number.isInteger(value.height)
    || !finite(value.width, side.min, side.max) || !finite(value.height, side.min, side.max)) return { error: 'size' }
  if (value.layers.length > LAYER_LIMITS.layers) return { error: 'too_many' }
  const width = value.width
  const height = value.height
  const layers: Layer[] = []
  const ids = new Set<string>()
  for (const item of value.layers) {
    const layer = parseLayer(item, width, height)
    if (!layer) return { error: 'layer' }
    if (ids.has(layer.id)) return { error: 'duplicate_id' }
    ids.add(layer.id)
    layers.push(layer)
  }
  return { doc: { v: 1, width, height, layers } }
}

function parseLayer(value: unknown, width: number, height: number): Layer | null {
  if (!isObject(value) || typeof value.id !== 'string' || !ID.test(value.id)) return null
  // A box may hang partly off the canvas, but not wander arbitrarily far.
  const { x, y, w, h } = value
  if (!finite(w, 1, width * 4) || !finite(h, 1, height * 4)) return null
  if (!finite(x, -w, width) || !finite(y, -h, height)) return null
  if (value.name !== undefined && (typeof value.name !== 'string' || value.name.length > 120)) return null
  if (value.rotation !== undefined && !finite(value.rotation, -360, 360)) return null
  if (['locked', 'hidden'].some((key) => value[key] !== undefined && typeof value[key] !== 'boolean')) return null
  if (value.field !== undefined && !isFieldConfig(value.field, String(value.kind))) return null
  if (value.groupId !== undefined && (typeof value.groupId !== 'string' || !ID.test(value.groupId))) return null
  // Backdrop blur clips to the outline, so lines and open paths can't carry it.
  const closed = value.kind === 'frame' || (value.kind === 'shape' && isShapeKind(value.shape) && !isLineKind(value.shape))
    || (value.kind === 'path' && value.closed === true)
  if (value.effects !== undefined && !isEffectList(value.effects, closed)) return null
  const box = { id: value.id, x, y, w, h,
    ...(value.name !== undefined ? { name: value.name as string } : {}),
    ...(value.rotation !== undefined ? { rotation: value.rotation as number } : {}),
    ...(value.locked !== undefined ? { locked: value.locked as boolean } : {}),
    ...(value.hidden !== undefined ? { hidden: value.hidden as boolean } : {}),
    ...(value.field !== undefined ? { field: value.field as FieldConfig } : {}),
    ...(value.groupId !== undefined ? { groupId: value.groupId } : {}),
    ...(Array.isArray(value.effects) && value.effects.length ? { effects: structuredClone(value.effects as Effect[]) } : {}) }
  const { opacity } = value
  if (opacity !== undefined && !finite(opacity, LAYER_LIMITS.opacity.min, LAYER_LIMITS.opacity.max)) return null
  const extra: { opacity?: number } = opacity === undefined ? {} : { opacity }
  let gradient: Gradient | null = null
  if (value.gradient !== undefined && (value.kind === 'image' || value.kind === 'frame' || !(gradient = parseGradient(value.gradient)))) return null
  const fill: { gradient?: Gradient } = gradient ? { gradient } : {}
  if (value.kind === 'text') {
    if (!onlyKeys(value, TEXT_KEYS)) return null
    const { text, font, size, weight, color, align, lineHeight, letterSpacing } = value
    if (typeof text !== 'string' || Array.from(text).length > LAYER_LIMITS.text) return null
    if (!isFontName(font) || !WEIGHTS.has(weight)) return null
    if (!finite(size, LAYER_LIMITS.size.min, LAYER_LIMITS.size.max)) return null
    if (!finite(lineHeight, LAYER_LIMITS.lineHeight.min, LAYER_LIMITS.lineHeight.max)) return null
    if (typeof color !== 'string' || !HEX.test(color)) return null
    if (typeof align !== 'string' || !ALIGNS.has(align)) return null
    const spacing = LAYER_LIMITS.letterSpacing
    if (letterSpacing !== undefined && !finite(letterSpacing, spacing.min, spacing.max)) return null
    const style: Partial<TextLayer> = { ...extra, ...(letterSpacing === undefined ? {} : { letterSpacing }), ...fill }
    for (const flag of TEXT_FLAGS) {
      const on = value[flag]
      if (on === undefined) continue
      if (typeof on !== 'boolean') return null
      style[flag] = on
    }
    return {
      ...box, kind: 'text', text, font, size, weight: weight as TextWeight, color: color.toUpperCase(), align: align as TextAlign,
      lineHeight, ...style,
    }
  }
  if (value.kind === 'image') {
    if (!onlyKeys(value, IMAGE_KEYS)) return null
    if (typeof value.assetId !== 'string' || !UUID.test(value.assetId)) return null
    if (typeof value.role !== 'string' || !ROLES.has(value.role)) return null
    const crop = value.crop === undefined ? undefined : parseImageCrop(value.crop)
    if (crop === null) return null
    const adjust = value.adjust === undefined ? undefined : parseImageAdjust(value.adjust)
    if (adjust === null) return null
    if ((value.flipX !== undefined && typeof value.flipX !== 'boolean') || (value.flipY !== undefined && typeof value.flipY !== 'boolean')) return null
    return { ...box, kind: 'image', assetId: value.assetId.toLowerCase(), role: value.role as ImageRole, ...extra,
      ...(crop ? { crop } : {}), ...(adjust && !isNeutralAdjust(adjust) ? { adjust } : {}),
      ...(value.flipX ? { flipX: true } : {}), ...(value.flipY ? { flipY: true } : {}) }
  }
  if (value.kind === 'frame') {
    if (!onlyKeys(value, FRAME_KEYS) || !isShapeKind(value.shape) || isLineKind(value.shape)) return null
    if (value.assetId !== undefined && (typeof value.assetId !== 'string' || !UUID.test(value.assetId))) return null
    const crop = value.crop === undefined ? undefined : parseImageCrop(value.crop)
    if (crop === null || (crop && value.assetId === undefined)) return null
    if (typeof value.color !== 'string' || !HEX.test(value.color) || typeof value.strokeColor !== 'string'
      || !HEX.test(value.strokeColor) || !finite(value.strokeWidth, 0, 100) || !finite(value.radius, 0, 1000)) return null
    return { ...box, kind: 'frame', shape: value.shape, color: value.color.toUpperCase(), radius: value.radius,
      strokeColor: value.strokeColor.toUpperCase(), strokeWidth: value.strokeWidth, ...extra,
      ...(typeof value.assetId === 'string' ? { assetId: value.assetId.toLowerCase() } : {}), ...(crop ? { crop } : {}) }
  }
  if (value.kind === 'shape' || value.kind === 'path') {
    if (typeof value.color !== 'string' || !HEX.test(value.color) || typeof value.strokeColor !== 'string' || !HEX.test(value.strokeColor)
      || !finite(value.strokeWidth, 0, 100) || (value.dash !== undefined && !isStrokeDash(value.dash))) return null
    const paint = { color: value.color.toUpperCase(), strokeColor: value.strokeColor.toUpperCase(), strokeWidth: value.strokeWidth,
      ...(value.dash !== undefined ? { dash: value.dash } : {}), ...extra, ...fill }
    if (value.kind === 'path') {
      if (!onlyKeys(value, PATH_KEYS) || !isPathPoints(value.points) || typeof value.closed !== 'boolean'
        || typeof value.fill !== 'boolean') return null
      return { ...box, kind: 'path', points: copyPathPoints(value.points), closed: value.closed, fill: value.fill, ...paint }
    }
    if (!onlyKeys(value, SHAPE_KEYS) || !isShapeKind(value.shape) || !finite(value.radius, 0, 1000)) return null
    return { ...box, kind: 'shape', shape: value.shape, radius: value.radius, ...paint }
  }
  return null
}

/** The picture a layer draws: an image layer's, or a filled frame's. */
export const layerAssetId = (layer: Layer): string | null =>
  layer.kind === 'image' ? layer.assetId : layer.kind === 'frame' ? layer.assetId ?? null : null

/** The distinct images a doc draws, for the server's ownership check and orphan cleanup. */
export const docAssetIds = (doc: LayerDoc): string[] =>
  [...new Set(doc.layers.flatMap((layer) => {
    const id = layerAssetId(layer)
    return id ? [id] : []
  }))]

/** The solid colours a doc paints, most used first, for the colour pickers' "in this design" row. */
export function docColors(doc: LayerDoc): string[] {
  const count = new Map<string, number>()
  const add = (color: string | undefined) => {
    if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return
    const hex = color.toUpperCase()
    count.set(hex, (count.get(hex) ?? 0) + 1)
  }
  for (const layer of doc.layers) {
    if (layer.kind === 'image') continue
    const gradient = layer.kind === 'frame' ? undefined : layer.gradient
    if (gradient) gradient.stops.forEach((stop) => add(stop.color))
    else if (layer.kind === 'text' || (layer.kind === 'path' && layer.fill)
      || (layer.kind === 'shape' && !isLineKind(layer.shape))) add(layer.color)
    if (layer.kind !== 'text' && layer.strokeWidth > 0) add(layer.strokeColor)
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([hex]) => hex)
}

// ---------- Text layout: the editor's DOM and the export canvas both use these, so lines wrap identically. ----------

/** `ctx.font` / CSS `font` shorthand for a text layer, given the CSS family of its font. */
export const fontShorthand = (layer: Pick<TextLayer, 'weight' | 'size' | 'italic'>, family: string) =>
  `${layer.italic ? 'italic ' : ''}${layer.weight} ${layer.size}px ${family}`

/**
 * Greedy word wrap to `maxWidth`, as measured by `measure` (canvas measureText in the browser). '\n' always breaks;
 * spaces collapse into one between words; a word wider than the box is split by characters.
 */
export function wrapText(measure: (text: string) => number, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/[ \t]+/).filter(Boolean)
    if (words.length === 0) { lines.push(''); continue }
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (measure(candidate) <= maxWidth) { line = candidate; continue }
      if (line) lines.push(line)
      if (measure(word) <= maxWidth) { line = word; continue }
      // Too long for one line by itself: break it where it overflows.
      let piece = ''
      for (const char of Array.from(word)) {
        if (piece && measure(piece + char) > maxWidth) { lines.push(piece); piece = '' }
        piece += char
      }
      line = piece
    }
    lines.push(line)
  }
  return lines
}

/** A line's box height in canvas px. */
export const lineBox = (layer: Pick<TextLayer, 'size' | 'lineHeight'>) => layer.size * layer.lineHeight

/** The height a text layer's box grows to for `lineCount` lines. */
export const textHeight = (layer: Pick<TextLayer, 'size' | 'lineHeight'>, lineCount: number) =>
  Math.max(1, lineCount) * lineBox(layer)

/**
 * The alphabetic baseline of line `index`, laid out like CSS: the font's ascent + descent sit centred in the line
 * box (half-leading on both sides). `ascent`/`descent` are measureText's fontBoundingBoxAscent/Descent.
 */
export const lineBaseline = (layer: Pick<TextLayer, 'y' | 'size' | 'lineHeight'>, index: number, ascent: number, descent: number) =>
  layer.y + index * lineBox(layer) + (lineBox(layer) - (ascent + descent)) / 2 + ascent

/** Where a line of `lineWidth` starts so it sits at the layer's alignment. */
export function lineStart(layer: Pick<TextLayer, 'x' | 'w' | 'align'>, lineWidth: number): number {
  if (layer.align === 'center') return layer.x + (layer.w - lineWidth) / 2
  if (layer.align === 'right') return layer.x + layer.w - lineWidth
  return layer.x
}

// ---------- Geometry ----------

export interface Canvas { width: number; height: number }

/** Whether any part of the box lies outside the canvas: the editor warns, it doesn't move it. */
export function isOutside(box: Omit<Box, 'id'> & { rotation?: number }, canvas: Canvas): boolean {
  const angle = (box.rotation ?? 0) * Math.PI / 180
  const w = Math.abs(box.w * Math.cos(angle)) + Math.abs(box.h * Math.sin(angle))
  const h = Math.abs(box.w * Math.sin(angle)) + Math.abs(box.h * Math.cos(angle))
  const x = box.x + (box.w - w) / 2
  const y = box.y + (box.h - h) / 2
  return x < -0.001 || y < -0.001 || x + w > canvas.width + 0.001 || y + h > canvas.height + 0.001
}

/** Keeps at least `visible` px of the box on the canvas, so a layer dragged away can still be grabbed. */
export function clampBox<T extends Omit<Box, 'id'>>(box: T, canvas: Canvas, visible = 40): T {
  const keepX = Math.min(visible, box.w)
  const keepY = Math.min(visible, box.h)
  return {
    ...box,
    x: Math.min(Math.max(box.x, keepX - box.w), canvas.width - keepX),
    y: Math.min(Math.max(box.y, keepY - box.h), canvas.height - keepY),
  }
}

export interface SnapResult {
  x: number
  y: number
  /** Guide lines to draw, in canvas px. */
  guides: { vertical: number[]; horizontal: number[] }
}

/** The nearest target to any of `edges` within `tolerance`, as the offset to add; 0 when none is close. */
function nearest(edges: number[], targets: number[], tolerance: number): { offset: number; guide: number | null } {
  let best: { offset: number; guide: number | null } = { offset: 0, guide: null }
  let distance = tolerance + 1e-9
  for (const edge of edges) {
    for (const target of targets) {
      const gap = Math.abs(target - edge)
      if (gap <= distance) { distance = gap; best = { offset: target - edge, guide: target } }
    }
  }
  return best
}

/**
 * Snaps a moving box's edges and centre to the canvas edges and centre lines, and to the other boxes' edges and
 * centres. `tolerance` is in canvas px (SNAP_SCREEN_PX / display scale).
 */
export function snapBox(box: Omit<Box, 'id'>, canvas: Canvas, others: Omit<Box, 'id'>[], tolerance: number): SnapResult {
  const xs = [0, canvas.width / 2, canvas.width, ...others.flatMap((other) => [other.x, other.x + other.w / 2, other.x + other.w])]
  const ys = [0, canvas.height / 2, canvas.height, ...others.flatMap((other) => [other.y, other.y + other.h / 2, other.y + other.h])]
  const sx = nearest([box.x, box.x + box.w / 2, box.x + box.w], xs, tolerance)
  const sy = nearest([box.y, box.y + box.h / 2, box.y + box.h], ys, tolerance)
  return {
    x: box.x + sx.offset,
    y: box.y + sy.offset,
    guides: { vertical: sx.guide === null ? [] : [sx.guide], horizontal: sy.guide === null ? [] : [sy.guide] },
  }
}

/** Whether a canvas point falls inside a layer's (rotated) box. */
function boxContains(layer: Layer, x: number, y: number): boolean {
  const angle = -(layer.rotation ?? 0) * Math.PI / 180
  const cx = layer.x + layer.w / 2
  const cy = layer.y + layer.h / 2
  const dx = x - cx
  const dy = y - cy
  const localX = dx * Math.cos(angle) - dy * Math.sin(angle) + cx
  const localY = dx * Math.sin(angle) + dy * Math.cos(angle) + cy
  return localX >= layer.x && localX <= layer.x + layer.w && localY >= layer.y && localY <= layer.y + layer.h
}

/** The topmost layer under a canvas point, or null. */
export function hitTest(layers: Layer[], x: number, y: number): string | null {
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = layers[index]
    if (layer.hidden || layer.locked) continue
    if (boxContains(layer, x, y)) return layer.id
  }
  return null
}

/** The topmost visible, unlocked frame under a canvas point (a picture dropped there fills it), or null. */
export function frameAt(layers: Layer[], x: number, y: number): FrameLayer | null {
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = layers[index]
    if (layer.kind !== 'frame' || layer.hidden || layer.locked) continue
    if (boxContains(layer, x, y)) return layer
  }
  return null
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

/**
 * The box after dragging `handle` by (dx, dy) canvas px from `start`. `keepRatio` (images) scales proportionally
 * from the opposite corner or edge; a box never shrinks below LAYER_LIMITS.minBox.
 */
export function resizeBox<T extends Omit<Box, 'id'>>(start: T, handle: Handle, dx: number, dy: number, keepRatio: boolean): T {
  const min = LAYER_LIMITS.minBox
  const west = handle.includes('w')
  const east = handle.includes('e')
  const north = handle.includes('n')
  const south = handle.includes('s')
  let w = start.w + (east ? dx : west ? -dx : 0)
  let h = start.h + (south ? dy : north ? -dy : 0)
  if (keepRatio) {
    const ratio = start.w / start.h
    const horizontal = east || west
    const vertical = north || south
    // A corner follows whichever side moved more; an edge drives the other side.
    const byWidth = horizontal && (!vertical || Math.abs(w / start.w - 1) >= Math.abs(h / start.h - 1))
    const factor = Math.max(byWidth ? w / start.w : h / start.h, min / Math.min(start.w, start.h))
    w = start.w * factor
    h = w / ratio
  } else {
    w = Math.max(min, w)
    h = Math.max(min, h)
  }
  const x = west ? start.x + start.w - w : east ? start.x : start.x + (start.w - w) / 2
  const y = north ? start.y + start.h - h : south ? start.y : start.y + (start.h - h) / 2
  return { ...start, x: west || east || keepRatio ? x : start.x, y: north || south || keepRatio ? y : start.y, w, h }
}

export type Reorder = 'front' | 'back' | 'forward' | 'backward'

/** The doc with one layer moved in the stack. */
export function reorder(doc: LayerDoc, id: string, to: Reorder): LayerDoc {
  const from = doc.layers.findIndex((layer) => layer.id === id)
  if (from < 0) return doc
  const last = doc.layers.length - 1
  const target = to === 'front' ? last : to === 'back' ? 0 : to === 'forward' ? Math.min(last, from + 1) : Math.max(0, from - 1)
  if (target === from) return doc
  const layers = [...doc.layers]
  const [layer] = layers.splice(from, 1)
  layers.splice(target, 0, layer)
  return { ...doc, layers }
}

// ---------- Undo/redo ----------

export interface History { past: LayerDoc[]; present: LayerDoc; future: LayerDoc[] }

export const createHistory = (doc: LayerDoc): History => ({ past: [], present: doc, future: [] })

/** Records a new state; keeps the newest LAYER_LIMITS.history steps. An unchanged doc is not a step. */
export function commit(history: History, doc: LayerDoc): History {
  if (doc === history.present) return history
  return { past: [...history.past, history.present].slice(-LAYER_LIMITS.history), present: doc, future: [] }
}

export function undo(history: History): History {
  const previous = history.past.at(-1)
  if (!previous) return history
  return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] }
}

export function redo(history: History): History {
  const [next, ...future] = history.future
  if (!next) return history
  return { past: [...history.past, history.present], present: next, future }
}

// ---------- Small helpers ----------

/** Same-origin bytes of one of the owner's images, so the export canvas isn't tainted (see the layer-image route). */
export const layerImageUrl = (assetId: string) => `/api/content/layer-image?id=${encodeURIComponent(assetId)}`

/** The localStorage key of an unsaved edit of one slide image. */
export const layerDraftKey = (assetId: string) => `carousely:layers:${assetId}`

/** A short id unique within a doc. */
export const newLayerId = (doc: LayerDoc) => {
  const taken = new Set(doc.layers.map((layer) => layer.id))
  let index = doc.layers.length + 1
  while (taken.has(`l${index}`)) index++
  return `l${index}`
}

/** A doc with no layers over a background of the given size. */
export const emptyDoc = (width: number, height: number): LayerDoc => ({ v: 1, width, height, layers: [] })

/** A new text layer centred on the canvas, a third of its width tall-ish. */
export function newTextLayer(doc: LayerDoc, text: string, font: FontName, color = '#FFFFFF'): TextLayer {
  const size = Math.round(doc.width * 0.06)
  const w = Math.round(doc.width * 0.7)
  const lineHeight = 1.2
  return {
    id: newLayerId(doc), kind: 'text', text, font, size, weight: 700, color, align: 'center', lineHeight,
    x: Math.round((doc.width - w) / 2), y: Math.round(doc.height / 2 - size * lineHeight / 2), w, h: Math.round(size * lineHeight),
  }
}

/** A new image layer of natural size `width`×`height`, fitted to a quarter of the canvas width and centred. */
export function newImageLayer(doc: LayerDoc, assetId: string, role: ImageRole, width: number, height: number): ImageLayer {
  const w = Math.round(Math.min(doc.width * (role === 'logo' ? 0.22 : 0.4), width))
  const h = Math.round((w * height) / Math.max(1, width))
  return { id: newLayerId(doc), kind: 'image', assetId, role, x: Math.round((doc.width - w) / 2), y: Math.round((doc.height - h) / 2), w, h }
}

/** Line kinds whose box is a thin strip; the other lines (curve, zigzag, wave, elbow) need some height to show. */
const FLAT_LINES: ReadonlySet<ShapeKind> = new Set<ShapeKind>(['line', 'arrow', 'doubleArrow'])

export function newShapeLayer(doc: LayerDoc, shape: ShapeKind): ShapeLayer {
  const line = isLineKind(shape)
  const w = Math.round(doc.width * 0.4)
  const h = FLAT_LINES.has(shape) ? 40 : line ? Math.round(doc.height * 0.1) : Math.round(doc.height * 0.2)
  return { id: newLayerId(doc), kind: 'shape', shape, color: '#6558F5', radius: 0,
    strokeColor: '#171827', strokeWidth: line ? 6 : 0,
    x: Math.round((doc.width - w) / 2), y: Math.round((doc.height - h) / 2), w, h }
}

/** The empty frame's placeholder: a light grey that reads as "drop a picture here" on most slides. */
export const FRAME_PLACEHOLDER = '#D9DCE3'

/**
 * A new empty frame centred on the canvas: `aspect` is width / height, the longer side 45% of the canvas width, and
 * `radius` (rects only) a fraction of the shorter side.
 */
export function newFrameLayer(doc: LayerDoc, shape: ClosedShapeKind, aspect = 1, radius = 0): FrameLayer {
  const long = doc.width * 0.45
  const w = Math.round(aspect >= 1 ? long : long * aspect)
  const h = Math.round(aspect >= 1 ? long / aspect : long)
  return { id: newLayerId(doc), kind: 'frame', shape, color: FRAME_PLACEHOLDER, radius: Math.round(Math.min(w, h) * radius),
    strokeColor: '#171827', strokeWidth: 0, x: Math.round((doc.width - w) / 2), y: Math.round((doc.height - h) / 2), w, h }
}

/**
 * The part of a `width`×`height` source a frame shows: its stored crop widened or narrowed about its centre to the
 * frame's aspect (so the picture is never squashed); with none stored, the largest centred region. This is what
 * the design renderer's 'cover' fit shows too.
 */
export function frameCrop(frame: Pick<FrameLayer, 'w' | 'h' | 'crop'>, width: number, height: number): ImageCrop {
  const aspect = (frame.w / Math.max(1, frame.h)) * (height / Math.max(1, width))
  const base = frame.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  let w = base.w
  let h = base.w / aspect
  if (h > base.h) { h = base.h; w = base.h * aspect }
  const cx = base.x + base.w / 2
  const cy = base.y + base.h / 2
  return { x: Math.min(1 - w, Math.max(0, cx - w / 2)), y: Math.min(1 - h, Math.max(0, cy - h / 2)), w, h }
}

/** A frame emptied of its picture, back to the placeholder. */
export function emptyFrame(frame: FrameLayer): FrameLayer {
  const next: FrameLayer = { ...frame }
  delete next.assetId
  delete next.crop
  return next
}

/** The frame holding `assetId`, shown from its centre (any old crop dropped). */
export function fillFrame(frame: FrameLayer, assetId: string): FrameLayer {
  const next: FrameLayer = { ...frame, assetId }
  delete next.crop
  return next
}

const PHOTO_CREDIT = /^(Foto|Photo)(:| via )/

/**
 * A frame's picture replaced, or taken out with null. The credit Boost printed on the old picture (`addBadge`: the
 * words, named after themselves, on a pill named `Latar <words>`) goes with it, or it would name the wrong source.
 * A credit the user rewrote stays.
 */
export function setFramePicture(doc: LayerDoc, id: string, assetId: string | null): LayerDoc {
  const frame = doc.layers.find((layer) => layer.id === id)
  if (frame?.kind !== 'frame') return doc
  const credits = !frame.assetId || frame.assetId === assetId ? [] : doc.layers.filter((layer) => layer.kind === 'text' && PHOTO_CREDIT.test(layer.text)
    && layer.name === layer.text.slice(0, 120)
    && layer.x >= frame.x && layer.x < frame.x + frame.w && layer.y >= frame.y && layer.y < frame.y + frame.h)
    .flatMap((words) => {
      const pill = doc.layers.find((layer) => layer.kind === 'shape' && layer.name === `Latar ${words.name}`.slice(0, 120))
      return pill ? [words, pill] : []
    })
  return { ...doc, layers: doc.layers.filter((layer) => !credits.includes(layer))
    .map((layer) => (layer === frame ? assetId ? fillFrame(frame, assetId) : emptyFrame(frame) : layer)) }
}

/**
 * A see-through gradient over the whole slide (an OVERLAY_PRESETS entry, or any gradient preset): a full-canvas rect
 * with no stroke, named after the preset unless `name` is given. The preset itself is copied, never shared.
 */
export function newOverlayLayer(doc: LayerDoc, preset: GradientPreset, name: string = preset.id): ShapeLayer {
  const gradient = copyGradient(preset.gradient)
  return { id: newLayerId(doc), kind: 'shape', shape: 'rect', name: name.slice(0, 120), color: gradient.stops[0].color,
    gradient, radius: 0, strokeColor: '#000000', strokeWidth: 0, x: 0, y: 0, w: doc.width, h: doc.height }
}

// ---------- Free vector paths ----------

/** The smallest box side a path gets, so a straight horizontal or vertical stroke still has a valid box. */
const PATH_MIN_SIDE = 1

/**
 * Absolute canvas points (what a pen tool collects; handles absolute too) as a path layer's box and fractional
 * points. The box is the drawn extent (curves included); a flat side is widened to 1 px around the line. Returns
 * null when there are fewer than 2 or more than 100 points, or a handle strays beyond the fraction limits.
 */
export function normalizePath(absolute: readonly PathPoint[], closed = false):
  { box: Omit<Box, 'id'>; points: PathPoint[] } | null {
  if (absolute.length < PATH_LIMITS.points.min || absolute.length > PATH_LIMITS.points.max) return null
  const bounds = pathBounds(absolute, closed)
  const w = Math.max(PATH_MIN_SIDE, bounds.w)
  const h = Math.max(PATH_MIN_SIDE, bounds.h)
  const box = { x: bounds.x - (w - bounds.w) / 2, y: bounds.y - (h - bounds.h) / 2, w, h }
  const fraction = (vector: PathVector): PathVector => ({ x: (vector.x - box.x) / box.w, y: (vector.y - box.y) / box.h })
  const points = absolute.map((point) => ({
    ...fraction(point),
    ...(point.in ? { in: fraction(point.in) } : {}),
    ...(point.out ? { out: fraction(point.out) } : {}),
  }))
  return isPathPoints(points) ? { box, points } : null
}

/** A path layer's points and handles in canvas px (rotation not applied), e.g. to draw point handles. */
export function pathPointsAbsolute(layer: Pick<PathLayer, 'x' | 'y' | 'w' | 'h' | 'points'>): PathPoint[] {
  const absolute = (vector: PathVector): PathVector => ({ x: layer.x + vector.x * layer.w, y: layer.y + vector.y * layer.h })
  return layer.points.map((point) => ({
    ...absolute(point),
    ...(point.in ? { in: absolute(point.in) } : {}),
    ...(point.out ? { out: absolute(point.out) } : {}),
  }))
}

/**
 * A new path layer from absolute canvas points, or null when normalizePath refuses them. Closed paths are filled
 * by default; open ones are a stroke.
 */
export function newPathLayer(doc: LayerDoc, absolute: readonly PathPoint[], closed: boolean): PathLayer | null {
  const normal = normalizePath(absolute, closed)
  if (!normal) return null
  return { id: newLayerId(doc), kind: 'path', ...normal.box, points: normal.points, closed, fill: closed,
    color: '#6558F5', strokeColor: '#171827', strokeWidth: closed ? 0 : 6 }
}

export function duplicateLayer(doc: LayerDoc, id: string): { doc: LayerDoc; id: string | null } {
  if (doc.layers.length >= LAYER_LIMITS.layers) return { doc, id: null }
  const source = doc.layers.find((layer) => layer.id === id)
  if (!source) return { doc, id: null }
  const copy = clampBox({ ...source, id: newLayerId(doc), x: source.x + 20, y: source.y + 20, locked: false }, doc)
  delete copy.groupId
  const layers = [...doc.layers]
  layers.splice(layers.indexOf(source) + 1, 0, copy)
  return { doc: { ...doc, layers }, id: copy.id }
}
