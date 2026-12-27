/**
 * Text drawing shared by text items and captions. Lines are placed by the font size, never by the font's own
 * metrics, so the browser and the server set them at the same height. Italic is a skew for the same reason.
 */
import { googleFontOf } from '../../google-fonts'
import { wrapText } from '../../layer-doc'
import { textUnit, type TextStyle } from '../doc'
import type { Sources } from './sources'

export const FALLBACK_FONT = 'Plus Jakarta Sans'
const SHEAR = -0.2

/** The catalogue font and the nearest weight it really has: what both sides load and draw. */
export function resolveFont(name: string, weight: number): { name: string; weight: number } {
  const font = googleFontOf(name) ?? googleFontOf(FALLBACK_FONT)!
  const nearest = font.weights.reduce((best, value) => (Math.abs(value - weight) < Math.abs(best - weight) ? value : best))
  return { name: font.name, weight: nearest }
}

export interface Face {
  font: string
  size: number
  spacing: number
}

export function faceOf(style: TextStyle, sizePx: number, sources: Pick<Sources, 'fontFamily'>): Face {
  const { name, weight } = resolveFont(style.font, style.weight)
  return { font: `${weight} ${sizePx}px ${sources.fontFamily(name)}`, size: sizePx, spacing: style.letterSpacing * sizePx }
}

const nativeSpacing = (ctx: CanvasRenderingContext2D) => 'letterSpacing' in ctx

export function applyFace(ctx: CanvasRenderingContext2D, face: Face): void {
  ctx.font = face.font
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  // Left on 'auto', Chrome skips kerning the server applies (", t" is 3 px wider at 1080), so lines sit apart.
  ctx.fontKerning = 'normal'
  if (nativeSpacing(ctx)) ctx.letterSpacing = `${face.spacing}px`
}

/** After `applyFace`. */
export function textWidth(ctx: CanvasRenderingContext2D, face: Face, text: string): number {
  const measured = ctx.measureText(text).width
  return nativeSpacing(ctx) || !face.spacing ? measured : measured + face.spacing * Array.from(text).length
}

export const textCase = (style: Pick<TextStyle, 'uppercase'>, text: string) => (style.uppercase ? text.toLocaleUpperCase('id-ID') : text)

export interface Paint {
  color: string
  /** Outline width in px, 0 for none. */
  stroke: number
  strokeColor: string
  shadow: boolean
  italic: boolean
  /** Canvas pixels per unit, for the shadow, which the transform doesn't reach. */
  scale: number
}

/** One line at its left edge and baseline. */
export function paintLine(ctx: CanvasRenderingContext2D, face: Face, text: string, x: number, baseline: number, paint: Paint): void {
  ctx.save()
  ctx.translate(x, baseline)
  if (paint.italic) ctx.transform(1, 0, SHEAR, 1, 0, 0)
  const glyphs = (draw: (char: string, at: number) => void) => {
    if (nativeSpacing(ctx) || !face.spacing) return draw(text, 0)
    let at = 0
    for (const char of Array.from(text)) {
      draw(char, at)
      at += ctx.measureText(char).width + face.spacing
    }
  }
  if (paint.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = face.size * 0.16 * paint.scale
    ctx.shadowOffsetY = face.size * 0.06 * paint.scale
  }
  if (paint.stroke > 0) {
    ctx.lineWidth = paint.stroke * 2
    ctx.lineJoin = 'round'
    ctx.strokeStyle = paint.strokeColor
    glyphs((char, at) => ctx.strokeText(char, at, 0))
    // The outline already casts the shadow.
    ctx.shadowColor = 'transparent'
  }
  ctx.fillStyle = paint.color
  glyphs((char, at) => ctx.fillText(char, at, 0))
  ctx.restore()
}

export const baselineIn = (lineTop: number, lineHeightPx: number, size: number) => lineTop + lineHeightPx / 2 + size * 0.35

export function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

export interface TextBlock {
  lines: { text: string; x: number; width: number }[]
  width: number
  height: number
  lineHeightPx: number
}

/** How far a text item's letters or box reach, in pixels of a `W` by `H` frame, before its scale. */
export function inkOf(ctx: CanvasRenderingContext2D, item: { text: string; width: number; style: TextStyle }, fonts: Pick<Sources, 'fontFamily'>, W: number, H: number) {
  const { style } = item
  const unit = textUnit(W, H)
  const size = style.size * unit
  const block = layoutBlock(ctx, faceOf(style, size, fonts), style, item.text, item.width * W)
  const filled = block.lines.filter((line) => line.width > 0)
  const left = filled.length ? Math.min(...filled.map((line) => line.x)) : 0
  const right = filled.length ? Math.max(...filled.map((line) => line.x + line.width)) : block.width
  const stroke = style.stroke ? style.stroke.width * unit : 0
  // A text on a box reaches as far as its box; a bare one gets a little air around the letters.
  const padX = style.box ? size * 0.35 : size * (style.italic ? 0.2 : 0.08) + stroke
  const padY = style.box ? size * 0.18 : size * 0.06 + stroke
  return { block, left, right, width: right - left + padX * 2, height: block.height + padY * 2 }
}

/** Where the lines of `text` go in a box `maxWidth` wide. `ctx` is only used to measure. */
export function layoutBlock(ctx: CanvasRenderingContext2D, face: Face, style: TextStyle, text: string, maxWidth: number): TextBlock {
  ctx.save()
  applyFace(ctx, face)
  const lines = wrapText((value) => textWidth(ctx, face, value), textCase(style, text), maxWidth).map((line) => {
    const width = textWidth(ctx, face, line)
    const x = style.align === 'left' ? 0 : style.align === 'right' ? maxWidth - width : (maxWidth - width) / 2
    return { text: line, x, width }
  })
  ctx.restore()
  const lineHeightPx = face.size * style.lineHeight
  return { lines, width: maxWidth, height: lines.length * lineHeightPx, lineHeightPx }
}
