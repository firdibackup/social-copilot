/** Word-by-word subtitles: five styles of our own and those of `styled.ts`. The big ones that carry a whole video are in `supers.ts`. */
import { isStyled, isSuper, textUnit, type CaptionWord, type Captions } from '../doc'
import { clamp, ease, itemState } from './anim'
import { directed, graphemes, isRightToLeft, visualOrder } from './scripts'
import { isSoft } from './soft'
import type { Sources } from './sources'
import { drawWord } from './sprite'
import { bubbleReach, inkOn, paintBubble, paintWords, placeDrawing, sayStep, type Say } from './styled'
import { drawSuper, superLayout, superPages } from './supers'
import { breakWord, faceOf, roundedRect, textCase, textWidth, applyFace, type Face, type Paint } from './text'

const HOLD_MS = 250
const GAP_MS = 700
const POP_MS = 160
/** A word too wide for a line shrinks its page down to this to stay whole; a longer one is broken. */
const SHRINK = 0.7
/** For `tidy` subtitles: smaller letters only this far, as they stop reading on a phone, then fewer words at once. */
const TIDY_SHRINK = 0.85
const MOST_LINES = 2
const SHORT_WORD = 4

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

const SENTENCE_END = /[.!?…]["')\]]?$/

// ---------------------------------------------------------------- what stays together

/** Words that open a sentence with a capital and are no part of a name. */
const OPENERS = new Set(('di ke dari dan atau tapi namun ini itu kini jadi kalau saat sejak mulai untuk pada dengan bagi sekarang lalu juga bahkan karena ' +
  'hingga sampai agar menurut soal kata ada yang bila setiap semua the a an in on at from for and but if now so this that with by as').split(' '))
const CAPITAL = /^[“"'(]*\p{Lu}/u
const PAUSED = /[.!?…,;:)"”'\]]$/
const AMOUNT = /^(?:Rp)?\d[\d.,–-]*$/
/** A match's score and the side after it: "Arsenal 1-1 Crystal Palace". */
const SCORE = /^\d-\d \p{Lu}/u

/**
 * Marks the words a subtitle must not part: the words of a name (capitals in a row), an amount and what it counts, and
 * the last two words of a sentence, so none stands alone.
 */
export function glueWords(words: readonly CaptionWord[]): CaptionWord[] {
  return words.map((word, i) => {
    const next = words[i + 1]
    if (!next || PAUSED.test(word.text)) return word
    const named = CAPITAL.test(word.text) && CAPITAL.test(next.text) && !OPENERS.has(word.text.toLowerCase())
    const amount = (AMOUNT.test(word.text) && /^\p{L}/u.test(next.text) && !OPENERS.has(next.text.toLowerCase()) && !SCORE.test(`${word.text} ${next.text}`)) || (word.text === 'Rp' && /^\d/.test(next.text))
    return named || amount || SENTENCE_END.test(next.text) ? { ...word, glue: true as const } : word
  })
}

const CLOSED = /[.!?…]["'”’»)\]]*$/

/** The words of one spoken line, marked so that no subtitle goes on past it or past a sentence inside it. */
export function lineWords(words: readonly CaptionWord[]): CaptionWord[] {
  return glueWords(words).map((word, i, all) => {
    if (i === all.length - 1 || CLOSED.test(word.text)) return { ...word, end: true as const }
    // The last two words of the line stay together, with or without a full stop.
    return i === all.length - 2 && !PAUSED.test(word.text) ? { ...word, glue: true as const } : word
  })
}

/** Words that carry no meaning of their own, so sharing them is no repeat. */
const EMPTY_WORDS = new Set('di ke dari yang dan atau ini itu untuk dengan pada bagi nya sih kok ya a an the in on of to and or for at is are'.split(' '))
export const contentWords = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !EMPTY_WORDS.has(word))

/** How many of the page's words the title says too, and how many the page has. */
export function sharedWords(page: CaptionPage, title: string): { shared: number; all: number } {
  const titled = new Set(contentWords(title))
  const words = contentWords(page.words.map((word) => word.text).join(' '))
  return { shared: words.filter((word) => titled.has(word)).length, all: words.length }
}

/** A page that says next to nothing but the title: the title gives way to it. */
export function saidByTitle(page: CaptionPage, title: string): boolean {
  const { shared, all } = sharedWords(page, title)
  return all > 0 && (shared === all || (shared >= 2 && shared / all >= 0.6))
}

/**
 * Words shown together: at most `perView`, never across a sentence end or a pause, a glued pair never parted. A name
 * longer than that has a page of its own ("Stadion Utama Gelora Bung Karno").
 */
export function captionPages(words: readonly CaptionWord[], perView: number): CaptionPage[] {
  const sorted = [...words].filter((word) => word.text.trim()).sort((a, b) => a.startMs - b.startMs)
  const most = Math.max(1, perView)
  const longest = most < 3 ? most : Math.max(most, 6)
  const chains: CaptionWord[][] = []
  sorted.forEach((word, i) => {
    const before = sorted[i - 1]
    const chain = chains.at(-1)
    if (chain && before.glue && !before.end && chain.length < longest && !SENTENCE_END.test(before.text) && word.startMs - before.endMs <= GAP_MS) chain.push(word)
    else chains.push([word])
  })
  const groups: CaptionWord[][] = []
  let group: CaptionWord[] = []
  chains.forEach((chain, i) => {
    if (group.length && group.length + chain.length > most) {
      groups.push(group)
      group = []
    }
    group.push(...chain)
    const last = chain.at(-1)!
    const next = chains[i + 1]?.[0]
    if (group.length >= most || last.end || SENTENCE_END.test(last.text) || !next || next.startMs - last.endMs > GAP_MS) {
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

/** The pages of the track as its style cuts them. */
export const pagesOf = (captions: Captions): CaptionPage[] =>
  isSuper(captions.preset) ? superPages(captions) : captionPages(captions.words, captions.preset === 'single' ? 1 : captions.wordsPerView)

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

/** Whether the line must not break between this piece and the next one. */
const holds = (piece: CaptionPiece, next: CaptionPiece | undefined) => !!piece.word.glue && !!next && next.index !== piece.index

/** Greedy: each line takes all it can, and glued words go to a line together where one can hold them. */
function wrapPieces(pieces: CaptionPiece[], space: number, maxWidth: number): CaptionLayout['lines'] {
  const lines: CaptionLayout['lines'] = []
  for (let at = 0; at < pieces.length;) {
    let end = at + 1
    while (holds(pieces[end - 1], pieces[end])) end++
    const widthOf = (list: CaptionPiece[]) => list.reduce((sum, piece) => sum + piece.width, 0) + space * (list.length - 1)
    let unit = pieces.slice(at, end)
    if (unit.length > 1 && widthOf(unit) > maxWidth) unit = [pieces[at]]
    const width = widthOf(unit)
    const line = lines.at(-1)
    if (line && line.width + space + width <= maxWidth) {
      line.words.push(...unit)
      line.width += space + width
    } else {
      lines.push({ words: [...unit], width })
    }
    at += unit.length
  }
  return lines
}

/** The same words on two lines of nearly equal length, and no short word alone on either when it can be helped. */
function evened(lines: CaptionLayout['lines'], space: number, maxWidth: number): CaptionLayout['lines'] {
  const words = lines.flatMap((line) => line.words)
  const lineOf = (list: CaptionPiece[]) => ({ words: list, width: list.reduce((sum, piece) => sum + piece.width, 0) + space * (list.length - 1) })
  const alone = (line: CaptionLayout['lines'][number]) => line.words.length === 1 && graphemes(line.words[0].text).length <= SHORT_WORD
  let best = lines
  let least = Infinity
  for (let at = 1; at < words.length; at++) {
    if (holds(words[at - 1], words[at])) continue
    const split = [lineOf(words.slice(0, at)), lineOf(words.slice(at))]
    if (split.some((line) => line.width > maxWidth)) continue
    const score = Math.max(split[0].width, split[1].width) + (split.some(alone) ? maxWidth : 0)
    if (score < least) { best = split; least = score }
  }
  return best
}

/** Where the words on screen at `atMs` go; `null` when no subtitle shows. `ctx` is only used to measure. */
export function captionLayout(ctx: CanvasRenderingContext2D, captions: Captions, atMs: number, sources: Pick<Sources, 'fontFamily'>, W: number, H: number): CaptionLayout | null {
  if (!captions.on) return null
  const page = pagesOf(captions).find((entry) => atMs >= entry.startMs && atMs < entry.endMs)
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
    const widths = texts.map((text) => textWidth(ctx, face, text))
    const space = textWidth(ctx, face, ' ')
    const measure = (text: string) => textWidth(ctx, face, text)
    const pieces: CaptionPiece[] = page.words.flatMap((word, index) => {
      const whole = { word, index, text: texts[index], width: widths[index] }
      // Half a pixel of give for the page that was just shrunk to fit.
      if (whole.width <= maxWidth + 0.5) return [whole]
      return breakWord(measure, whole.text, maxWidth).map((text) => ({ word, index, text, width: measure(text) }))
    })
    return { size, face, space, lines: wrapPieces(pieces, space, maxWidth) }
  }
  const full = style.size * textUnit(W, H)
  const wide = faceOf(style, full, sources, track)
  applyFace(ctx, wide)
  const longest = Math.max(...texts.map((text) => textWidth(ctx, wide, text)))
  const start = longest > maxWidth && longest * SHRINK <= maxWidth ? (full * maxWidth) / longest : full
  let fitted = set(start)
  if (captions.tidy) {
    // A little smaller before a third line.
    for (let scale = 0.95; fitted.lines.length > MOST_LINES && scale >= TIDY_SHRINK - 0.001; scale -= 0.05) fitted = set(Math.min(start, full * scale))
  }
  const { size, face, space } = fitted
  let { lines } = fitted
  ctx.restore()
  if (captions.tidy) {
    // Still too long: the two lines with the word being said.
    if (lines.length > MOST_LINES) {
      const said = page.words.reduce((found, word, i) => (word.startMs <= atMs ? i : found), 0)
      const at = lines.findIndex((line) => line.words.some((piece) => piece.index === said))
      const from = Math.min(at - (at % MOST_LINES), lines.length - MOST_LINES)
      lines = lines.slice(from, from + MOST_LINES)
    }
    if (lines.length === 2) lines = evened(lines, space, maxWidth)
  }
  const lineHeightPx = size * style.lineHeight

  const height = lines.length * lineHeightPx
  const top = clamp(captions.y * H - height / 2, 0, Math.max(0, H - height))
  return { page, face, size, lineHeightPx, space, rtl: mostlyRightToLeft(captions.words), lines, top, height, widest: Math.max(...lines.map((line) => line.width)) }
}

/** How much room the words on screen take, in pixels, centred at `cx`. */
export type CaptionArea = Pick<CaptionLayout, 'top' | 'height' | 'widest' | 'size'> & { cx: number }

export function captionArea(ctx: CanvasRenderingContext2D, captions: Captions, atMs: number, sources: Pick<Sources, 'fontFamily'>, W: number, H: number): CaptionArea | null {
  if (isSuper(captions.preset)) return superLayout(ctx, captions, atMs, sources, W, H)
  const layout = captionLayout(ctx, captions, atMs, sources, W, H)
  return layout && { ...layout, cx: W / 2 }
}

export function drawCaptions(ctx: CanvasRenderingContext2D, captions: Captions, atMs: number, sources: Sources, W: number, H: number): void {
  if (isSuper(captions.preset)) return drawSuper(ctx, captions, atMs, sources, W, H)
  const layout = captionLayout(ctx, captions, atMs, sources, W, H)
  if (!layout) return
  if (isStyled(captions.preset)) return drawStyled(ctx, captions, layout, atMs, sources, W, H)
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

/** A page whose words have an effect of `styled.ts`, or none: drawn whole, so it can come in as one. */
function drawStyled(ctx: CanvasRenderingContext2D, captions: Captions, layout: CaptionLayout, atMs: number, sources: Sources, W: number, H: number): void {
  const { page, face, size, lineHeightPx, space, rtl, lines, top, height, widest } = layout
  const { preset, style } = captions
  const stroke = style.stroke ? style.stroke.width * textUnit(W, H) : 0
  const index = page.words.reduce((found, word, i) => (word.startMs <= atMs ? i : found), 0)
  const word = page.words[index]
  const until = Math.min(word.endMs, page.words[index + 1]?.startMs ?? Infinity)
  const say: Say = { index, part: clamp((atMs - word.startMs) / Math.max(1, until - word.startMs), 0, 1) }
  const fx = preset === 'plain' || !isStyled(preset) ? null : { fx: preset, color: captions.highlight }

  const reach = bubbleReach(style, widest, height, size)
  const soft = captions.enter === 'blur' || captions.enter === 'glitch' ? H * 0.05 : 0
  const pad = Math.ceil(size * 0.7 + stroke + soft)
  const padX = Math.max(pad, reach ? Math.ceil(reach.x - widest / 2 + soft) + 2 : 0)
  const padY = Math.max(pad, reach ? Math.ceil(reach.down - height / 2 + soft) + 2 : 0)
  const scratch = sources.scratch('captions', widest + padX * 2, height + padY * 2)
  const tag = JSON.stringify([lines.map((line) => line.words.map((piece) => [piece.index, piece.text])), style, fx, face, W, H, sources.epoch, fx && sayStep(fx.fx, say, word.text)])
  if (scratch.tag !== tag) {
    const s = scratch.ctx
    s.save()
    s.clearRect(0, 0, scratch.width, scratch.height)
    s.translate(padX, padY)
    if (style.box?.shape) {
      paintBubble(s, style, widest / 2, height / 2, widest, height, size)
    } else if (style.box && !isSoft(style.box)) {
      s.save()
      s.globalAlpha = style.box.opacity
      s.fillStyle = style.box.color
      roundedRect(s, -size * 0.35, -size * 0.18, widest + size * 0.7, height + size * 0.36, style.box.radius * textUnit(W, H))
      s.fill()
      s.restore()
    }
    applyFace(s, face)
    const rows = lines.map((line) => ({ x: (widest - line.width) / 2, rtl, words: line.words }))
    paintWords(s, rows, face, { width: widest, height, lineHeightPx }, {
      color: style.color, stroke, strokeColor: style.stroke?.color ?? '#000000', shadow: style.shadow, italic: style.italic, scale: 1, gradient: style.gradient, glow: style.glow,
    }, fx, say)
    s.restore()
    scratch.tag = tag
  }
  const state = itemState({
    durationMs: page.endMs - page.startMs, keyframes: [], enter: captions.enter ?? 'none', exit: 'none', enterMs: captions.enterMs,
    transform: { x: 0.5, y: (top + height / 2) / H, scale: 1, rotation: 0, opacity: 1 },
  }, atMs - page.startMs)
  const edge = reach ? reach.x - widest / 2 : size * 0.35 + stroke
  placeDrawing(ctx, sources, 'captions', scratch, state, atMs / 1000, { res: 1, ax: padX + widest / 2, ay: padY + height / 2, ink: [padX - edge, padX + widest + edge] }, W, H)
}
