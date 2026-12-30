/**
 * What a text or subtitle style can do beyond plain letters on a box: bubbles, shapes, and the word being said.
 * The timing and the steps of the word effects follow CanCut 0.5.2 (MIT, see fx/LICENSE-CANCUT.txt).
 */
import type { TextStyle, WordFx } from '../doc'
import { clamp, type Animated } from './anim'
import { bubbleSize, drawBubble } from './bubble'
import { shaderOf } from './fx/shader'
import { directed, graphemes, isRightToLeft, visualOrder } from './scripts'
import type { Scratch, Sources } from './sources'
import { baselineIn, paintLine, roundedRect, textWidth, type Face, type Paint, type TextBlock } from './text'

/** The word being said, and how far into it the voice is, 0 to 1. */
export interface Say { index: number; part: number }

const POP_STEPS = [1.04, 1.18, 1.22, 1.16, 1.12]
const MARK_STEPS = [0.86, 0.96, 1.03, 1, 1]

/** Which word is on when nobody timed them: a long word takes longer. `progress` goes 0 to 1 over the text. */
export function sayAt(words: readonly string[], progress: number): Say {
  const weights = words.map((word) => graphemes(word).length + 2)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let from = 0
  for (let index = 0; index < words.length; index++) {
    const part = weights[index] / total
    if (progress < from + part) return { index, part: clamp((progress - from) / part, 0, 1) }
    from += part
  }
  return { index: words.length - 1, part: 1 }
}

/** What of `say` can be seen, so a picture is only drawn again when that changes. */
export function sayStep(fx: WordFx, say: Say, word: string): string {
  const step = fx === 'sing' ? Math.ceil(graphemes(word).length * say.part) : fx === 'grow' || fx === 'single' || fx === 'mark' ? Math.min(4, Math.floor(say.part * 12)) : 0
  return `${say.index}:${step}`
}

/** Dark or white, whichever reads on a `#rrggbb` fill. */
export function inkOn(fill: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(fill.slice(at, at + 2), 16))
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#141414' : '#FFFFFF'
}

const nearlyWhite = (color: string) => `#${[1, 3, 5].map((at) => Math.round(255 - (255 - parseInt(color.slice(at, at + 2), 16)) / 6).toString(16).padStart(2, '0')).join('')}`

/** A line of words, each with the place it has in the whole text. */
export interface WordRow { x: number; rtl: boolean; words: { index: number; text: string; width: number }[] }

/** The words of a wrapped text. After `applyFace`. */
export function wordRows(ctx: CanvasRenderingContext2D, face: Face, block: TextBlock): WordRow[] {
  let index = 0
  return block.lines.map((line) => ({
    x: line.x, rtl: line.rtl,
    words: line.text.split(' ').filter(Boolean).map((text) => ({ index: index++, text, width: textWidth(ctx, face, text) })),
  }))
}

/** The words with the effect of the one being said. After `applyFace`; the block's top left corner is the origin. */
export function paintWords(ctx: CanvasRenderingContext2D, rows: readonly WordRow[], face: Face, block: Pick<TextBlock, 'width' | 'height' | 'lineHeightPx'>, base: Paint, word: { fx: WordFx; color: string } | null, say: Say): void {
  const em = face.size
  const space = textWidth(ctx, face, ' ')
  const fx = word?.fx
  const color = word?.color ?? base.color
  const step = Math.min(4, Math.floor(say.part * 12))
  rows.forEach((row, i) => {
    let left = row.x
    const own = baselineIn(i * block.lineHeightPx, block.lineHeightPx, em)
    for (const piece of visualOrder(row.words, row.rtl)) {
      const here = piece.index === say.index
      const alone = fx === 'single'
      const x = alone ? (block.width - piece.width) / 2 : left
      const baseline = alone ? baselineIn((block.height - block.lineHeightPx) / 2, block.lineHeightPx, em) : own
      left += piece.width + space
      if ((alone && !here) || (fx === 'reveal' && piece.index > say.index)) continue
      const rtl = isRightToLeft(piece.text)
      const put = (paint: Paint) => paintLine(ctx, face, directed(piece.text, rtl), x, baseline, paint)
      const lit: Paint = { ...base, color, gradient: undefined }

      if (fx === 'mark' && here) {
        const grow = MARK_STEPS[step]
        ctx.fillStyle = color
        const half = (piece.width / 2 + em * 0.12) * grow
        roundedRect(ctx, x + piece.width / 2 - half, baseline - em * (0.34 + 0.5 * grow), half * 2, em * grow, em * 0.13)
        ctx.fill()
        put({ ...base, color: inkOn(color), gradient: undefined, stroke: 0, shadow: false })
      } else if (fx === 'underline' && here) {
        put(base)
        ctx.fillStyle = color
        roundedRect(ctx, x + em * 0.02, baseline + em * 0.13, piece.width - em * 0.04, em * 0.08, em * 0.035)
        ctx.fill()
      } else if ((fx === 'grow' || alone) && here) {
        ctx.save()
        const [cx, cy] = [x + piece.width / 2, baseline - em * 0.35]
        ctx.translate(cx, cy)
        // A word alone was measured at its size: it ends there, not above it.
        const grow = POP_STEPS[step] / (alone ? POP_STEPS[4] : 1)
        ctx.scale(grow, grow)
        ctx.translate(-cx, -cy)
        put(lit)
        ctx.restore()
      } else if (fx === 'sing' && piece.index <= say.index) {
        const chars = graphemes(piece.text)
        const sung = here ? Math.ceil(chars.length * say.part) : chars.length
        const width = sung >= chars.length ? piece.width + em : textWidth(ctx, face, chars.slice(0, sung).join(''))
        put(base)
        ctx.save()
        ctx.beginPath()
        // The sung letters over the others, up to the last one sung; an outline or slant may reach past the ends.
        if (rtl) ctx.rect(x + piece.width - width, baseline - em * 2, width + em, em * 3)
        else ctx.rect(x - em, baseline - em * 2, width + em, em * 3)
        ctx.clip()
        put({ ...lit, shadow: false, glow: undefined })
        ctx.restore()
      } else if (fx === 'shine' && here) {
        put({ ...lit, color: nearlyWhite(color), glow: color, stroke: 0, shadow: false })
      } else if (fx === 'dim' && !here) {
        ctx.save()
        ctx.globalAlpha *= 0.42
        put(base)
        ctx.restore()
      } else {
        put((fx === 'color' || fx === 'reveal' || fx === 'dim') && here ? lit : base)
      }
    }
  })
}

/** How far the letters `left` to `right` reach with their bubble around them, from the middle of the letters. */
export function bubbleReach(style: TextStyle, width: number, height: number, em: number): { x: number; up: number; down: number } | null {
  if (!style.box?.shape) return null
  const { a, b, foot } = bubbleSize(style.box.shape, width, height, em)
  return { x: a, up: b, down: b + foot }
}

/** The bubble behind letters whose middle is at `cx`, `cy`. */
export function paintBubble(ctx: CanvasRenderingContext2D, style: TextStyle, cx: number, cy: number, width: number, height: number, em: number): void {
  if (!style.box?.shape) return
  ctx.save()
  ctx.globalAlpha *= style.box.opacity
  ctx.translate(cx, cy)
  drawBubble(ctx, style.box.shape, width, height, em, style.box.color, style.stroke?.color ?? null)
  ctx.restore()
}

/**
 * Puts a finished drawing where its animation has it. `res` is its pixels per pixel of the video, `ax`, `ay` the point
 * of the drawing the animation turns around, `ink` what a wipe runs along, both in pixels of the video.
 */
export function placeDrawing(ctx: CanvasRenderingContext2D, sources: Sources, key: string, drawing: Scratch, state: Animated, seconds: number, at: { res: number; ax: number; ay: number; ink: readonly [number, number] }, W: number, H: number): void {
  const { res } = at
  ctx.save()
  ctx.globalAlpha *= clamp(state.opacity, 0, 1)
  ctx.translate(state.x * W, state.y * H)
  ctx.rotate((state.rotation * Math.PI) / 180)
  ctx.scale(state.scale / res, state.scale / res)
  if (state.wipe) {
    const [from, to] = at.ink
    ctx.beginPath()
    ctx.rect((from + (to - from) * state.wipe[0] - at.ax) * res, -at.ay * res, (to - from) * (state.wipe[1] - state.wipe[0]) * res, drawing.height)
    ctx.clip()
  }
  const shaded = passing(state).length ? sources.shade(key, drawing, shaderOf({}, drawing.width, drawing.height, H * res, seconds, passing(state))) : null
  if (shaded) ctx.drawImage(shaded, -at.ax * res, -at.ay * res, drawing.width, drawing.height)
  else ctx.drawImage(drawing.canvas, -at.ax * res, -at.ay * res)
  ctx.restore()
}

/** The effects of a way in or out, for the shader. */
export const passing = (state: Animated) => [
  ...(state.blur ? [{ kind: 'blur' as const, amount: state.blur, speed: 1 }] : []),
  ...(state.glitch ? [{ kind: 'glitch' as const, amount: state.glitch, speed: 2 }] : []),
]
