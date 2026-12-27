/** Word-by-word subtitles in five styles. Words are drawn as cached sprites, so a moving one costs one drawImage. */
import { textUnit, type CaptionWord, type Captions } from '../doc'
import { clamp, ease } from './anim'
import { directed, isRightToLeft, visualOrder } from './scripts'
import { isSoft } from './soft'
import type { Sources } from './sources'
import { baselineIn, breakWord, faceOf, paintLine, roundedRect, textCase, textWidth, applyFace, type Face, type Paint } from './text'

const HOLD_MS = 250
const GAP_MS = 700
const POP_MS = 160
/** A word too wide for a line shrinks its page down to this to stay whole; a longer one is broken. */
const SHRINK = 0.7

/** Which way the track reads as a whole, so one Arabic phrase doesn't turn its page around. */
function mostlyRightToLeft(words: readonly CaptionWord[]): boolean {
  const lettered = words.filter((word) => /\p{L}/u.test(word.text))
  return lettered.filter((word) => isRightToLeft(word.text)).length * 2 > lettered.length
}

export interface CaptionPage {
  words: CaptionWord[]
  startMs: number
  /** Until when it stays on screen. */
  endMs: number
}

/** Words shown together: at most `perView`, never across a sentence end or a pause. */
export function captionPages(words: readonly CaptionWord[], perView: number): CaptionPage[] {
  const sorted = [...words].filter((word) => word.text.trim()).sort((a, b) => a.startMs - b.startMs)
  const groups: CaptionWord[][] = []
  let group: CaptionWord[] = []
  sorted.forEach((word, i) => {
    group.push(word)
    const next = sorted[i + 1]
    if (group.length >= Math.max(1, perView) || /[.!?…]["')\]]?$/.test(word.text) || !next || next.startMs - word.endMs > GAP_MS) {
      groups.push(group)
      group = []
    }
  })
  return groups.map((list, i) => ({
    words: list,
    startMs: list[0].startMs,
    endMs: Math.min(groups[i + 1]?.[0].startMs ?? Infinity, Math.max(...list.map((word) => word.endMs)) + HOLD_MS),
  }))
}

/** Dark or white, whichever reads on a `#rrggbb` fill. */
function inkOn(fill: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(fill.slice(at, at + 2), 16))
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#141414' : '#FFFFFF'
}

interface Sprite { face: Face; text: string; width: number; lineHeightPx: number; paint: Paint }

/** Draws the cached word with its left edge at `x` and its line's top at `top`, scaled about its middle. */
function drawWord(ctx: CanvasRenderingContext2D, sources: Sources, word: Sprite, x: number, top: number, scale: number) {
  const res = word.paint.scale
  const pad = Math.ceil(word.face.size * 0.6 + word.paint.stroke)
  const scratch = sources.scratch(`word:${word.text}|${word.paint.color}`, (word.width + pad * 2) * res, (word.lineHeightPx + pad * 2) * res)
  const tag = JSON.stringify([word.face, word.paint, sources.epoch])
  if (scratch.tag !== tag) {
    const s = scratch.ctx
    s.save()
    s.clearRect(0, 0, scratch.width, scratch.height)
    s.scale(res, res)
    applyFace(s, word.face)
    paintLine(s, word.face, word.text, pad, baselineIn(pad, word.lineHeightPx, word.face.size), word.paint)
    s.restore()
    scratch.tag = tag
  }
  ctx.save()
  ctx.translate(x + word.width / 2, top + word.lineHeightPx / 2)
  ctx.scale(scale / res, scale / res)
  ctx.drawImage(scratch.canvas, -(pad + word.width / 2) * res, -(pad + word.lineHeightPx / 2) * res)
  ctx.restore()
}

/** A word as it is set, or one part of a word too long for a line. */
export interface CaptionPiece {
  word: CaptionWord
  /** Which word of the page it belongs to. */
  index: number
  text: string
  width: number
}

export interface CaptionLayout {
  page: CaptionPage
  face: Face
  size: number
  lineHeightPx: number
  space: number
  /** The page reads from right to left. */
  rtl: boolean
  lines: { words: CaptionPiece[]; width: number }[]
  top: number
  height: number
  widest: number
}

/** Where the words on screen at `atMs` go; `null` when no subtitle shows. `ctx` is only used to measure. */
export function captionLayout(ctx: CanvasRenderingContext2D, captions: Captions, atMs: number, sources: Pick<Sources, 'fontFamily'>, W: number, H: number): CaptionLayout | null {
  if (!captions.on) return null
  const page = captionPages(captions.words, captions.wordsPerView).find((entry) => atMs >= entry.startMs && atMs < entry.endMs)
  if (!page) return null

  const { preset, style } = captions
  const casing = { uppercase: style.uppercase || preset === 'bold' }
  const texts = page.words.map((word) => textCase(casing, word.text))
  // The fonts of the whole track, so a language is drawn the same way on every page.
  const track = captions.words.map((word) => word.text).join(' ')
  const maxWidth = W * 0.86

  ctx.save()
  const set = (size: number) => {
    const face = faceOf(style, size, sources, track)
    applyFace(ctx, face)
    return { size, face, widths: texts.map((text) => textWidth(ctx, face, text)) }
  }
  let fitted = set(style.size * textUnit(W, H))
  const longest = Math.max(...fitted.widths)
  if (longest > maxWidth && longest * SHRINK <= maxWidth) fitted = set((fitted.size * maxWidth) / longest)
  const { size, face, widths } = fitted
  const space = textWidth(ctx, face, ' ')
  const measure = (text: string) => textWidth(ctx, face, text)
  const words: CaptionPiece[] = page.words.flatMap((word, index) => {
    const whole = { word, index, text: texts[index], width: widths[index] }
    // Half a pixel of give for the page that was just shrunk to fit.
    if (whole.width <= maxWidth + 0.5) return [whole]
    return breakWord(measure, whole.text, maxWidth).map((text) => ({ word, index, text, width: measure(text) }))
  })
  ctx.restore()
  const lineHeightPx = size * style.lineHeight

  const lines: CaptionLayout['lines'] = []
  for (const item of words) {
    const line = lines.at(-1)
    if (line && line.width + space + item.width <= maxWidth) {
      line.words.push(item)
      line.width += space + item.width
    } else {
      lines.push({ words: [item], width: item.width })
    }
  }

  const height = lines.length * lineHeightPx
  const top = clamp(captions.y * H - height / 2, 0, Math.max(0, H - height))
  return { page, face, size, lineHeightPx, space, rtl: mostlyRightToLeft(captions.words), lines, top, height, widest: Math.max(...lines.map((line) => line.width)) }
}

export function drawCaptions(ctx: CanvasRenderingContext2D, captions: Captions, atMs: number, sources: Sources, W: number, H: number): void {
  const layout = captionLayout(ctx, captions, atMs, sources, W, H)
  if (!layout) return
  const { page, face, size, lineHeightPx, space, rtl, lines, top, height, widest } = layout
  const { preset, style } = captions
  const stroke = style.stroke ? { color: style.stroke.color, width: style.stroke.width * textUnit(W, H) } : preset === 'bold' ? { color: '#000000', width: size * 0.11 } : null
  const active = page.words.reduce((found, word, i) => (word.startMs <= atMs ? i : found), 0)

  if (style.box && !isSoft(style.box)) {
    ctx.save()
    ctx.globalAlpha *= style.box.opacity
    ctx.fillStyle = style.box.color
    roundedRect(ctx, (W - widest) / 2 - size * 0.35, top - size * 0.18, widest + size * 0.7, height + size * 0.36, style.box.radius * textUnit(W, H))
    ctx.fill()
    ctx.restore()
  }

  lines.forEach((line, row) => {
    let x = (W - line.width) / 2
    const lineTop = top + row * lineHeightPx
    for (const item of visualOrder(line.words, rtl)) {
      const current = item.index === active
      const spoken = item.word.startMs <= atMs
      if (preset !== 'pop' || spoken) {
        const boxed = preset === 'box' && current
        if (boxed) {
          ctx.save()
          ctx.fillStyle = captions.highlight
          roundedRect(ctx, x - size * 0.18, lineTop + (lineHeightPx - size * 1.32) / 2, item.width + size * 0.36, size * 1.32, size * 0.24)
          ctx.fill()
          ctx.restore()
        }
        let scale = 1
        if (preset === 'bold' && current) scale = 1.08
        if (preset === 'pop' && current) scale = 1 + 0.25 * (1 - ease('out', (atMs - item.word.startMs) / POP_MS))
        const lit = current && (preset === 'karaoke' || preset === 'bold' || preset === 'pop')
        // On its box a word needs no outline or shadow, only an ink that reads there.
        const paint: Paint = {
          color: boxed ? inkOn(captions.highlight) : lit ? captions.highlight : style.color,
          stroke: boxed ? 0 : (stroke?.width ?? 0),
          strokeColor: stroke?.color ?? '#000000',
          shadow: !boxed && (style.shadow || preset === 'clean'),
          italic: style.italic,
          scale: 1.25,
        }
        const text = directed(item.text, isRightToLeft(item.text))
        drawWord(ctx, sources, { face, text, width: item.width, lineHeightPx, paint }, x, lineTop, scale)
      }
      x += item.width + space
    }
  })
}
