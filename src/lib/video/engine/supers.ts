/**
 * Five styles in which the spoken words are the only text on the picture: big, in the middle, one thought at a time.
 * Every word comes in when it is said, and where it stands is settled before the page starts, so nothing shifts.
 *
 * - `tegas`: capitals that cut in on the beat over a darkened film, with now and then a page on a white card. Its sizes,
 *   line spacing and rhythm are measured from the frames of WinNews, the owner's reference (30 Dec 2026).
 * - `cerita`: a serif in small letters that fades in, the word it is about far larger.
 * - `kolase`: thin serif and heavy capitals on one line, lit letter by letter, on a torn photo.
 * - `label`: a small tag, one huge word whose letters fly in, and a serif line that rises under it.
 * - `bukti`: a poster for the first sentence, then a few outlined capitals at a time.
 */
import { isSuper, textUnit, type CaptionWord, type Captions, type SuperStyle, type TextStyle } from '../doc'
import { clamp, ease } from './anim'
import type { CaptionPage } from './captions'
import { directed, graphemes, isRightToLeft, joinsLetters, visualOrder } from './scripts'
import type { Sources } from './sources'
import { drawWord } from './sprite'
import { applyFace, faceOf, paintLine, roundedRect, textWidth, type Face } from './text'

type Ctx = CanvasRenderingContext2D
type Fonts = Pick<Sources, 'fontFamily'>

// ---------------------------------------------------------------- pages

const SENTENCE_END = /[.!?…]["'”’)\]]*$/
const BREATH = /[,;:–—]["'”’)\]]*$/
const PAUSE_MS = 700
/** A page stays until the next one, but not through a long silence. */
const LINGER_MS = 900
/** A page that stands longer than this gets cut, where the sentence allows it. */
const LONG_MS = 2600
const POSTER_WORDS = 11

/** Words that join others: no page ends on one, and none is ever the big one. */
const JOINING = new Set(('di ke dari yang dan atau ini itu untuk dengan pada bagi nya sih kok ya kan pun lah adalah ialah akan sudah telah bisa ada jadi juga lagi saja aja ' +
  'karena kalau saat sejak hingga sampai agar oleh para si sang per tapi namun namanya punya kita kamu kami dia mereka saya aku sebuah satu seorang dalam lebih paling sangat hanya cuma bukan tidak nggak gak tak ' +
  'a an the in on of to and or for at is are was were be been it its this that these those with by as from but so if you your we they he she i has have had will can not no just very more most').split(' '))
/** Of these, the ones that belong to the word before them: a page may end on one, but doesn't start with one. */
const TRAILING = new Set('ini itu lah pun saja aja lagi juga dia mereka kamu kami kita saya aku'.split(' '))
/** A word formed as a verb or with "-nya" says less than the name or thing beside it. */
const FORMED = /^(me(m|n|ng|ny)?|ber|ter|di)\p{L}{4,}$|\p{L}{3,}nya$/u
const DENYING = new Set('bukan bukanlah tidak nggak gak tak jangan not no never isn’t isn\'t don\'t'.split(' '))
const HARSH = new Set('bahaya berbahaya mati tewas hilang hancur rugi salah gagal bohong hoaks ancaman krisis racun bangkrut runtuh danger dead lost wrong failed fake crisis toxic'.split(' '))
/** What opens a turn or a point of a list: a page for the white card. */
const TURNS = /^(tapi|namun|padahal|ternyata|masalahnya|intinya|jadi|namanya|artinya|makanya|akibatnya|faktanya|kenapa|pertama|kedua|ketiga|but|however|so|actually|why|first|second|third|meaning)$/
/** A number written out: no page cuts it, nor takes what it counts away from it. */
const COUNTING = /^(se)?(puluh|belas|ratus|ribu|juta|miliar|triliun)$|^(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|nol|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)$/
const CARD_GAP_MS = 8000
const CARDS_MOST = 4
/** A longer page does not turn white by itself: a card is a short beat, not a paragraph. */
const CARD_WORDS_MOST = 5

const bare = (text: string) => text.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
const joining = (word: CaptionWord) => JOINING.has(bare(word.text))
const numeric = (word: CaptionWord) => /\d/.test(word.text)

export interface SuperPage extends CaptionPage {
  /** The words the page is about: from this one, up to but not including `keyTo`. */
  key: number
  keyTo: number
  card: boolean
  /** The opening page: there from the first frame, before the voice. */
  first: boolean
  /** The opening of `bukti`. */
  poster: boolean
}

/** Most words on a page, where a page of `most * share` words is the best one. */
const FULL: Record<SuperStyle, number> = { tegas: 0.72, cerita: 0.75, kolase: 0.78, label: 0.8, bukti: 0.85 }

/** One sentence cut into pages of about `ideal` words: at a comma where there is one, never inside a name. */
function cut(words: CaptionWord[], most: number, ideal: number): CaptionWord[][] {
  const cost = [...Array<number>(words.length).fill(Infinity), 0]
  const next = Array<number>(words.length).fill(words.length)
  for (let from = words.length - 1; from >= 0; from--) {
    for (let to = from + 1; to <= Math.min(words.length, from + most); to++) {
      const last = words[to - 1]
      const long = Math.max(0, last.endMs - words[from].startMs - LONG_MS) / 400
      let here = (to - from - ideal) ** 2 / ideal + long ** 2 + cost[to]
      if (to - from === 1 && words.length > 1) here += 1.5
      here += 1.6 * words.slice(from, to - 1).filter((word) => BREATH.test(word.text)).length
      if (to < words.length) here += last.glue || (COUNTING.test(bare(last.text)) && !BREATH.test(last.text)) ? 40 : BREATH.test(last.text) ? 0 : 3 + (joining(last) && !TRAILING.has(bare(last.text)) ? 4 : 0) + (TRAILING.has(bare(words[to].text)) ? 3 : 0)
      if (here < cost[from]) { cost[from] = here; next[from] = to }
    }
  }
  const pages: CaptionWord[][] = []
  for (let at = 0; at < words.length; at = next[at]) pages.push(words.slice(at, next[at]))
  return pages
}

function sentences(words: readonly CaptionWord[]): CaptionWord[][] {
  const all: CaptionWord[][] = []
  words.forEach((word, i) => {
    const before = words[i - 1]
    if (!before || before.end || SENTENCE_END.test(before.text) || word.startMs - before.endMs > PAUSE_MS) all.push([])
    all.at(-1)!.push(word)
  })
  return all
}

/** The first sentence, or as much of it as stands on a poster. */
function opening(sentence: CaptionWord[]): number {
  if (sentence.length <= POSTER_WORDS) return sentence.length
  const head = sentence.slice(0, POSTER_WORDS)
  const breath = head.findLastIndex((word) => BREATH.test(word.text))
  if (breath >= 2) return breath + 1
  let to = POSTER_WORDS - 1
  while (to > 3 && (joining(sentence[to - 1]) || sentence[to - 1].glue)) to--
  return to
}

/** A name or an amount: with a capital inside its sentence, or with a digit. */
const named = (word: CaptionWord, starts: ReadonlySet<CaptionWord>) => numeric(word) || (/^\p{Lu}/u.test(word.text) && !starts.has(word))

/** The words the page is about, as a run: a marked one, else an amount, a name, or the thing the sentence ends on. */
function keyOf(words: readonly CaptionWord[], starts: ReadonlySet<CaptionWord>): [number, number] {
  const marked = words.findIndex((word) => word.key)
  if (marked >= 0) {
    let to = marked + 1
    while (words[to]?.key) to++
    return [marked, to]
  }
  const denied = (i: number) => DENYING.has(bare(words[i - 1]?.text ?? '')) || (joining(words[i - 1] ?? words[i]) && DENYING.has(bare(words[i - 2]?.text ?? '')))
  const weight = (word: CaptionWord, i: number) =>
    (joining(word) && !numeric(word) ? 0 : 20) + (numeric(word) ? 12 : named(word, starts) ? 9 : 0) + (denied(i) ? 7 : 0) + (HARSH.has(bare(word.text)) ? 6 : 0) +
    (i === words.length - 1 ? 5 : 0) - (FORMED.test(bare(word.text)) ? 6 : 0) + Math.min(5, graphemes(bare(word.text)).length)
  let from = words.reduce((best, word, i) => (weight(word, i) > weight(words[best], best) ? i : best), 0)
  let to = from + 1
  // A name of two or three words is one thing, and so is an amount with its unit.
  if (named(words[from], starts)) {
    const parted = (i: number) => BREATH.test(words[i].text)
    while (from > 0 && to - from < 3 && !numeric(words[from]) && named(words[from - 1], starts) && !parted(from - 1)) from--
    while (to < words.length && to - from < 3 && !parted(to - 1) && (named(words[to], starts) || words[to - 1].glue)) to++
  }
  return [from, to]
}

const known = new WeakMap<readonly CaptionWord[], Map<string, SuperPage[]>>()

export function superPages({ words, preset, wordsPerView }: Pick<Captions, 'words' | 'preset' | 'wordsPerView'>): SuperPage[] {
  if (!isSuper(preset)) return []
  let mine = known.get(words)
  if (!mine) known.set(words, (mine = new Map()))
  const id = `${preset}:${wordsPerView}`
  const found = mine.get(id)
  if (found) return found

  const said = words.filter((word) => word.text.trim()).toSorted((a, b) => a.startMs - b.startMs)
  const lists: CaptionWord[][] = []
  const spoken = sentences(said)
  const starts = new Set(spoken.map(([word]) => word))
  spoken.forEach((sentence, i) => {
    const poster = preset === 'bukti' && i === 0 ? opening(sentence) : 0
    if (poster) lists.push(sentence.slice(0, poster))
    if (poster < sentence.length) lists.push(...cut(sentence.slice(poster), wordsPerView, Math.max(1, wordsPerView * FULL[preset])))
  })
  const marked = said.some((word) => word.card)
  let lastCard = -Infinity
  let cards = 0
  const pages = lists.map((list, i): SuperPage => {
    const startMs = i ? list[0].startMs : 0
    const nextMs = lists[i + 1]?.[0].startMs ?? Infinity
    const turns = i > 0 && cards < CARDS_MOST && list.length <= CARD_WORDS_MOST && startMs - lastCard >= CARD_GAP_MS && TURNS.test(bare(list[0].text))
    const card = preset === 'tegas' && (marked ? list.some((word) => word.card) : turns)
    if (card) { lastCard = startMs; cards++ }
    const [key, keyTo] = keyOf(list, starts)
    return { words: list, startMs, endMs: Math.min(nextMs, list.at(-1)!.endMs + LINGER_MS), key, keyTo, card, first: i === 0, poster: preset === 'bukti' && i === 0 }
  })
  mine.set(id, pages)
  return pages
}

// ---------------------------------------------------------------- where the words stand

/** The other face of a style that has two. */
const SECOND: Partial<Record<SuperStyle, Pick<TextStyle, 'font' | 'weight'>>> = {
  kolase: { font: 'Playfair Display', weight: 400 },
  label: { font: 'Playfair Display', weight: 500 },
}
const secondOf = (captions: Captions): TextStyle => {
  const other = isSuper(captions.preset) && SECOND[captions.preset]
  return other ? { ...captions.style, ...other, italic: true, uppercase: false, letterSpacing: -0.01 } : captions.style
}
/** Every style the subtitles are drawn in, for the fonts to be loaded. */
export const captionStyles = (captions: Captions): TextStyle[] =>
  isSuper(captions.preset) && SECOND[captions.preset] ? [captions.style, secondOf(captions)] : [captions.style]

interface Item {
  word: CaptionWord
  text: string
  face: Face
  size: number
  width: number
  x: number
  baseline: number
  italic: boolean
  role: 'big' | 'small' | 'tag'
  /** Which line of the block it is on. */
  row: number
}

export interface SuperLayout {
  page: SuperPage
  items: Item[]
  size: number
  top: number
  height: number
  widest: number
  cx: number
}

const SPACE = 0.26
const sum = (list: readonly number[]) => list.reduce((all, value) => all + value, 0)

/** Every way to put the words on lines of at most `most`, scored; the least score wins. */
function lines(words: readonly CaptionWord[], most: number, score: (rows: number[][]) => number): number[][] {
  let best: number[][] = [words.map((_, i) => i)]
  let least = Infinity
  // More words than this are never on one page; past it, lines of `most`.
  if (words.length > 12) return words.reduce<number[][]>((rows, _, i) => { if (i % most) rows.at(-1)!.push(i); else rows.push([i]); return rows }, [])
  for (let mask = 0; mask < 1 << (words.length - 1); mask++) {
    const rows: number[][] = [[0]]
    let parted = 0
    for (let i = 1; i < words.length; i++) {
      if (!(mask & (1 << (i - 1)))) { rows.at(-1)!.push(i); continue }
      if (words[i - 1].glue) parted++
      rows.push([i])
    }
    const total = score(rows) + parted * 0.4 + sum(rows.map((row) => Math.max(0, row.length - most))) * 2
    if (total < least) { least = total; best = rows }
  }
  return best
}

/** Even lines, about two words each. */
const even = (widths: readonly number[], space: number, max: number) => (rows: number[][]) => {
  const wide = rows.map((row) => sum(row.map((i) => widths[i])) + space * (row.length - 1))
  const most = Math.max(...wide)
  return sum(wide.map((width) => ((most - width) / max) ** 2)) / rows.length + Math.max(0, most - max) / max * 4 + 0.05 * Math.abs(rows.length - widths.length / 2)
}

interface Frame { W: number; H: number; unit: number; scale: number }

type Placed = { items: Item[]; height: number }

/** Sets words one after another; `put` adds a line and answers how wide it became. */
function setter(ctx: Ctx, captions: Captions, page: SuperPage, fonts: Fonts) {
  const items: Item[] = []
  const sample = page.words.map((word) => word.text).join(' ')
  const rtl = isRightToLeft(sample)
  const second = secondOf(captions)
  const cased = (word: CaptionWord, role: Item['role']) => {
    const plain = role === 'small' && captions.preset !== 'cerita' ? word.text.toLocaleLowerCase('id-ID') : captions.preset === 'cerita' ? word.text.toLocaleLowerCase('id-ID') : word.text.toLocaleUpperCase('id-ID')
    // A full stop or comma at the end only weighs on big letters, though `tegas` writes the sentence as it is; a question keeps its mark.
    return directed(captions.preset === 'tegas' ? plain : plain.replace(/[.,;:]+(["'”’)\]]*)$/, '$1'), isRightToLeft(word.text))
  }
  const measure = (word: CaptionWord, role: Item['role'], size: number) => {
    const small = role === 'small' && !!SECOND[captions.preset as SuperStyle]
    const text = cased(word, role)
    const face = faceOf(small ? second : role === 'tag' ? { ...captions.style, letterSpacing: 0.08 } : captions.style, size, fonts, sample)
    applyFace(ctx, face)
    return { text, face, width: textWidth(ctx, face, text), italic: small || captions.style.italic }
  }
  const row = (list: readonly { word: CaptionWord; role: Item['role']; size: number }[], baseline: number, left: (width: number) => number, index: number) => {
    const set = list.map((one) => ({ ...one, ...measure(one.word, one.role, one.size) }))
    const spaces = set.slice(1).map((one, i) => SPACE * Math.min(one.size, set[i].size) * (one.role === set[i].role ? 1 : 1.35))
    const width = sum(set.map((one) => one.width)) + sum(spaces)
    let x = left(width)
    visualOrder(set, rtl).forEach((one, i) => {
      items.push({ ...one, x, baseline, row: index })
      x += one.width + (spaces[i] ?? 0)
    })
    return width
  }
  return { items, measure, row }
}

/** The width a run of words takes at `size`, all in one role. */
const widthsOf = (set: ReturnType<typeof setter>, words: readonly CaptionWord[], role: Item['role'], size: number) => words.map((word) => set.measure(word, role, size).width)
const rowWidth = (widths: readonly number[], row: readonly number[], size: number) => sum(row.map((i) => widths[i])) + SPACE * size * (row.length - 1)
const widestOf = (widths: readonly number[], rows: readonly number[][], size: number) => Math.max(...rows.map((row) => rowWidth(widths, row, size)))

/** How much larger than the rest `tegas` sets its hook, and a card or a short page with an amount. */
const HOOK_SIZE = 1.25
const LOUD_SIZE = 1.7
/** Where a card that asks something starts, at the left. */
const ASK_LEFT = 0.14

/** `tegas`: a block of even lines in the middle. A card that asks something stands at the left. */
function setTegas(set: ReturnType<typeof setter>, captions: Captions, page: SuperPage, { W, unit, scale }: Frame): Placed {
  const base = captions.style.size * unit * scale
  const asks = page.card && page.words.at(-1)!.text.includes('?')
  const max = W * (asks ? 0.76 : 0.82)
  const widths = widthsOf(set, page.words, 'big', base)
  const punch = page.words.length <= 3 && page.words.some((word) => numeric(word) || COUNTING.test(bare(word.text)))
  const most = page.card || (punch && !page.first) ? LOUD_SIZE : page.first ? HOOK_SIZE : 1
  const evenly = even(widths, SPACE * base * most, max / most)
  // "di" or "yang" left alone on a line, or hanging at the end of one, reads as a slip.
  const rows = lines(page.words, 3, (all) => evenly(all) + 0.3 * all.filter((row) => row.length === 1 && joining(page.words[row[0]])).length)
  const size = base * Math.min(most, max / widestOf(widths, rows, base))
  const line = size * captions.style.lineHeight
  rows.forEach((row, r) => set.row(row.map((i) => ({ word: page.words[i], role: 'big', size })), r * line + size * 0.8, (width) => (asks ? W * ASK_LEFT : (W - width) / 2), r))
  return { items: set.items, height: rows.length * line }
}

/** Before the big word, the big word, and after it: one block of three sizes. */
function setAround(set: ReturnType<typeof setter>, captions: Captions, page: SuperPage, { W, unit, scale }: Frame): Placed {
  const label = captions.preset === 'label'
  const base = captions.style.size * unit * scale
  const max = W * (label ? 0.84 : 0.86)
  const [big, small] = label ? [base, base * 0.42] : [base * 2.3, base]
  const at = (width: number) => (label ? W * 0.08 : (W - width) / 2)
  let y = 0
  let index = 0
  const run = (words: CaptionWord[], role: Item['role'], size: number, line: number, most: number) => {
    if (!words.length) return
    const widths = widthsOf(set, words, role, size)
    const rows = role === 'tag' ? [words.map((_, i) => i)] : lines(words, most, even(widths, SPACE * size, max))
    const fit = size * Math.min(1, max / widestOf(widths, rows, size))
    for (const row of rows) {
      set.row(row.map((i) => ({ word: words[i], role, size: fit })), y + fit * 0.82, at, index++)
      y += fit * line
    }
  }
  run(page.words.slice(0, page.key), label ? 'tag' : 'small', label ? base * 0.24 : small, label ? 2.1 : 1.14, 3)
  run(page.words.slice(page.key, page.keyTo), 'big', big, label ? 1.04 : 0.98, 2)
  if (label) y += small * 0.12
  run(page.words.slice(page.keyTo), 'small', small, 1.14, 3)
  return { items: set.items, height: y }
}

/** `kolase`: small words lead into a big one on the same line; the lines start at different places. */
function setKolase(set: ReturnType<typeof setter>, captions: Captions, page: SuperPage, { W, unit, scale }: Frame): Placed {
  const base = captions.style.size * unit * scale
  const sized = (row: readonly { word: CaptionWord; role: Item['role'] }[], size: number) => row.map((one) => ({ ...one, size: one.role === 'big' ? size : size * 0.66 }))
  const wide = (row: Parameters<typeof sized>[0]) => sum(sized(row, base).map((one) => set.measure(one.word, one.role, one.size).width + SPACE * one.size * 1.2))
  const rows: { word: CaptionWord; role: Item['role'] }[][] = [[]]
  page.words.forEach((word, i) => {
    const one = { word, role: (i >= page.key && i < page.keyTo) || !joining(word) || numeric(word) ? 'big' as const : 'small' as const }
    const row = rows.at(-1)!
    if (row.at(-1)?.role === 'big' && (one.role === 'small' || wide([...row, one]) > W * 0.8) && !page.words[i - 1].glue) rows.push([one])
    else row.push(one)
  })
  const shifts = [0, 0.1, 0.03, 0.13]
  let y = 0
  rows.forEach((row, r) => {
    const left = W * (0.09 + shifts[r % shifts.length])
    const size = base * Math.min(1, (W * 0.94 - left) / wide(row))
    set.row(sized(row, size), y + size * 0.82, () => left, r)
    y += size * 1.02
  })
  return { items: set.items, height: y }
}

/** `bukti`: the poster's lines are all as wide as each other; after it, a few words in the middle. */
function setBukti(set: ReturnType<typeof setter>, captions: Captions, page: SuperPage, { W, H, unit, scale }: Frame): Placed {
  const base = captions.style.size * unit * scale
  const max = W * (page.poster ? 0.84 : 0.86)
  const widths = widthsOf(set, page.words, 'big', base)
  if (!page.poster) {
    const rows = lines(page.words, 3, even(widths, SPACE * base, max))
    const size = base * Math.min(1, max / widestOf(widths, rows, base))
    rows.forEach((row, r) => set.row(row.map((i) => ({ word: page.words[i], role: 'big', size })), r * size * 1.04 + size * 0.84, (width) => (W - width) / 2, r))
    return { items: set.items, height: rows.length * size * 1.04 }
  }
  // Every line fills the width, so lines of unlike lengths become letters of unlike sizes.
  const rows = lines(page.words, 4, (all) => {
    const wide = all.map((row) => rowWidth(widths, row, base))
    return 3 * sum(wide.map((width) => (1 - width / Math.max(...wide)) ** 2)) / all.length + 0.12 * Math.abs(all.length - Math.min(5, page.words.length / 2))
  })
  let y = 0
  rows.forEach((row, r) => {
    const size = Math.min(base * max / rowWidth(widths, row, base), H * 0.12 * scale)
    set.row(row.map((i) => ({ word: page.words[i], role: 'big', size })), y + size * 0.78, (width) => (W - width) / 2, r)
    y += size * 0.9
  })
  return { items: set.items, height: y }
}

const SETTERS: Record<SuperStyle, typeof setTegas> = { tegas: setTegas, cerita: setAround, label: setAround, kolase: setKolase, bukti: setBukti }
/** No block is taller than this share of the frame. */
const TALLEST = 0.46

/** Where the words on screen at `atMs` stand; `null` when there are none. `ctx` is only used to measure. */
export function superLayout(ctx: Ctx, captions: Captions, atMs: number, fonts: Fonts, W: number, H: number): SuperLayout | null {
  if (!captions.on || !isSuper(captions.preset)) return null
  const page = superPages(captions).find((one) => atMs >= one.startMs && atMs < one.endMs)
  if (!page) return null
  const place = SETTERS[captions.preset]
  const tallest = H * (W > H ? 0.7 : TALLEST)
  ctx.save()
  let scale = 1
  let placed = place(setter(ctx, captions, page, fonts), captions, page, { W, H, unit: textUnit(W, H), scale })
  for (let again = 0; placed.height > tallest * 1.001 && again < 4; again++) {
    scale *= tallest / placed.height
    placed = place(setter(ctx, captions, page, fonts), captions, page, { W, H, unit: textUnit(W, H), scale })
  }
  ctx.restore()
  const { items, height } = placed
  const top = clamp(captions.y * H - height / 2, H * 0.02, Math.max(H * 0.02, H * 0.98 - height))
  const left = Math.min(...items.map((item) => item.x))
  const right = Math.max(...items.map((item) => item.x + item.width))
  return {
    page, height, top, widest: right - left, cx: (left + right) / 2, size: Math.max(...items.map((item) => item.size)),
    items: items.map((item) => ({ ...item, baseline: item.baseline + top })),
  }
}

// ---------------------------------------------------------------- the ground they stand on

const CARD = '#ffffff'
const CARD_INK = '#0b0b0d'
const NAVY = '#0a0f1f'
const GRID = { ground: '#17181c', line: 'rgba(255,255,255,0.07)' }
/** How much of the picture's light goes, all through the video, so the letters never depend on it. */
const VEIL: Partial<Record<SuperStyle, number>> = { tegas: 0.62, cerita: 0.38, label: 0.34 }
const PULL_MS = 300

/** A number between -1 and 1 that is always the same for the same place. */
const rough = (a: number, b: number) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1 }

/** The outline of a piece torn from a sheet, centred on 0,0. */
function torn(ctx: Ctx, width: number, height: number, bite: number, seed: number): void {
  const steps = (length: number) => Math.max(4, Math.round(length / (bite * 2.2)))
  const across = steps(width)
  const down = steps(height)
  const edge = (i: number, side: number) => (rough(i, seed + side) * 0.7 + rough(Math.floor(i / 3), seed + side + 9) * 0.8) * bite
  ctx.beginPath()
  for (let i = 0; i <= across; i++) ctx.lineTo(-width / 2 + width * i / across, -height / 2 + edge(i, 1))
  for (let i = 1; i <= down; i++) ctx.lineTo(width / 2 + edge(i, 2), -height / 2 + height * i / down)
  for (let i = 1; i <= across; i++) ctx.lineTo(width / 2 - width * i / across, height / 2 + edge(i, 3))
  for (let i = 1; i < down; i++) ctx.lineTo(-width / 2 + edge(i, 4), height / 2 - height * i / down)
  ctx.closePath()
}

/** The finished picture as a torn photo on a dark, squared table. A new one is pulled in from the side. */
function drawCollage(ctx: Ctx, shot: Shot, sources: Sources, W: number, H: number): void {
  const photo = sources.scratch('super:photo', W, H)
  photo.ctx.drawImage(ctx.canvas, 0, 0)
  photo.tag = 'photo'
  const table = sources.scratch('super:table', W, H)
  if (table.tag !== 'table') {
    const cell = W / 9
    table.ctx.fillStyle = GRID.ground
    table.ctx.fillRect(0, 0, W, H)
    table.ctx.strokeStyle = GRID.line
    table.ctx.lineWidth = Math.max(1, W / 540)
    table.ctx.beginPath()
    for (let x = cell / 2; x < W; x += cell) { table.ctx.moveTo(x, 0); table.ctx.lineTo(x, H) }
    for (let y = cell / 2; y < H; y += cell) { table.ctx.moveTo(0, y); table.ctx.lineTo(W, y) }
    table.ctx.stroke()
    table.tag = 'table'
  }
  ctx.drawImage(table.canvas, 0, 0)

  const side = shot.index % 2 ? -1 : 1
  const pull = shot.index ? 1 - ease('out', shot.sinceMs / PULL_MS) : 0
  const width = W * 0.92
  const height = H * 0.58
  const bite = W * 0.007
  const edge = W * 0.06
  // The sheet with its shadow stays the same as long as the photo does.
  const paper = sources.scratch('super:paper', width + edge * 2, height + edge * 2)
  const tag = `${shot.index}`
  if (paper.tag !== tag) {
    const p = paper.ctx
    p.clearRect(0, 0, paper.width, paper.height)
    p.save()
    p.translate(paper.width / 2, paper.height / 2)
    p.shadowColor = 'rgba(0,0,0,0.55)'
    p.shadowBlur = W * 0.035
    p.shadowOffsetY = W * 0.012
    p.fillStyle = '#f3f0e8'
    torn(p, width, height, bite, shot.index * 7 + 1)
    p.fill()
    p.restore()
    paper.tag = tag
  }
  ctx.save()
  ctx.translate(W / 2 + side * pull * W * 0.55, H * 0.4)
  ctx.rotate((side * 1.6 + side * pull * 7) * Math.PI / 180)
  ctx.drawImage(paper.canvas, -paper.width / 2, -paper.height / 2)
  torn(ctx, width - bite * 5, height - bite * 5, bite * 0.8, shot.index * 7 + 3)
  ctx.clip()
  // A little larger than its frame, so the turn never shows its corners.
  const grow = Math.max(width / W, height / H) * 1.02
  ctx.drawImage(photo.canvas, -W * grow / 2, -H * grow * 0.46, W * grow, H * grow)
  // The words stand on its lower half.
  const shade = ctx.createLinearGradient(0, -height * 0.12, 0, height * 0.3)
  shade.addColorStop(0, 'rgba(12,13,17,0)')
  shade.addColorStop(1, 'rgba(12,13,17,0.62)')
  ctx.fillStyle = shade
  ctx.fillRect(-width / 2, -height / 2, width, height)
  ctx.restore()
}

/** The picture on screen: which one of the video it is and since when. */
export interface Shot { index: number; sinceMs: number }

/** Between the picture and the words; `shot` is null where the video has no picture. */
export function drawSuperGround(ctx: Ctx, captions: Captions, atMs: number, shot: Shot | null, sources: Sources, W: number, H: number): void {
  const { preset } = captions
  if (!captions.on || !captions.words.length || !isSuper(preset)) return
  const page = superPages(captions).find((one) => atMs >= one.startMs && atMs < one.endMs)
  ctx.save()
  if (page?.card) {
    ctx.fillStyle = CARD
    ctx.fillRect(0, 0, W, H)
  } else if (preset === 'kolase') {
    if (shot) drawCollage(ctx, shot, sources, W, H)
  } else if (page?.poster) {
    const shade = ctx.createLinearGradient(0, H * 0.12, 0, H * 0.5)
    shade.addColorStop(0, `${NAVY}00`)
    shade.addColorStop(0.75, `${NAVY}e6`)
    shade.addColorStop(1, NAVY)
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, W, H)
  } else if (VEIL[preset]) {
    ctx.fillStyle = `rgba(0,0,0,${VEIL[preset]})`
    ctx.fillRect(0, 0, W, H)
  }
  ctx.restore()
}

// ---------------------------------------------------------------- drawing

const NUMBER_INK = '#ff9f2e'
const HARSH_INK = '#ff4d4d'

interface Look { color: string; alpha?: number; scale?: number; shadow?: boolean; stroke?: number }

function stamp(ctx: Ctx, sources: Sources, item: Item, { color, alpha = 1, scale = 1, shadow = true, stroke = 0 }: Look): void {
  if (alpha <= 0) return
  const lineHeightPx = item.size * 1.3
  ctx.save()
  ctx.globalAlpha *= alpha
  drawWord(ctx, sources, { face: item.face, text: item.text, width: item.width, lineHeightPx, paint: { color, stroke, strokeColor: '#000000', shadow, italic: item.italic, scale: 1 } }, item.x, item.baseline - item.size * 0.35 - lineHeightPx / 2, scale)
  ctx.restore()
}

/** The letters of a word where they stand in it; a script whose letters join stays whole. */
function lettersOf(ctx: Ctx, item: Item): { text: string; x: number; width: number }[] {
  if (joinsLetters(item.text) || isRightToLeft(item.text)) return [{ text: item.text, x: item.x, width: item.width }]
  applyFace(ctx, item.face)
  let done = ''
  let x = 0
  return graphemes(item.text).map((text) => {
    done += text
    const to = textWidth(ctx, item.face, done)
    const letter = { text, x: item.x + x, width: to - x }
    x = to
    return letter
  })
}

/** One letter, moved by `dx`, `dy` and turned about its own middle. */
function letter(ctx: Ctx, item: Item, one: { text: string; x: number; width: number }, move: { dx?: number; dy?: number; turn?: number; alpha?: number; scale?: number }, color: string): void {
  const middle = item.size * 0.35
  ctx.save()
  ctx.globalAlpha *= clamp(move.alpha ?? 1, 0, 1)
  ctx.translate(one.x + one.width / 2 + (move.dx ?? 0), item.baseline - middle + (move.dy ?? 0))
  ctx.rotate(((move.turn ?? 0) * Math.PI) / 180)
  ctx.scale(move.scale ?? 1, move.scale ?? 1)
  applyFace(ctx, item.face)
  paintLine(ctx, item.face, one.text, -one.width / 2, middle, { color, stroke: 0, strokeColor: '#000000', shadow: false, italic: item.italic, scale: 1 })
  ctx.restore()
}

type Draw = (ctx: Ctx, captions: Captions, layout: SuperLayout, atMs: number, sources: Sources, W: number, H: number) => void

/** Outside `tegas` the hook doesn't wait for the voice: its first word is on the first frame and the rest right behind it. */
const HOOK_STEP_MS = 90
const comes = (page: SuperPage, word: CaptionWord) => (page.first ? Math.min(word.startMs, page.words.indexOf(word) * HOOK_STEP_MS) : word.startMs)
const isKey = (page: SuperPage, item: Item) => { const i = page.words.indexOf(item.word); return i >= page.key && i < page.keyTo }

/** Nothing moves: every word, the hook's too, is a plain cut on the moment it is said. The first is there from the start. */
const drawTegas: Draw = (ctx, captions, { page, items }, atMs, sources) => {
  for (const item of items) {
    if (atMs < (page.first && item.word === page.words[0] ? 0 : item.word.startMs)) continue
    stamp(ctx, sources, item, { color: page.card ? CARD_INK : isKey(page, item) ? captions.highlight : captions.style.color, shadow: false })
  }
}

const FADE_MS = 200
const drawCerita: Draw = (ctx, captions, { page, items }, atMs, sources) => {
  for (const item of items) {
    const since = atMs - comes(page, item.word)
    if (since < 0) continue
    stamp(ctx, sources, item, { color: isKey(page, item) ? captions.highlight : captions.style.color, alpha: page.first && item.word === page.words[0] ? 1 : 0.25 + 0.75 * ease('out', since / FADE_MS) })
  }
}

const GHOST = 0.34
const GHOST_MS = 300
const SETTLE_MS = 140
const drawKolase: Draw = (ctx, captions, { page, items }, atMs, sources) => {
  const ghost = page.first ? GHOST : GHOST * ease('out', (atMs - page.startMs) / GHOST_MS)
  for (const item of items) {
    const { word } = item
    const color = item.role === 'small' ? captions.style.color : numeric(word) ? NUMBER_INK : DENYING.has(bare(word.text)) || HARSH.has(bare(word.text)) || isKey(page, item) ? captions.highlight : captions.style.color
    const start = comes(page, word)
    const each = Math.min(420, Math.max(120, word.endMs - start)) / graphemes(item.text).length
    if (atMs >= start + each * graphemes(item.text).length + SETTLE_MS) { stamp(ctx, sources, item, { color }); continue }
    stamp(ctx, sources, item, { color: captions.style.color, alpha: ghost })
    if (atMs < start) continue
    lettersOf(ctx, item).forEach((one, i) => {
      const t = (atMs - start - i * each) / SETTLE_MS
      if (t < 0) return
      const left = 1 - ease('out', t)
      letter(ctx, item, one, { dy: -item.size * 0.1 * left, turn: -7 * left }, color)
    })
  }
}

const FLY_MS = 320
const FLY_STEP_MS = 34
const RISE_MS = 260
const LEAVE_MS = 140
const drawLabel: Draw = (ctx, captions, { page, items, size }, atMs, sources, W, H) => {
  ctx.save()
  ctx.globalAlpha *= clamp((page.endMs - atMs) / LEAVE_MS, 0, 1)
  const tags = items.filter((item) => item.role === 'tag')
  if (tags.length) {
    const [first] = tags
    const last = tags.at(-1)!
    const pad = first.size * 0.62
    const shown = page.first ? 1 : ease('out', (atMs - page.startMs) / 160)
    ctx.save()
    ctx.globalAlpha *= shown
    ctx.fillStyle = 'rgba(12,12,16,0.62)'
    roundedRect(ctx, first.x, first.baseline - first.size * 1.3, last.x + last.width - first.x + pad * 2, first.size * 1.9, first.size)
    ctx.fill()
    ctx.restore()
    for (const item of tags) stamp(ctx, sources, { ...item, x: item.x + pad }, { color: captions.style.color, alpha: shown, shadow: false })
  }
  for (const item of items) {
    if (item.role === 'tag') continue
    const start = comes(page, item.word)
    if (atMs < start) continue
    const letters = lettersOf(ctx, item)
    if (item.role === 'small') {
      const done = start + RISE_MS + letters.length * 18
      if (atMs >= done) { stamp(ctx, sources, item, { color: captions.highlight }); continue }
      ctx.save()
      // Each letter comes up from under its own line.
      ctx.beginPath()
      ctx.rect(0, item.baseline - item.size * 1.1, W, item.size * 1.42)
      ctx.clip()
      letters.forEach((one, i) => {
        const t = ease('out', (atMs - start - i * 18) / RISE_MS)
        letter(ctx, item, one, { dy: item.size * 1.2 * (1 - t), alpha: t }, captions.highlight)
      })
      ctx.restore()
      continue
    }
    const step = Math.min(FLY_STEP_MS, 280 / letters.length)
    // From the first frame the opening word is on its way in, so nothing starts on an empty picture.
    const since = atMs - start + (page.first && item.word === page.words[0] ? 200 : 0)
    if (since >= FLY_MS + step * letters.length) stamp(ctx, sources, item, { color: captions.style.color })
    else letters.forEach((one, i) => {
      const t = (since - i * step) / FLY_MS
      if (t <= 0) return
      const left = 1 - ease('out', t)
      letter(ctx, item, one, {
        dx: left * size * 0.5, dy: Math.sin(i * 1.15 + 0.6) * left * H * 0.055, turn: rough(i, 3) * 46 * left, alpha: t * 2.5, scale: 1 + 0.25 * left,
      }, captions.style.color)
    })
    const denied = page.words.slice(Math.max(0, page.key - 2), page.key).some((word) => DENYING.has(bare(word.text)))
    if (denied) {
      const t = ease('out', (atMs - start - 240) / 160)
      if (t <= 0) continue
      ctx.save()
      ctx.strokeStyle = captions.highlight
      ctx.lineCap = 'round'
      ctx.lineWidth = item.size * 0.075
      ctx.beginPath()
      ctx.moveTo(item.x - item.size * 0.06, item.baseline - item.size * 0.3)
      ctx.lineTo(item.x - item.size * 0.06 + (item.width + item.size * 0.12) * t, item.baseline - item.size * (0.3 + 0.1 * t))
      ctx.stroke()
      ctx.restore()
    }
  }
  ctx.restore()
}

const SHINE_MS = 520
const SHINE_EVERY_MS = 2200
const POSTER_INK = '#f4f1ea'
/** A band of light that crosses the letters of one word, left to right; `at` is how far along the line it is. */
function shine(ctx: Ctx, sources: Sources, item: Item, color: string, bandX: number, band: number): void {
  const pad = item.size * 0.3
  const lit = sources.scratch(`super:shine:${item.row}:${item.text}`, item.width + pad * 2, item.size * 1.5)
  const s = lit.ctx
  s.save()
  s.setTransform(1, 0, 0, 1, 0, 0)
  s.globalCompositeOperation = 'source-over'
  s.clearRect(0, 0, lit.width, lit.height)
  applyFace(s, item.face)
  paintLine(s, item.face, item.text, pad, item.size * 1.05, { color, stroke: 0, strokeColor: '#000000', shadow: false, italic: item.italic, scale: 1 })
  s.globalCompositeOperation = 'source-atop'
  const from = bandX - item.x + pad
  const light = s.createLinearGradient(from - band, 0, from + band, item.size * 0.5)
  light.addColorStop(0, 'rgba(255,255,255,0)')
  light.addColorStop(0.5, 'rgba(255,255,255,0.95)')
  light.addColorStop(1, 'rgba(255,255,255,0)')
  s.fillStyle = light
  s.fillRect(0, 0, lit.width, lit.height)
  s.restore()
  lit.tag = 'shine'
  ctx.drawImage(lit.canvas, item.x - pad, item.baseline - item.size * 1.05)
}

const drawBukti: Draw = (ctx, captions, { page, items, size }, atMs, sources, W) => {
  if (!page.poster) {
    for (const item of items) {
      if (atMs < comes(page, item.word)) continue
      const color = HARSH.has(bare(item.word.text)) ? HARSH_INK : isKey(page, item) ? captions.highlight : captions.style.color
      stamp(ctx, sources, item, { color, stroke: size * 0.085, shadow: true })
    }
    return
  }
  const gold = new Set(items.filter((item) => item.row === 0 || numeric(item.word) || isKey(page, item)).map((item) => item.row))
  let order = 0
  for (const row of new Set(items.map((item) => item.row))) {
    const mine = items.filter((item) => item.row === row)
    const golden = gold.has(row)
    const phase = golden ? (atMs - 350 - 260 * order++) % SHINE_EVERY_MS : -1
    const t = phase >= 0 ? phase / SHINE_MS : -1
    ctx.save()
    if (t >= 0 && t <= 1) {
      const swell = 1 + 0.03 * Math.sin(Math.PI * t)
      const middle = mine[0].baseline - mine[0].size * 0.36
      ctx.translate(W / 2, middle)
      ctx.scale(swell, swell)
      ctx.translate(-W / 2, -middle)
    }
    for (const item of mine) {
      if (t >= 0 && t <= 1) shine(ctx, sources, item, captions.highlight, W * (-0.05 + 1.1 * t), W * 0.12)
      else stamp(ctx, sources, item, { color: golden ? captions.highlight : POSTER_INK, shadow: false })
    }
    ctx.restore()
  }
}

const DRAWERS: Record<SuperStyle, Draw> = { tegas: drawTegas, cerita: drawCerita, kolase: drawKolase, label: drawLabel, bukti: drawBukti }

export function drawSuper(ctx: Ctx, captions: Captions, atMs: number, sources: Sources, W: number, H: number): void {
  const layout = superLayout(ctx, captions, atMs, sources, W, H)
  if (layout && isSuper(captions.preset)) DRAWERS[captions.preset](ctx, captions, layout, atMs, sources, W, H)
}
