/**
 * A template page as an editable Buat slide: its elements become slide layers drawn over a background image of the
 * page's own fill. Pure: text measurement comes in as `piecesOf` (design-canvas `textPieces` in the browser).
 */
import { colorHex, type Color, type DesignPage, type Paint, type ShapeNode, type TextNode } from './design-doc'
import type { TextPiece } from './design-canvas'
import { GRADIENT_LIMITS, type Gradient } from './gradients'
import {
  isFontName, LAYER_LIMITS, TEXT_WEIGHTS, type FrameLayer, type ImageLayer, type Layer, type LayerDoc, type PathLayer, type ShapeLayer, type TextLayer, type TextWeight,
} from './layer-doc'
import { copyPathPoints, isLineKind, isShapeKind } from './shape-paths'
import { isCutout } from './template-photos'

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const opacityOf = (value: number) => clamp(value, LAYER_LIMITS.opacity.min, LAYER_LIMITS.opacity.max)
const nearestWeight = (weight: number): TextWeight =>
  TEXT_WEIGHTS.reduce((best, next) => Math.abs(next - weight) < Math.abs(best - weight) ? next : best)
const hex = (color: Color) => colorHex(color).toUpperCase()

/** A design gradient in slide-layer terms: CSS angle (0 = up) and at most ten stops. */
function layerGradient(paint: Extract<Paint, { type: 'gradient' }>): Gradient {
  const stops = paint.stops.length <= GRADIENT_LIMITS.stops.max ? paint.stops
    : Array.from({ length: GRADIENT_LIMITS.stops.max }, (_, n) => paint.stops[Math.round(n * (paint.stops.length - 1) / (GRADIENT_LIMITS.stops.max - 1))])
  return { kind: paint.kind, angle: (((paint.angle + 90) % 360) + 360) % 360,
    stops: stops.map(stop => ({ offset: stop.offset, color: hex(stop.color), alpha: stop.color.srgb.a })) }
}

/** A fill as a colour plus, when it isn't one opaque colour, a gradient (a see-through colour is a flat one). */
function layerFill(paint: Paint): { color: string; gradient?: Gradient } {
  if (paint.type === 'solid') {
    const color = hex(paint.color)
    const alpha = paint.color.srgb.a
    return alpha >= 1 ? { color } : { color, gradient: { kind: 'linear', angle: 180, stops: [{ offset: 0, color, alpha }, { offset: 1, color, alpha }] } }
  }
  if (paint.type === 'gradient') return { color: hex(paint.stops[0].color), gradient: layerGradient(paint) }
  return { color: '#000000', gradient: { kind: 'linear', angle: 180, stops: [{ offset: 0, color: '#000000', alpha: 0 }, { offset: 1, color: '#000000', alpha: 0 }] } }
}

function box(node: ShapeNode | TextNode, page: DesignPage, id: string, x = 0, y = 0, w?: number, h?: number) {
  const width = clamp(w ?? node.size.width * node.transform.scaleX, 1, page.width * 4)
  const height = clamp(h ?? node.size.height * node.transform.scaleY, 1, page.height * 4)
  return {
    id, x: clamp(node.transform.x + x, -width, page.width), y: clamp(node.transform.y + y, -height, page.height), w: width, h: height,
    ...(node.name ? { name: node.name.slice(0, 120) } : {}),
    ...(node.transform.rotation ? { rotation: node.transform.rotation } : {}),
    ...(node.locked ? { locked: true } : {}), ...(node.hidden ? { hidden: true } : {}),
  }
}

function textLayers(node: TextNode, page: DesignPage, pieces: TextPiece[]): TextLayer[] {
  return pieces.map((piece, index) => {
    const { style } = piece
    if (!isFontName(style.fontFamily) || style.fill.type === 'image') throw new Error('template_text_unsupported')
    const solid = style.fill.type === 'solid' ? style.fill.color.srgb.a : 1
    // A see-through text colour becomes the layer's opacity, which text has (a flat gradient would do too, at more cost).
    const fill = style.fill.type === 'solid' ? { color: hex(style.fill.color) } : layerFill(style.fill)
    const opacity = opacityOf(node.opacity * solid)
    const spacing = LAYER_LIMITS.letterSpacing
    const letterSpacing = clamp((style.letterSpacing ?? 0) / 100, spacing.min, spacing.max)
    const field = index === 0 ? node.data?.carousely?.field : undefined
    return {
      ...box(node, page, index === 0 ? node.id : `${node.id}-${index}`, piece.x, piece.y, piece.w, piece.h),
      kind: 'text', text: piece.text.slice(0, LAYER_LIMITS.text), font: style.fontFamily,
      size: clamp(Math.round(style.fontSize * 10) / 10, LAYER_LIMITS.size.min, LAYER_LIMITS.size.max),
      weight: nearestWeight(style.axes.wght), align: piece.align,
      lineHeight: clamp(piece.lineHeight, LAYER_LIMITS.lineHeight.min, LAYER_LIMITS.lineHeight.max), ...fill,
      ...(style.fontStyle === 'Italic' ? { italic: true } : {}), ...(style.underline ? { underline: true } : {}),
      ...(style.case === 'upper' ? { uppercase: true } : {}), ...(letterSpacing ? { letterSpacing } : {}),
      ...(opacity < 1 ? { opacity } : {}), ...(field?.kind === 'text' ? { field } : {}),
      ...(node.effects?.length ? { effects: structuredClone(node.effects) } : {}),
    }
  })
}

function shapeLayer(node: ShapeNode, page: DesignPage, photo: string | undefined): ShapeLayer | FrameLayer | PathLayer {
  if (node.kind !== 'path' && !isShapeKind(node.kind)) throw new Error('template_shape_unsupported')
  const stroke = { strokeColor: node.stroke ? hex(node.stroke.color) : '#000000', strokeWidth: clamp(node.stroke?.width ?? 0, 0, 100) }
  const radius = clamp(node.cornerRadius, 0, 1000)
  const common = { ...box(node, page, node.id), ...stroke,
    ...(node.opacity < 1 ? { opacity: opacityOf(node.opacity) } : {}),
    ...(node.effects?.length ? { effects: structuredClone(node.effects) } : {}) }
  if (node.kind === 'path') {
    if (!node.path) throw new Error('template_shape_unsupported')
    return { ...common, kind: 'path', points: copyPathPoints(node.path.points), closed: node.path.closed, fill: node.path.closed && node.fill.type !== 'none',
      ...layerFill(node.fill), ...(node.stroke?.dash ? { dash: node.stroke.dash } : {}) }
  }
  if (node.data?.carousely?.role === 'photo' && !isLineKind(node.kind)) {
    const placeholder = node.fill.type === 'solid' ? hex(node.fill.color) : node.fill.type === 'gradient' ? hex(node.fill.stops[0].color) : '#D9DCE3'
    return { ...common, radius, kind: 'frame', shape: node.kind, color: placeholder, ...(photo ? { assetId: photo } : {}) }
  }
  return { ...common, radius, kind: 'shape', shape: node.kind, ...(isLineKind(node.kind) ? { color: stroke.strokeColor } : layerFill(node.fill)),
    ...(node.stroke?.dash ? { dash: node.stroke.dash } : {}) }
}

/** A cutout (a person or object without a background) is an ordinary picture, not a frame; without one it draws nothing. */
function cutoutLayer(node: ShapeNode, page: DesignPage, picture: string | undefined): ImageLayer[] {
  if (!picture) return []
  return [{ ...box(node, page, node.id), kind: 'image', assetId: picture, role: 'upload',
    ...(node.opacity < 1 ? { opacity: opacityOf(node.opacity) } : {}),
    ...(node.effects?.length ? { effects: structuredClone(node.effects) } : {}) }]
}

/**
 * The layers of `page`, back to front, for a slide whose background image is the page fill. `photoOf` names the
 * picture for a photo slot (absent leaves an empty frame) or a cutout (absent leaves it out). Throws on what a slide
 * can't hold (groups, image nodes, more than the layer limit).
 */
export function templatePageLayers(page: DesignPage, piecesOf: (node: TextNode) => TextPiece[], photoOf: (nodeId: string) => string | undefined): LayerDoc {
  const layers: Layer[] = page.children.flatMap((node): Layer[] => {
    if (node.type === 'text') return textLayers(node, page, piecesOf(node))
    if (node.type === 'shape') return isCutout(node) ? cutoutLayer(node, page, photoOf(node.id)) : [shapeLayer(node, page, photoOf(node.id))]
    throw new Error('template_node_unsupported')
  })
  if (layers.length > LAYER_LIMITS.layers) throw new Error('template_too_many_layers')
  return { v: 1, width: page.width, height: page.height, layers }
}

/** The page with its elements removed: what the slide's background image shows. */
export const pageBackground = (page: DesignPage): DesignPage => ({ ...page, children: [] })

/**
 * A slide's words for Ganti template: its text layers grouped back into the boxes they were drawn from (a box's
 * pieces share its id, then "-1", "-2"…), biggest text first, each with that box's id. Handles are left out: the new
 * page puts the owner's in.
 */
export function slideTextBlocks(doc: LayerDoc): { id: string; text: string }[] {
  const blocks = new Map<string, { size: number; y: number; pieces: { x: number; y: number; text: string }[] }>()
  for (const layer of doc.layers) {
    if (layer.kind !== 'text' || layer.hidden || !layer.text.trim() || layer.text.trim().startsWith('@')) continue
    const id = layer.id.replace(/-\d{1,2}$/, '')
    const block = blocks.get(id) ?? { size: layer.size, y: layer.y, pieces: [] }
    block.size = Math.max(block.size, layer.size)
    block.y = Math.min(block.y, layer.y)
    block.pieces.push({ x: layer.x, y: layer.y, text: layer.text })
    blocks.set(id, block)
  }
  return [...blocks.entries()]
    .sort(([, a], [, b]) => b.size - a.size || a.y - b.y)
    .map(([id, block]) => ({ id, text: block.pieces.sort((a, b) => a.y - b.y || a.x - b.x).map((piece) => piece.text.trim()).join(' ').replace(/\s+/g, ' ').trim() }))
}
