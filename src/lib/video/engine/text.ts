/**
 * Text drawing shared by text items and captions. Lines are placed by the font size, never by the font's own
 * metrics, so the browser and the server set them at the same height. Italic is a skew for the same reason.
 */
import { googleFontOf } from '../../google-fonts'
import { textUnit, type TextStyle } from '../doc'
import { EMOJI_FAMILY, graphemes, isRightToLeft, joinsLetters, pictureRuns, scriptNeeds, withFallbacks, type Run } from './scripts'
import { bubbleSize } from './bubble'
import { boxShown, isSoft, keepsOneLine } from './soft'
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
  /** For the signs asked for as pictures (`pictureRuns`). */
  pictureFont: string
  size: number
  spacing: number
}

/** The style's font for `text`, with the fallbacks its emoji and other writing systems need. */
export function faceOf(style: TextStyle, sizePx: number, sources: Pick<Sources, 'fontFamily'>, text: string): Face {
  const { name, weight } = resolveFont(style.font, style.weight)
  const family = withFallbacks(sources.fontFamily(name), scriptNeeds(text).families)
  return {
    font: `${weight} ${sizePx}px ${family}`,
    pictureFont: `${weight} ${sizePx}px '${EMOJI_FAMILY}', ${family}`,
    size: sizePx,
    spacing: joinsLetters(text) ? 0 : style.letterSpacing * sizePx,
  }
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
  const runs = pictureRuns(text)
  const measured = runs ? runs.reduce((sum, run) => sum + runWidth(ctx, face, run), 0) : ctx.measureText(text).width
  return nativeSpacing(ctx) || !face.spacing ? measured : measured + face.spacing * graphemes(text).length
}

function runWidth(ctx: CanvasRenderingContext2D, face: Face, run: Run): number {
  if (run.picture) ctx.font = face.pictureFont
  const { width } = ctx.measureText(run.text)
  if (run.picture) ctx.font = face.font
  return width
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
  /** The colour the letters end in at the bottom. */
  gradient?: string
  /** A light in this colour around them. */
  glow?: string
}

/** One line at its left edge and baseline. */
export function paintLine(ctx: CanvasRenderingContext2D, face: Face, text: string, x: number, baseline: number, paint: Paint): void {
  ctx.save()
  ctx.translate(x, baseline)
  if (paint.italic) ctx.transform(1, 0, SHEAR, 1, 0, 0)
  const runs = pictureRuns(text)
  const glyphs = (draw: (part: string, at: number) => void) => {
    if (!nativeSpacing(ctx) && face.spacing) {
      let at = 0
      for (const char of graphemes(text)) {
        const run = pictureRuns(char)?.[0] ?? { text: char, picture: false }
        if (run.picture) ctx.font = face.pictureFont
        draw(char, at)
        ctx.font = face.font
        at += runWidth(ctx, face, run) + face.spacing
      }
      return
    }
    if (!runs) return draw(text, 0)
    // A line marked as right to left is put down from its right end.
    const leftwards = text.startsWith('\u200F')
    let at = leftwards ? runs.reduce((sum, run) => sum + runWidth(ctx, face, run), 0) : 0
    for (const run of runs) {
      const width = runWidth(ctx, face, run)
      if (leftwards) at -= width
      if (run.picture) ctx.font = face.pictureFont
      draw(leftwards ? `\u200F${run.text.replaceAll('\u200F', '')}\u200F` : run.text, at)
      ctx.font = face.font
      if (!leftwards) at += width
    }
  }
  if (paint.glow) {
    // Twice, so the light is strong next to the letters.
    ctx.save()
    ctx.shadowColor = ctx.strokeStyle = paint.glow
    ctx.shadowBlur = face.size * 0.2 * paint.scale
    ctx.lineWidth = paint.stroke * 2 + face.size * 0.05
    ctx.lineJoin = 'round'
    for (let i = 0; i < 2; i++) glyphs((char, at) => ctx.strokeText(char, at, 0))
    ctx.restore()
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
  if (paint.gradient) {
    const down = ctx.createLinearGradient(0, -face.size * 0.79, 0, face.size * 0.02)
    down.addColorStop(0, paint.color)
    down.addColorStop(1, paint.gradient)
    ctx.fillStyle = down
  }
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
  /** `rtl`: the paragraph reads from right to left, so paint the line `directed`. */
  lines: { text: string; rtl: boolean; x: number; width: number }[]
  width: number
  height: number
  lineHeightPx: number
}

/** How a credit on the picture begins, in either language. See `keepsOneLine`. */
export const CREDIT_LINE = /^(Ilustrasi\b|Illustration\b|AI illustration\b|Foto: |Video: |Photo: )/
/** The letters of a long credit get this small before the maker's name is cut, and no smaller than the second. */
const CREDIT_SNUG = 0.92
const CREDIT_LEAST = 0.7
const NAME_KEPT = 6

/**
 * A credit too long for its line, on one all the same: a little smaller, then the maker's name cut with "…". The
 * licence stays. The project keeps the whole text, and the clip and the caption the whole name.
 */
function oneLine(fits: (text: string, scale: number) => boolean, text: string): { text: string; scale: number } {
  for (const scale of [1, 0.96, CREDIT_SNUG]) if (fits(text, scale)) return { text, scale }
  const [, head, maker, licence = ''] = /^(.*?: )(.+?)( \/ [^/]+)?$/.exec(text) ?? []
  if (maker) {
    const chars = graphemes(maker)
    const cut = (kept: number) => (kept < chars.length ? `${head}${chars.slice(0, kept).join('').trimEnd()}…${licence}` : text)
    for (let kept = chars.length - 1; kept >= NAME_KEPT; kept--) if (fits(cut(kept), CREDIT_SNUG)) return { text: cut(kept), scale: CREDIT_SNUG }
    for (let scale = CREDIT_SNUG - 0.02; scale >= CREDIT_LEAST; scale -= 0.02) if (fits(cut(NAME_KEPT), scale)) return { text: cut(NAME_KEPT), scale }
  }
  const chars = graphemes(text)
  let kept = chars.length - 1
  while (kept > 1 && !fits(`${chars.slice(0, kept).join('')}…`, CREDIT_LEAST)) kept--
  return { text: `${chars.slice(0, kept).join('').trimEnd()}…`, scale: CREDIT_LEAST }
}

/** A text item as it is set in a `W` by `H` frame: the same for drawing it and for finding where it reaches. */
export function setText(ctx: CanvasRenderingContext2D, item: { text: string; width: number; style: TextStyle; icon?: string }, fonts: Pick<Sources, 'fontFamily'>, W: number, H: number) {
  const { style } = item
  const full = style.size * textUnit(W, H)
  const maxWidth = item.width * W
  let { text } = item
  if (item.icon) {
    const x = style.align === 'left' ? 0 : style.align === 'right' ? maxWidth - full : (maxWidth - full) / 2
    return { text, size: full, face: faceOf(style, full, fonts, ''), block: { lines: [{ text: '', rtl: false, x, width: full }], width: maxWidth, height: full, lineHeightPx: full } }
  }
  let size = full
  if (keepsOneLine(style) && CREDIT_LINE.test(text) && !text.includes('\n')) {
    ctx.save()
    const line = oneLine((candidate, scale) => {
      const face = faceOf(style, full * scale, fonts, candidate)
      applyFace(ctx, face)
      return textWidth(ctx, face, textCase(style, candidate)) <= maxWidth
    }, text)
    ctx.restore()
    text = line.text
    size = full * line.scale
  }
  const face = faceOf(style, size, fonts, text)
  return { text, size, face, block: layoutBlock(ctx, face, style, text, maxWidth) }
}

/** How far a text item's letters or box reach, in pixels of a `W` by `H` frame, before its scale. */
export function inkOf(ctx: CanvasRenderingContext2D, item: { text: string; width: number; style: TextStyle; icon?: string }, fonts: Pick<Sources, 'fontFamily'>, W: number, H: number) {
  const { style } = item
  const unit = textUnit(W, H)
  const { size, block } = setText(ctx, item, fonts, W, H)
  const filled = block.lines.filter((line) => line.width > 0)
  const left = filled.length ? Math.min(...filled.map((line) => line.x)) : 0
  const right = filled.length ? Math.max(...filled.map((line) => line.x + line.width)) : block.width
  const stroke = style.stroke ? style.stroke.width * unit : 0
  // A text on a box reaches as far as its box; a bare one, or one on a soft shade, gets a little air around the letters.
  if (style.box?.shape) {
    // The tail hangs below, but the item is picked and placed by the bubble's body.
    const { a, b } = bubbleSize(style.box.shape, right - left, block.height, size)
    return { block, left, right, width: a * 2, height: b * 2 }
  }
  const boxed = boxShown(style.box) && !isSoft(style.box)
  const padX = boxed ? size * 0.35 : size * (style.italic ? 0.2 : 0.08) + stroke
  const padY = boxed ? size * 0.18 : size * 0.06 + stroke
  return { block, left, right, width: right - left + padX * 2, height: block.height + padY * 2 }
}

/**
 * Greedy word wrap of one paragraph, as `wrapText` of the photo editor does it, except that a word wider than the box
 * is split between characters as a reader sees them, never inside an emoji or a letter and its marks.
 */
export function wrapParagraph(measure: (text: string) => number, paragraph: string, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of paragraph.split(/[ \t]+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word
    if (measure(candidate) <= maxWidth) { line = candidate; continue }
    if (line) lines.push(line)
    if (measure(word) <= maxWidth) { line = word; continue }
    const pieces = breakWord(measure, word, maxWidth)
    lines.push(...pieces.slice(0, -1))
    line = pieces[pieces.length - 1]
  }
  lines.push(line)
  return lines
}

/** Punctuation that never starts a line in Japanese, Chinese and Korean; it hangs past the edge instead. */
const NOT_FIRST = /^[、。，．！？：；）」』】〉》]/

/** A word in pieces that each fit `maxWidth`, or hold one character. */
export function breakWord(measure: (text: string) => number, word: string, maxWidth: number): string[] {
  const pieces: string[] = []
  let piece = ''
  for (const char of graphemes(word)) {
    if (piece && !NOT_FIRST.test(char) && measure(piece + char) > maxWidth) { pieces.push(piece); piece = '' }
    piece += char
  }
  pieces.push(piece)
  return pieces
}

/** Where the lines of `text` go in a box `maxWidth` wide. `ctx` is only used to measure. */
export function layoutBlock(ctx: CanvasRenderingContext2D, face: Face, style: TextStyle, text: string, maxWidth: number): TextBlock {
  ctx.save()
  applyFace(ctx, face)
  const lines = textCase(style, text).split('\n').flatMap((paragraph) => {
    const rtl = isRightToLeft(paragraph)
    return wrapParagraph((value) => textWidth(ctx, face, value), paragraph, maxWidth).map((line) => {
      const width = textWidth(ctx, face, line)
      const x = style.align === 'left' ? 0 : style.align === 'right' ? maxWidth - width : (maxWidth - width) / 2
      return { text: line, rtl, x, width }
    })
  })
  ctx.restore()
  const lineHeightPx = face.size * style.lineHeight
  return { lines, width: maxWidth, height: lines.length * lineHeightPx, lineHeightPx }
}
