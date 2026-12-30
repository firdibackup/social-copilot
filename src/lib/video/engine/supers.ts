/**
 * The big words that carry a reel: what the voice says, set as the picture itself, phrase by phrase. A look decides how
 * the words stand and move, and what happens to the picture behind them (`drawSupersGround`). `layoutPhrase` puts every
 * word in its final place; drawing only moves it there, so nothing jumps while a phrase builds up.
 */
import { textUnit, type CaptionWord, type Captions, type SupersLook, type TextStyle, type VideoDoc } from '../doc'
import { clamp, ease } from './anim'
import { isRightToLeft, directed, graphemes, visualOrder } from './scripts'
import type { Sources } from './sources'
import { applyFace, baselineIn, faceOf, paintLine, roundedRect, textCase, textWidth, type Face, type Paint } from './text'

type Fonts = Pick<Sources, 'fontFamily'>

/** `hook`: the opening line. `bab`: a chapter card, which says what comes next. */
export interface SupersPhrase { words: CaptionWord[]; startMs: number; endMs: number; kind: 'hook' | 'bab' | 'isi' }

const PAUSE_MS = 450
/** A phrase stays until the next one unless the voice is silent for longer than this. */
const STAY_MS = 900
const LINGER_MS = 400
const SENTENCE = /[.!?…]["'”’)\]]*$/
const COMMA = /[,;:]["'”’)\]]*$/
const JOINS = new Set('yang dan atau tapi karena jadi supaya sampai saat ketika kalau untuk dengan di ke dari pada lalu that and or but because so when if for with in on at to from which who'.split(' '))
const EMPTY = new Set(('yang dan atau di ke dari ini itu untuk dengan pada nya sih kok ya kamu bisa ada akan sudah juga lagi saja aja jadi karena tapi ' +
  'kalau the a an of to in on is are and or you it that this for with').split(' '))

const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const kindOf = (word: CaptionWord): SupersPhrase['kind'] => word.bab ? 'bab' : word.hook ? 'hook' : 'isi'

/** A spoken stretch cut into parts of at most `most` words, at a comma or before a joining word where there is one. */
function cut(words: CaptionWord[], most: number): CaptionWord[][] {
  if (words.length <= most) return [words]
  const target = words.length / Math.ceil(words.length / most)
  const cost = (at: number) => Math.abs(at - target) - (COMMA.test(words[at - 1].text) ? 2.5 : 0) - (JOINS.has(bare(words[at].text)) ? 1.2 : 0)
    + (JOINS.has(bare(words[at - 1].text)) ? 1.2 : 0)
  const places = words.map((_, at) => at).slice(1).filter((at) => at <= most)
  const free = places.filter((at) => !words[at - 1].glue)
  const at = (free.length ? free : places).reduce((best, place) => (cost(place) < cost(best) ? place : best))
  return [words.slice(0, at), ...cut(words.slice(at), most)]
}

const made = new WeakMap<CaptionWord[], Map<string, SupersPhrase[]>>()

/** What stands on screen together, and until when. */
export function supersPhrases({ words, look, wordsPerView }: Pick<Captions, 'words' | 'look' | 'wordsPerView'>): SupersPhrase[] {
  const known = made.get(words) ?? new Map<string, SupersPhrase[]>()
  made.set(words, known)
  const key = `${look}:${wordsPerView}`
  const before = known.get(key)
  if (before) return before
  const runs: CaptionWord[][] = []
  const sorted = words.filter((word) => word.text.trim()).toSorted((a, b) => a.startMs - b.startMs)
  sorted.forEach((word, i) => {
    const last = sorted[i - 1]
    const whole = look === 'poster' && word.hook && last?.hook
    if (last && kindOf(last) === kindOf(word) && (whole || (!last.end && !SENTENCE.test(last.text) && word.startMs - last.endMs <= PAUSE_MS))) runs.at(-1)!.push(word)
    else runs.push([word])
  })
  const groups = runs.flatMap((run) => (look === 'poster' && run[0].hook ? [run] : cut(run, run[0].bab ? Math.max(8, wordsPerView) : wordsPerView)))
  const phrases = groups.map((list, i): SupersPhrase => {
    const end = Math.max(...list.map((word) => word.endMs))
    const next = groups[i + 1]?.[0].startMs ?? Infinity
    const first = i === 0 && list[0].startMs < 1000
    return { words: list, kind: kindOf(list[0]), startMs: first ? 0 : list[0].startMs, endMs: next - end < STAY_MS ? next : end + LINGER_MS }
  })
  known.set(key, phrases)
  return phrases
}

const phraseAt = (captions: Captions, atMs: number) => (captions.on ? supersPhrases(captions).find(({ startMs, endMs }) => atMs >= startMs && atMs < endMs) : undefined)

// ---------------------------------------------------------------- where every word stands

type Enter = 'rise' | 'stamp' | 'pop' | 'fade' | 'fall' | 'type' | 'slide'
interface Piece { text: string; face: Face; x: number; top: number; width: number; lineHeightPx: number; paint: Paint; startMs: number; endMs: number; enter: Enter }
interface Plate { x: number; y: number; width: number; height: number; radius: number; color: string; opacity: number; startMs: number; enter: 'fade' | 'slide' }
interface SupersLayout { pieces: Piece[]; plates: Plate[]; left: number; right: number; top: number; bottom: number }

const POSTER_FONT: Pick<TextStyle, 'font' | 'weight'> = { font: 'Anton', weight: 400 }
const SERIF_FONT: Pick<TextStyle, 'font' | 'weight'> = { font: 'Instrument Serif', weight: 400 }
const PILL_FONT: Pick<TextStyle, 'font' | 'weight'> = { font: 'Inter', weight: 700 }
/** What a look is drawn in besides the style's own font. */
export const SUPERS_FONTS: Partial<Record<SupersLook, readonly Pick<TextStyle, 'font' | 'weight'>[]>> = { poster: [POSTER_FONT], campuran: [SERIF_FONT, PILL_FONT] }

const CREAM = '#fdf6e3'
const RED = '#d7191f'
const PINK = '#ffb3c7'
const flat = (color: string): Paint => ({ color, stroke: 0, strokeColor: '#000000', shadow: false, italic: false, scale: 1 })

/** The words that carry the phrase: the script's own marks, else its numbers. */
const isKey = (word: CaptionWord) => !!word.key || /\d/.test(word.text)

interface Block {
  words: readonly CaptionWord[]
  style: TextStyle
  sizePx: number
  maxWidth: number
  mostLines: number
  align: 'left' | 'center'
  /** Left edge, or the middle when centred. */
  x: number
  /** Middle of the block. */
  y: number
  paint: (word: CaptionWord) => Paint
  enter: (word: CaptionWord) => Enter
}

/** Words on lines, smaller when a word is too wide or the block takes too many lines; its lines are of like length. */
function block(ctx: CanvasRenderingContext2D, fonts: Fonts, H: number, { words, style, sizePx, maxWidth, mostLines, align, x, y, paint, enter }: Block): Piece[] {
  const texts = words.map((word) => directed(textCase(style, word.text), isRightToLeft(word.text)))
  const track = texts.join(' ')
  const rtl = texts.filter(isRightToLeft).length * 2 > texts.length
  let size = sizePx
  let face = faceOf(style, size, fonts, track)
  let lines: number[][] = []
  let widths: number[] = []
  let space = 0
  const widthOf = (line: readonly number[]) => line.reduce((sum, at) => sum + widths[at], 0) + space * (line.length - 1)
  const wrap = (most: number) => {
    const rows: number[][] = []
    for (let at = 0; at < words.length;) {
      let end = at + 1
      while (end < words.length && words[end - 1].glue && widthOf([...Array(end + 1 - at).keys()].map((i) => at + i)) <= most) end++
      const unit = [...Array(end - at).keys()].map((i) => at + i)
      const row = rows.at(-1)
      if (row && widthOf([...row, ...unit]) <= most) row.push(...unit)
      else rows.push(unit)
      at = end
    }
    return rows
  }
  for (let tries = 0; tries < 12; tries++) {
    face = faceOf(style, size, fonts, track)
    applyFace(ctx, face)
    widths = texts.map((text) => textWidth(ctx, face, text))
    space = textWidth(ctx, face, ' ')
    const longest = Math.max(...widths)
    if (longest > maxWidth) { size *= (maxWidth / longest) * 0.99; continue }
    lines = wrap(maxWidth)
    if (lines.length <= mostLines) break
    size *= 0.92
  }
  if (!lines.length) lines = wrap(maxWidth)
  // The narrowest measure that takes no more lines, so no short word is left alone.
  if (lines.length > 1) {
    for (let narrow = maxWidth * 0.97; narrow > maxWidth * 0.4; narrow -= maxWidth * 0.03) {
      const rows = wrap(narrow)
      if (rows.length > lines.length || rows.some((row) => widthOf(row) > narrow + 1)) break
      lines = rows
    }
  }
  const lineHeightPx = size * style.lineHeight
  const top = clamp(y - (lines.length * lineHeightPx) / 2, H * 0.03, Math.max(H * 0.03, H * 0.95 - lines.length * lineHeightPx))
  return lines.flatMap((row, i) => {
    let at = align === 'left' ? x : x - widthOf(row) / 2
    return visualOrder(row.map((index) => ({ index, text: texts[index] })), rtl).map(({ index }) => {
      const word = words[index]
      const piece: Piece = { text: texts[index], face, x: at, top: top + i * lineHeightPx, width: widths[index], lineHeightPx, paint: paint(word), startMs: word.startMs, endMs: word.endMs, enter: enter(word) }
      at += widths[index] + space
      return piece
    })
  })
}

function around(pieces: Piece[], plates: Plate[] = []): SupersLayout {
  const boxes = [...pieces.map((p) => ({ l: p.x, r: p.x + p.width, t: p.top, b: p.top + p.lineHeightPx })), ...plates.map((p) => ({ l: p.x, r: p.x + p.width, t: p.y, b: p.y + p.height }))]
  return { pieces, plates, left: Math.min(...boxes.map(({ l }) => l)), right: Math.max(...boxes.map(({ r }) => r)), top: Math.min(...boxes.map(({ t }) => t)), bottom: Math.max(...boxes.map(({ b }) => b)) }
}

/** The word a phrase turns on, with the words glued to it: the one marked, a number, else the longest that says something. */
function heart(words: readonly CaptionWord[]): [number, number] {
  let from = words.findIndex((word) => word.key)
  if (from < 0) from = words.findIndex((word) => /\d/.test(word.text))
  if (from < 0) from = words.reduce((best, word, i) => (!EMPTY.has(bare(word.text)) && bare(word.text).length > (best < 0 ? 0 : bare(words[best].text).length) ? i : best), -1)
  if (from < 0) from = words.length - 1
  let to = from + 1
  while (to < words.length && to - from < 2 && (words[from].key ? words[to].key : words[to - 1].glue)) to++
  return [from, to]
}

/** Small words in a pill, the word that matters big, the rest in an italic serif. */
function mixed(ctx: CanvasRenderingContext2D, captions: Captions, phrase: SupersPhrase, fonts: Fonts, W: number, H: number): SupersLayout {
  const unit = textUnit(W, H)
  const { style } = captions
  const left = W * 0.09
  const room = W * 0.8
  const [from, to] = heart(phrase.words)
  const pieces: Piece[] = []
  const plates: Plate[] = []
  let y = 0
  const row = (words: readonly CaptionWord[], own: TextStyle, size: number, paint: Paint, enter: Enter, inset = 0) => {
    const placed = block(ctx, fonts, H * 100, { words, style: own, sizePx: size, maxWidth: room - inset * 2, mostLines: 2, align: 'left', x: left + inset, y: H * 50, paint: () => paint, enter: () => enter })
    const top = Math.min(...placed.map((piece) => piece.top))
    const height = Math.max(...placed.map((piece) => piece.top + piece.lineHeightPx)) - top
    placed.forEach((piece) => { piece.top += y - top })
    y += height
    return { placed, height }
  }
  const before = phrase.words.slice(0, from)
  if (before.length) {
    const size = unit * 0.04
    const pad = size * 0.65
    y += pad * 0.7
    const start = y
    const { placed, height } = row(before, { ...style, ...PILL_FONT, uppercase: true, letterSpacing: 0.12, lineHeight: 1.35 }, size, flat('#ffffff'), 'type', pad)
    const right = Math.max(...placed.map((piece) => piece.x + piece.width))
    plates.push({ x: left, y: start - pad * 0.45, width: right - left + pad, height: height + pad * 0.9, radius: Math.min(size, (height + pad * 0.9) / 2), color: '#141414', opacity: 0.5, startMs: before[0].startMs, enter: 'fade' })
    pieces.push(...placed)
    y += pad * 1.1
  }
  const big = phrase.words.slice(from, to)
  const shade: Paint = { ...flat(big.some((word) => word.key) ? captions.highlight : style.color), shadow: true }
  const { placed } = row(big, { ...style, lineHeight: 1 }, unit * (phrase.kind === 'isi' ? 0.145 : 0.17), shade, 'fall')
  pieces.push(...placed)
  const after = phrase.words.slice(to)
  if (after.length) {
    y += unit * 0.005
    pieces.push(...row(after, { ...style, ...SERIF_FONT, uppercase: false, letterSpacing: 0, lineHeight: 1.05 }, unit * 0.1, { ...flat(PINK), shadow: true, italic: true }, 'slide').placed)
  }
  const shift = clamp(captions.y * H - y / 2, H * 0.1, Math.max(H * 0.1, H * 0.9 - y))
  pieces.forEach((piece) => { piece.top += shift })
  plates.forEach((plate) => { plate.y += shift })
  return around(pieces, plates)
}

/** The opening as a poster: a red kicker, then lines that each fill the width, in turn cream and yellow. */
function poster(ctx: CanvasRenderingContext2D, captions: Captions, phrase: SupersPhrase, fonts: Fonts, W: number, H: number): SupersLayout {
  const unit = textUnit(W, H)
  const style: TextStyle = { ...captions.style, ...POSTER_FONT, uppercase: true, letterSpacing: 0, lineHeight: 1.16 }
  const { words } = phrase
  const length = (list: readonly CaptionWord[]) => list.map((word) => word.text).join(' ').length
  let first = 0
  if (words.length > 5) for (first = 1; first < words.length - 3 && (length(words.slice(0, first + 1)) <= 18 || (words[first - 1].glue && first < 4)); first++) { /* counts */ }
  const rest = words.slice(first)
  const want = Math.max(9, length(rest) / Math.min(5, Math.max(1, Math.round(length(rest) / 13))))
  const lines: CaptionWord[][] = []
  rest.forEach((word, i) => {
    const line = lines.at(-1)
    if (line && (length([...line, word]) <= want + 3 || rest[i - 1].glue && length([...line, word]) <= want + 8)) line.push(word)
    else lines.push([word])
  })
  const room = W * 0.86
  const faceAt = (list: readonly CaptionWord[], size: number) => {
    const face = faceOf(style, size, fonts, list.map((word) => word.text).join(' '))
    applyFace(ctx, face)
    return face
  }
  const setAt = (list: readonly CaptionWord[], most: number) => {
    const text = textCase(style, list.map((word) => word.text).join(' '))
    const size = Math.min(most, (100 * room) / Math.max(1, textWidth(ctx, faceAt(list, 100), text)))
    return { text, size }
  }
  const rows = lines.map((list) => ({ list, ...setAt(list, unit * 0.235) }))
  const kicker = first ? { list: words.slice(0, first), ...setAt(words.slice(0, first), unit * 0.075) } : null
  const total = rows.reduce((sum, { size }) => sum + size * style.lineHeight, 0)
  const shrink = Math.min(1, (H * 0.42) / total)
  const bottom = H * 0.8
  let y = bottom - total * shrink
  const pieces: Piece[] = []
  const plates: Plate[] = []
  const put = (list: readonly CaptionWord[], text: string, size: number, top: number, color: string, stroke: number, order: number, boxed: boolean) => {
    const face = faceAt(list, size)
    const width = textWidth(ctx, face, text)
    const lineHeightPx = size * style.lineHeight
    const x = (W - width) / 2
    if (boxed) plates.push({ x: x - size * 0.4, y: top, width: width + size * 0.8, height: lineHeightPx, radius: size * 0.08, color: RED, opacity: 1, startMs: phrase.startMs, enter: 'slide' })
    // Whole from the first frame: this is what someone who scrolls past sees.
    pieces.push({ text, face, x, top, width, lineHeightPx, paint: { ...flat(color), stroke, strokeColor: '#000000' }, startMs: phrase.startMs - 220 + order * 70, endMs: phrase.endMs, enter: 'slide' })
  }
  if (kicker) put(kicker.list, kicker.text, kicker.size, y - kicker.size * style.lineHeight * 1.12, '#ffffff', 0, 0, true)
  rows.forEach(({ list, text, size }, i) => {
    put(list, text, size * shrink, y, i % 2 ? captions.highlight : CREAM, size * shrink * 0.035, i + 1, false)
    y += size * shrink * style.lineHeight
  })
  return around(pieces, plates)
}

function layoutPhrase(ctx: CanvasRenderingContext2D, captions: Captions, phrase: SupersPhrase, fonts: Fonts, W: number, H: number): SupersLayout {
  const unit = textUnit(W, H)
  const { style, highlight, look } = captions
  const { words, kind } = phrase
  const base = { words, style, x: W / 2, y: captions.y * H, align: 'center' as const, maxWidth: W * 0.8, mostLines: 3 }
  const own = (color: string): Paint => ({ ...flat(color), ...(style.stroke && { stroke: style.stroke.width * unit, strokeColor: style.stroke.color }), shadow: style.shadow, italic: style.italic })
  const size = style.size * unit
  const few = words.length <= 3 ? 1.2 : 1
  ctx.save()
  try {
    switch (look) {
      case 'campuran': return mixed(ctx, captions, phrase, fonts, W, H)
      case 'kecil': return around(block(ctx, fonts, H, { ...base, sizePx: size * (kind === 'isi' ? 1 : 1.35), maxWidth: W * 0.66, paint: () => own(kind === 'bab' ? highlight : style.color), enter: () => 'fade' }))
      case 'poster': {
        if (kind === 'hook') return poster(ctx, captions, phrase, fonts, W, H)
        if (kind === 'bab') return around(block(ctx, fonts, H, { ...base, y: H * 0.46, style: { ...style, ...POSTER_FONT, uppercase: true, letterSpacing: 0, lineHeight: 1.14 }, sizePx: unit * 0.17, mostLines: 4, paint: (word) => flat(isKey(word) || words.indexOf(word) >= words.length - 2 ? highlight : CREAM), enter: () => 'stamp' }))
        return around(block(ctx, fonts, H, { ...base, sizePx: size, mostLines: 2, paint: (word) => own(isKey(word) ? highlight : style.color), enter: () => 'pop' }))
      }
      case 'warna': return around(block(ctx, fonts, H, { ...base, sizePx: size * (kind === 'isi' ? few : 1.35), mostLines: kind === 'isi' ? 3 : 4, paint: (word) => own(kind === 'bab' || isKey(word) ? highlight : style.color), enter: (word) => (kind !== 'isi' || isKey(word) ? 'stamp' : 'rise') }))
      default: {
        if (kind === 'bab') return around(block(ctx, fonts, H, { ...base, sizePx: size * 1.25, maxWidth: W * 0.78, mostLines: 4, align: 'left', x: W * 0.11, paint: () => flat('#0a0a0a'), enter: () => 'rise' }))
        return around(block(ctx, fonts, H, { ...base, sizePx: size * (kind === 'hook' ? 1.35 : few), mostLines: kind === 'hook' ? 4 : 3, paint: () => own(style.color), enter: () => (kind === 'hook' ? 'stamp' : 'rise') }))
      }
    }
  } finally {
    ctx.restore()
  }
}

/** The part of the frame each phrase covers, in pixels. */
export function supersBox(ctx: CanvasRenderingContext2D, captions: Captions, phrase: SupersPhrase, fonts: Fonts, W: number, H: number): { left: number; right: number; top: number; bottom: number } {
  const { left, right, top, bottom } = layoutPhrase(ctx, captions, phrase, fonts, W, H)
  return { left, right, top, bottom }
}
export const supersBoxAt = (ctx: CanvasRenderingContext2D, captions: Captions, atMs: number, fonts: Fonts, W: number, H: number) => {
  const phrase = phraseAt(captions, atMs)
  return phrase ? supersBox(ctx, captions, phrase, fonts, W, H) : null
}

// ---------------------------------------------------------------- what stands behind them

/** How much of the picture's light each look takes, so the words read on anything. */
const DIM: Record<SupersLook, number> = { tegas: 0.6, warna: 0.45, campuran: 0.2, kecil: 0.3, poster: 0.12 }
const WIPE_MS = 180

/** A chapter card hides the picture, and with it the name of who made it. */
export function supersCovers(captions: Captions, atMs: number): boolean {
  if (!captions.on || (captions.look !== 'tegas' && captions.look !== 'poster')) return false
  const phrase = phraseAt(captions, atMs)
  return phrase?.kind === 'bab' && atMs - phrase.startMs >= WIPE_MS
}

export function drawSupersGround(ctx: CanvasRenderingContext2D, { captions }: Pick<VideoDoc, 'captions'>, atMs: number, W: number, H: number): void {
  const { look } = captions
  if (!captions.on || !look || !captions.words.length) return
  const phrase = phraseAt(captions, atMs)
  const shade = (stops: [number, string][], from: [number, number], to: [number, number]) => {
    const fill = ctx.createLinearGradient(from[0], from[1], to[0], to[1])
    stops.forEach(([at, color]) => fill.addColorStop(at, color))
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, W, H)
  }
  ctx.save()
  ctx.fillStyle = `rgba(0,0,0,${look === 'warna' && phrase?.kind === 'bab' ? 0.75 : DIM[look]})`
  ctx.fillRect(0, 0, W, H)
  if (look === 'campuran') shade([[0, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']], [0, 0], [W, 0])
  if (look === 'poster' && phrase?.kind === 'hook') shade([[0, 'rgba(8,8,10,0)'], [0.3, 'rgba(8,8,10,0.8)'], [0.5, 'rgba(8,8,10,1)'], [1, 'rgba(8,8,10,1)']], [0, H * 0.24], [0, H])
  else if (look === 'poster') shade([[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.6)']], [0, H * 0.55], [0, H])
  if (phrase?.kind === 'bab' && (look === 'tegas' || look === 'poster')) {
    const open = ease('out', clamp((atMs - phrase.startMs) / WIPE_MS, 0, 1))
    ctx.beginPath()
    ctx.rect(0, H * (1 - open), W, H * open)
    ctx.clip()
    if (look === 'tegas') {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, W, H)
    } else shade([[0, '#7d0f16'], [1, '#2a0408']], [0, 0], [W, H])
  }
  ctx.restore()
}

// ---------------------------------------------------------------- the words

const ENTER_MS: Record<Enter, number> = { rise: 90, stamp: 150, pop: 130, fade: 260, fall: 320, type: 0, slide: 240 }
const LETTER_MS = 28

function paintPiece(ctx: CanvasRenderingContext2D, piece: Piece, text: string, x: number, width: number, alpha: number, dx: number, dy: number, scale: number, turn: number) {
  if (alpha <= 0) return
  ctx.save()
  ctx.globalAlpha *= clamp(alpha, 0, 1)
  ctx.translate(x + width / 2 + dx, piece.top + piece.lineHeightPx / 2 + dy)
  ctx.rotate(turn)
  ctx.scale(scale, scale)
  applyFace(ctx, piece.face)
  paintLine(ctx, piece.face, text, -width / 2, baselineIn(-piece.lineHeightPx / 2, piece.lineHeightPx, piece.face.size), piece.paint)
  ctx.restore()
}

function drawPiece(ctx: CanvasRenderingContext2D, piece: Piece, atMs: number) {
  const since = atMs - piece.startMs
  if (since < 0) return
  const t = ENTER_MS[piece.enter] ? clamp(since / ENTER_MS[piece.enter], 0, 1) : 1
  const eased = ease('out', t)
  const { size } = piece.face
  const whole = (alpha: number, dx: number, dy: number, scale: number) => paintPiece(ctx, piece, piece.text, piece.x, piece.width, alpha, dx, dy, scale, 0)
  switch (piece.enter) {
    case 'rise': return whole(t * 1.5, 0, (1 - eased) * size * 0.16, 1)
    case 'stamp': return whole(t * 2, 0, 0, 1 + 0.4 * (1 - eased))
    case 'pop': return whole(t * 2, 0, 0, 0.8 + 0.2 * eased + 0.1 * Math.sin(Math.PI * t))
    case 'fade': return whole(t, 0, 0, 1)
    case 'slide': return whole(t * 1.4, -(1 - eased) * size * 0.5, 0, 1)
    case 'type': {
      const letters = graphemes(piece.text)
      const shown = Math.ceil(letters.length * clamp(since / Math.max(80, (piece.endMs - piece.startMs) * 0.75), 0, 1))
      const text = letters.slice(0, shown).join('')
      applyFace(ctx, piece.face)
      return text ? paintPiece(ctx, piece, text, piece.x, textWidth(ctx, piece.face, text), 1, 0, 0, 1, 0) : undefined
    }
    case 'fall': {
      const letters = isRightToLeft(piece.text) ? [piece.text] : graphemes(piece.text)
      if (since >= (letters.length - 1) * LETTER_MS + ENTER_MS.fall) return whole(1, 0, 0, 1)
      applyFace(ctx, piece.face)
      const ends = letters.map((_, i) => textWidth(ctx, piece.face, letters.slice(0, i + 1).join('')))
      letters.forEach((letter, i) => {
        const own = clamp((since - i * LETTER_MS) / ENTER_MS.fall, 0, 1)
        const settled = ease('out', own)
        const from = i ? ends[i - 1] : 0
        paintPiece(ctx, piece, letter, piece.x + from, ends[i] - from, own * 2.5, (1 - settled) * size * 0.25, -(1 - settled) * size * 0.6, 1, (1 - settled) * 0.5)
      })
    }
  }
}

export function drawSupers(ctx: CanvasRenderingContext2D, captions: Captions, atMs: number, sources: Sources, W: number, H: number): void {
  const phrase = phraseAt(captions, atMs)
  if (!phrase) return
  const { pieces, plates } = layoutPhrase(ctx, captions, phrase, sources, W, H)
  ctx.save()
  if (captions.look === 'campuran') ctx.globalAlpha *= clamp((phrase.endMs - atMs) / 120, 0, 1)
  // The opening keeps coming closer, so it never stands still.
  if (phrase.kind === 'hook' && captions.look !== 'campuran' && captions.look !== 'kecil') {
    const scale = 1 + 0.05 * clamp((atMs - phrase.startMs) / 4000, 0, 1)
    const y = captions.look === 'poster' ? H * 0.8 : captions.y * H
    ctx.translate(W / 2, y)
    ctx.scale(scale, scale)
    ctx.translate(-W / 2, -y)
  }
  for (const plate of plates) {
    const t = clamp((atMs - plate.startMs + (plate.enter === 'slide' ? 150 : 0)) / 200, 0, 1)
    ctx.save()
    ctx.globalAlpha *= plate.opacity * t
    ctx.fillStyle = plate.color
    roundedRect(ctx, plate.x, plate.y, plate.enter === 'slide' ? plate.width * ease('out', t) : plate.width, plate.height, plate.radius)
    ctx.fill()
    ctx.restore()
  }
  // The first phrase has its first word on the very first frame.
  const early = phrase.startMs === 0 && captions.look !== 'poster' ? Math.min(...pieces.map((piece) => piece.startMs)) : -1
  for (const piece of pieces) drawPiece(ctx, piece.startMs === early ? { ...piece, startMs: -300 } : piece, atMs)
  ctx.restore()
}
