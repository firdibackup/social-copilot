import type { ContentLanguage } from '../ai-language'
import type { BoostStory } from '../boost-script'
import type { ReelScene } from './options'
import type { ReelCard } from './reel-cards'
import { shownOf } from './spoken'

/**
 * The card of a scene, read from the writer's answer and held against the news: every number and name on it has to be
 * in the story. What the writer can't get right is made here from the scene's own words, so a scene always has a card.
 */

type Told = Pick<BoostStory, 'title' | 'summary' | 'article' | 'date' | 'source'>
type Line = Pick<ReelScene, 'voice' | 'onScreen'>
type Row = Extract<ReelCard, { kind: 'perbandingan' }>['rows'][number]

/** What fits in big letters. */
const LIMIT = { value: 14, label: 24, note: 60, name: 36, title: 32, item: 40, text: 70 } as const

const text = (value: unknown) => shownOf(typeof value === 'string' || typeof value === 'number' ? String(value) : '').replace(/["“”{}]/g, '').replace(/\s+/g, ' ').trim()
const plain = (value: string) => value.toLowerCase().replaceAll('’', "'")
const told = (story: Told) => [story.title, story.summary, story.article, story.date, story.source].join('\n')

// ---------------------------------------------------------------- numbers

const UNITS: Record<string, number> = {
  ribu: 1e3, rb: 1e3, thousand: 1e3, juta: 1e6, jt: 1e6, million: 1e6, miliar: 1e9, milyar: 1e9, billion: 1e9, triliun: 1e12, trillion: 1e12,
}
const NUMBER = /(\d[\d.,]*)(\s*%|\s+(?:persen|percent)\b)?(?:\s*(ribu|rb|thousand|juta|jt|million|miliar|milyar|billion|triliun|trillion)\b)?/giu
const RANGE = /(\d[\d.,]*)\s*(?:-|–|sampai|hingga|to)\s*(?:Rp\s*)?(\d[\d.,]*)\s*(ribu|rb|thousand|juta|jt|million|miliar|milyar|billion|triliun|trillion)\b/giu
const COUNTS = [
  ['satu', 'one'], ['dua', 'two'], ['tiga', 'three'], ['empat', 'four'], ['lima', 'five'], ['enam', 'six'], ['tujuh', 'seven'], ['delapan', 'eight'], ['sembilan', 'nine'],
  ['sepuluh', 'ten'], ['sebelas', 'eleven'], ['dua belas', 'twelve'],
]

/** What digits may mean: "12.100" is 12100 in Indonesian and 12.1 in English, "2,5" is two and a half in both. */
function readings(raw: string): number[] {
  const token = raw.replace(/[.,]+$/, '')
  const marks = token.match(/[.,]/g) ?? []
  if (!marks.length) return [Number(token)]
  const found: number[] = []
  if (/^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/.test(token)) found.push(Number(token.replace(/[.,]/g, '')))
  const last = Math.max(token.lastIndexOf('.'), token.lastIndexOf(','))
  const mark = token[last]
  if (marks.filter((one) => one === mark).length === 1) found.push(Number(`${token.slice(0, last).replace(/[.,]/g, '')}.${token.slice(last + 1)}`))
  return found.length ? found : [Number(token.replace(/[.,]/g, ''))]
}

/** Words that make a number less than exact. */
const ROUGHLY = String.raw`(?:lebih dari|di atas|kurang dari|di bawah|hampir|sekitar|kira-kira|more than|over|less than|under|nearly|almost|about|around)`
const ROUGH_BEFORE = new RegExp(String.raw`(?<!\p{L})${ROUGHLY}(?=\s+(?:Rp\s*|US\$\s*|\$\s*)?$)`, 'iu')

interface Amount { shown: string; values: number[]; percent: boolean; /** "lebih dari", or "" for an exact number. */ rough: string }
const amountsIn = (source: string): Amount[] => [...source.matchAll(NUMBER)].map((match) => {
  const [shown, raw, percent, unit] = match
  return {
    shown: shown.trim(), percent: Boolean(percent), values: readings(raw).map((value) => value * (unit ? UNITS[unit.toLowerCase()] : 1)),
    rough: source.slice(0, match.index).match(ROUGH_BEFORE)?.[0] ?? source.slice(match.index + shown.trimEnd().length).match(/^\s*(?:\+|lebih(?!\p{L}))/u)?.[0].trim() ?? '',
  }
})
const near = (one: number, other: number) => Math.abs(one - other) <= Math.abs(other) * 1e-9
const same = (one: Amount, other: Amount) => one.percent === other.percent && one.values.some((value) => other.values.some((known) => near(value, known)))

/** Numbers in `source` that the news doesn't have with that very value: "1,5 juta" isn't "15 juta", "5 persen" isn't "5". */
export function strangeAmounts(source: string, story: Told): string[] {
  const news = told(story)
  const known = [
    ...amountsIn(news),
    // "3,5 sampai 4 juta": the unit counts for both.
    ...[...news.matchAll(RANGE)].map(([shown, raw, , unit]): Amount => ({ shown, percent: false, rough: '', values: readings(raw).map((value) => value * UNITS[unit.toLowerCase()]) })),
  ]
  const words = plain(news)
  const spelled = ({ values: [value], percent }: Amount) => !percent && Boolean(COUNTS[value - 1]?.some((word) => new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'u').test(words)))
  return [...new Set(amountsIn(source).filter((amount) => !known.some((one) => same(amount, one)) && !spelled(amount)).map(({ shown }) => shown))]
}

// ---------------------------------------------------------------- names

const CALENDAR = /^(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|senin|selasa|rabu|kamis|jumat|sabtu|minggu|january|february|march|may|june|july|august|october|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|rp|usd|wib|wita|wit|i)$/i

/** Capitalised words the news doesn't have. The first word of a phrase is capitalised anyway, unless `all` of it is a name. */
export function strangeNames(source: string, story: Told, all = false): string[] {
  const news = new Set(plain(told(story)).split(/[^\p{L}\p{N}]+/u))
  return source.split(/(?<=[.!?:])\s+/).flatMap((phrase) => phrase.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .filter((word, index) => (all ? /^\p{L}{3}/u.test(word) : index > 0 && /^\p{Lu}/u.test(word)) && !CALENDAR.test(word) && !news.has(plain(word))))
}

// ---------------------------------------------------------------- numbers that changed

const CHANGE = /(?<!\p{L})(?:di)?(?:naik|naikkan|turun|turunkan|berubah|ubah|pangkas|dipangkas|melonjak|anjlok|menyusut|bertambah|berkurang|merosot|melambung|meningkat|menurun|rose|risen|rises|fell|falls|fallen|drop(?:s|ped)?|cut|increase[ds]?|decrease[ds]?|went (?:up|down)|goes (?:up|down)|changed)(?!\p{L})/iu
const MONEY = String.raw`(?:Rp\s*|US\$\s*|\$\s*)?`
const VALUE = String.raw`${MONEY}\d[\d.,]*(?:\s*%|\s+(?:persen|percent|ribu|thousand|juta|million|miliar|billion|triliun|trillion))?`
const SOME = String.raw`(?:(?:hanya|cuma|only|just)\s+)?((?:${ROUGHLY}\s+)?${VALUE})`
const FROM_TO = new RegExp(String.raw`(?<!\p{L})(?:(?<!(?:lebih|kurang)\s)dari|semula|sebelumnya|awalnya|from)\s+${SOME}([^.!?]{0,50}?)(?:menjadi|jadi|ke|kini|sekarang|to|now)\s+${SOME}`, 'giu')
const ONLY_TO = new RegExp(String.raw`(?<!\p{L})(?:menjadi|jadi|ke|to)\s+${SOME}`, 'iu')
const HAS_FROM = /(?<!\p{L})(?:(?<!(?:lebih|kurang)\s)dari|semula|sebelumnya|awalnya|tadinya|from|was|previously)(?!\p{L})[^.!?]*?\d/iu

export const sentencesOf = (line: string) => line.split(/(?<=[.!?])\s+/).filter(Boolean)

interface Change { from: string; to: string }
const tidy = (value: string) => value.replace(/[.,]+$/, '').trim()
/** The numbers a text says have changed, with where they came from. */
export const changesIn = (source: string): Change[] => sentencesOf(source).filter((sentence) => CHANGE.test(sentence))
  .flatMap((sentence) => [...sentence.matchAll(FROM_TO)].map(([, from, , to]) => ({ from: tidy(from), to: tidy(to) })))
  .filter(({ from, to }) => from !== to && amountsIn(from)[0]?.percent === amountsIn(to)[0]?.percent)

/** Scenes that say where a number went and not where it came from: the viewer can't tell up from down (QA, 28 Dec 2026). */
export function halfChanges(voice: string, story: Told): string[] {
  const said = amountsIn(voice)
  const open = sentencesOf(voice).flatMap((sentence) => {
    const to = CHANGE.test(sentence) && !HAS_FROM.test(sentence) ? sentence.match(ONLY_TO)?.[1] : undefined
    return to && to.replace(/\D/g, '').length > 1 ? [`"${tidy(to)}" tanpa nilai awalnya`] : []
  })
  const missing = changesIn(told(story)).flatMap(({ from, to }) => {
    const [before, after] = [amountsIn(from)[0], amountsIn(to)[0]]
    return said.some((one) => same(one, after)) && !said.some((one) => same(one, before)) ? [`tulis "dari ${from} jadi ${to}"`] : []
  })
  return [...new Set(missing.length ? missing : open)]
}

const valueOf = (shown: string) => Math.max(...(amountsIn(shown)[0]?.values ?? [0]))
const CLOCK = /(?<!\p{L})(?:wib|wita|wit|pukul|jam|am|pm|o'clock)(?!\p{L})|\d:\d\d/iu
/** Two things that can be compared: a time against a count, or a share against a sum, says nothing. */
const comparable = (from: string, to: string) => CLOCK.test(from) === CLOCK.test(to) && amountsIn(from)[0]?.percent === amountsIn(to)[0]?.percent
/** Which way it went is a sum, not an opinion. */
const directed = (row: Omit<Row, 'direction'>): Row => ({ ...row, direction: valueOf(row.to) < valueOf(row.from) ? 'turun' : 'naik' })

/** The comparison a scene's own words make, or null. */
export function changeCard({ voice, onScreen }: Line, language: ContentLanguage): ReelCard | null {
  const changes = changesIn(voice).filter(({ from, to }) => from.length <= LIMIT.value && to.length <= LIMIT.value).slice(0, 2)
  if (!changes.length) return null
  const label = onScreen.replace(/\S*\d\S*/g, ' ').replace(/(?<!\p{L})(?:rp|ribu|juta|persen|jadi|dari|ke|to|from)(?!\p{L})/giu, ' ').replace(/\s+/g, ' ').trim()
  const known = label.length >= 3 && label.length <= LIMIT.label ? label : language === 'en' ? 'The change' : 'Perubahannya'
  return { kind: 'perbandingan', rows: changes.map((change, index) => directed({ label: index ? (language === 'en' ? 'And' : 'Lalu') : known, ...change })) }
}

// ---------------------------------------------------------------- the card in the answer

const rowsOf = (value: unknown) => (Array.isArray(value) ? value : []) as (Record<string, unknown> | null)[]

/** The card as the writer gave it; null when it is none of the five, or a part is missing or too long. */
export function parseCard(value: unknown): ReelCard | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const fits = (part: string, max: number) => part.length > 0 && part.length <= max
  if (row.jenis === 'angka') {
    const [amount, label] = [text(row.nilai), text(row.keterangan)]
    return /\d/.test(amount) && fits(amount, LIMIT.value) && fits(label, LIMIT.note) ? { kind: 'angka', value: amount, label } : null
  }
  if (row.jenis === 'perbandingan') {
    const rows = rowsOf(row.baris).slice(0, 2).map((one) => ({ label: text(one?.label), from: text(one?.dari), to: text(one?.jadi) }))
    const good = rows.length > 0 && rows.every(({ label, from, to }) => fits(label, LIMIT.label) && fits(from, LIMIT.value) && fits(to, LIMIT.value) && /\d/.test(from) && /\d/.test(to) && from !== to && comparable(from, to))
    return good ? { kind: 'perbandingan', rows: rows.map(directed) } : null
  }
  if (row.jenis === 'nama') {
    const [name, note] = [text(row.nama), text(row.keterangan)]
    return fits(name, LIMIT.name) && fits(note, LIMIT.note) ? { kind: 'nama', name, note } : null
  }
  if (row.jenis === 'daftar') {
    const [title, items] = [text(row.judul), (Array.isArray(row.butir) ? row.butir : []).map(text).filter(Boolean).slice(0, 4)]
    return fits(title, LIMIT.title) && items.length > 1 && items.every((item) => fits(item, LIMIT.item)) ? { kind: 'daftar', title, items } : null
  }
  if (row.jenis === 'kalimat') {
    const [line, accent] = [text(row.teks), text(row.sorot)]
    return fits(line, LIMIT.text) ? { kind: 'kalimat', text: line, accent: accent && plain(line).includes(plain(accent)) ? accent : accentOf(line) } : null
  }
  return null
}

const partsOf = (card: ReelCard): string[] => card.kind === 'angka' ? [card.value, card.label]
  : card.kind === 'perbandingan' ? card.rows.flatMap(({ label, from, to }) => [label, from, to])
    : card.kind === 'nama' ? [card.name, card.note]
      : card.kind === 'daftar' ? [card.title, ...card.items] : [card.text]

const BEFORE_AFTER = /(?<!\p{L})(?:aslinya|asli|normalnya|normal|semula|sebelumnya|awalnya|tadinya|menjadi|jadi|dulu|kini|sekarang|diskon|potongan|original(?:ly)?|usual(?:ly)?|before|previously|was|now|discount(?:ed)?)(?!\p{L})/iu

/** Two prices side by side, "Rp35 ribu, bentuk bintang Rp70 ribu", are no change: an arrow between them would claim one. */
export function noChangeOnCard(card: ReelCard, story: Told): boolean {
  if (card.kind !== 'perbandingan') return false
  const lines = sentencesOf(told(story)).filter((line) => CHANGE.test(line) || BEFORE_AFTER.test(line)).flatMap(amountsIn)
  return card.rows.some(({ from, to }) => ![from, to].some((shown) => lines.some((one) => same(one, amountsIn(shown)[0]))))
}

/** Numbers the news only gives roughly, "lebih dari 100", that the card gives as exact. */
export function exactOnCard(card: ReelCard, story: Told): string[] {
  const news = amountsIn(told(story))
  const shown = partsOf(card).flatMap(amountsIn)
  return [...new Set(shown.flatMap((amount) => {
    const known = news.filter((one) => same(one, amount))
    const rough = known.length > 0 && known.every((one) => one.rough) && !shown.some((one) => one.rough && same(one, amount))
    return rough ? [`${known[0].rough} ${amount.shown}`] : []
  }))]
}

/** Every number and name on the card that the news doesn't have. */
export function strangeOnCard(card: ReelCard, story: Told): string[] {
  const parts = partsOf(card)
  // "3 langkah" over three steps counts what is on the card itself.
  const counted = card.kind === 'daftar' ? String(card.items.length) : ''
  return [...new Set([
    ...parts.flatMap((part) => strangeAmounts(part, story)).filter((amount) => amount !== counted),
    ...parts.flatMap((part) => strangeNames(part, story)),
    ...(card.kind === 'nama' ? strangeNames(card.name, story, true) : []),
  ])]
}

/** The big numbers on a card that its own scene doesn't say: "naik Rp2.000" over a card of Rp40.000 contradicts itself. */
export function unsaidOnCard(card: ReelCard, { voice, onScreen }: Line): string[] {
  const big = card.kind === 'angka' ? [card.value] : card.kind === 'perbandingan' ? card.rows.flatMap(({ from, to }) => [from, to]) : []
  return big.flatMap((value) => strangeAmounts(value, { title: voice, summary: onScreen, article: '', date: '', source: '' }))
}

// ---------------------------------------------------------------- a card from the scene's own words

/** The number in a line, else its last word: what the eye should land on. */
const accentOf = (line: string) => line.match(new RegExp(VALUE, 'iu'))?.[0].replace(/[.,]+$/, '') ?? line.replace(/[.!?]+$/, '').split(' ').at(-1) ?? ''
/** The first part of what is said that makes sense by itself. */
function clause(voice: string, max: number): string {
  const [sentence = ''] = sentencesOf(voice)
  const whole = sentence.replace(/[.!]+$/, '')
  if (whole.length <= max) return whole
  const parts = whole.split(/[,;:]\s+/)
  return parts.filter((part) => part.length <= max && part.split(' ').length > 2).sort((a, b) => b.length - a.length)[0] ?? `${whole.slice(0, max - 1).replace(/\s+\S*$/, '')}…`
}
const upper = (line: string) => line.charAt(0).toUpperCase() + line.slice(1)

/** A card of another kind than `avoid`, from words already checked against the news. */
export function plainCard({ voice, onScreen }: Line, avoid?: ReelCard['kind']): ReelCard {
  const line = upper(onScreen || clause(voice, LIMIT.text))
  if (avoid !== 'kalimat') return { kind: 'kalimat', text: line, accent: accentOf(line) }
  return { kind: 'nama', name: line.length <= LIMIT.name ? line : clause(voice, LIMIT.name), note: upper(clause(voice, LIMIT.note)) }
}

/** The scene's card, never of the kind next to it. */
export const cardFor = (scene: Line & Pick<ReelScene, 'card'>, neighbours: readonly (ReelCard | null | undefined)[]): ReelCard => {
  const near = neighbours.flatMap((card) => card?.kind ?? [])
  if (scene.card && !near.includes(scene.card.kind)) return scene.card
  const other = plainCard(scene, near.includes('kalimat') ? 'kalimat' : undefined)
  return near.includes(other.kind) && scene.card ? scene.card : other
}
