import type { BoostStory } from '../boost-script'
import { shownOf } from './spoken'

/** A script held against its story: which numbers and names it has no right to, and whose they are. */

export type Told = Pick<BoostStory, 'title' | 'summary' | 'article' | 'date' | 'source'>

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

/** Names one of several groups: with it a scene doesn't speak for them all. */
const GROUP = /(?<!\p{L})(?:batas (?:bawah|atas)|tarif (?:bawah|atas)|jarak \p{L}+|zona|golongan|kelas|tipe|rute|wilayah|kategori|roda (?:dua|empat)|minim(?:al|um)|maksim(?:al|um)|terendah|tertinggi|(?:lower|upper) (?:limit|bound)|short|long|zone|class|type|minimum|maximum)(?!\p{L})/iu

/**
 * Changes the news gives in one breath with a changed number in `source`, that `source` leaves out without saying which
 * group it is about: "Tarif turun" while the fare for longer rides went up (QA, 28 Dec 2026).
 */
export function hiddenChanges(source: string, story: Told): string[] {
  if (GROUP.test(source)) return []
  const said = amountsIn(source)
  const has = (shown: string) => said.some((one) => same(one, amountsIn(shown)[0]))
  const money = (shown: string) => /rp|\$/i.test(shown)
  return [...new Set([story.summary, ...story.article.split('\n')].flatMap((line) => {
    const told = sentencesOf(line).map(changesIn)
    return told.flatMap((changes, at) => changes.filter(({ to }) => has(to)).flatMap((change) =>
      told.slice(Math.max(0, at - 1), at + 2).flat().filter(({ to }) => !has(to) && money(to) === money(change.to) && amountsIn(to)[0]?.percent === amountsIn(change.to)[0]?.percent)
        .map(({ from, to }) => `dari ${from} jadi ${to}`)))
  }))]
}

// ---------------------------------------------------------------- whose number it is

const SAYS = /(?<!\p{L})(?:menurut|kata|katanya|ujar(?:nya)?|ucap(?:nya)?|tutur(?:nya)?|ungkap(?:nya)?|imbuh(?:nya)?|jelas (?:dia|\p{Lu}\p{L}+)|kisah(?:nya)?|cerita(?:nya)?|akunya|mengaku|menyebut(?:kan)?|mengatakan|mengungkapkan|mengklaim|klaim|bercerita|perkiraan|memperkirakan|memprediksi|survei|riset|studi|jajak pendapat|polling|according to|says?|said|claims?|claimed|estimate[sd]?|survey|study|poll)(?!\p{L})/u
/** Sentences, with one that runs on inside quotation marks kept whole, so what follows the quote still counts for it. */
const passagesOf = (story: Told) => [story.summary, ...story.article.split('\n')].flatMap((line) => {
  const passages: string[] = []
  let open = false
  for (const sentence of sentencesOf(line)) {
    if (open) passages[passages.length - 1] += ` ${sentence}`
    else passages.push(sentence)
    if ((sentence.match(/["“”]/g) ?? []).length % 2) open = !open
  }
  return passages
})
const inner = (line: string) => line.charAt(0).toLowerCase() + line.slice(1)
const weighty = (source: string) => [...source.matchAll(new RegExp(String.raw`(?:Rp\s*|US\$\s*|\$\s*)\d[\d.,]*(?:\s*(?:ribu|juta|miliar|triliun|thousand|million|billion|trillion))?|\d[\d.,]*(?:\s*%|\s+(?:persen|percent|ribu|juta|miliar|triliun|thousand|million|billion|trillion)(?!\p{L}))`, 'giu'))].flatMap(([shown]) => amountsIn(shown))

/** Sums and shares in `source` that the news only ever gives as somebody's words. */
export function claimedAmounts(source: string, story: Told): string[] {
  const passages = passagesOf(story).map((line) => ({ says: SAYS.test(inner(line)), amounts: amountsIn(line) }))
  return [...new Set(weighty(source).filter((amount) => {
    const told = passages.filter(({ amounts }) => amounts.some((one) => same(one, amount)))
    return told.length > 0 && told.every(({ says }) => says)
  }).map(({ shown }) => shown))]
}

/** Does the text name who the number is from? The outlet that reports it isn't. */
export function namesOwner(source: string, owner: string | undefined, story: Told): boolean {
  const outlet = story.source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const line = source.replace(new RegExp(`(?:menurut|kata|tulis|according to|says?|said)?\\s*${outlet}`, 'giu'), ' ')
  const names = (owner ?? '').split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2)
  return names.length ? names.some((word) => plain(line).includes(plain(word))) : SAYS.test(inner(line.trim()))
}

// ---------------------------------------------------------------- what the story does not have

/** Digits only, without the zeros behind them: "Rp1.500.000", "1,5" and "1,50" all start as "15". */
const digitsOf = (text: string) => text.replace(/\D/g, '')
const numbersIn = (text: string) => (text.match(/\d[\d.,:]*/g) ?? []).map(digitsOf).filter(Boolean)

/** Numbers of two digits and up that the story doesn't have. A single digit is usually a count ("3 hal"). */
export function unknownNumbers(text: string, story: Told): string[] {
  const known = numbersIn([story.title, story.summary, story.article, story.date].join(' '))
  const same = (wanted: string) => known.some((number) => number === wanted || number.replace(/0+$/, '') === wanted.replace(/0+$/, ''))
  return [...new Set(numbersIn(text).filter((number) => number.length > 1 && !same(number)))]
}

const UNKNOWN = /\b(?:(?:belum|tidak|tak)\s+(?:\p{L}+\s+)?(?:(?:disebut|menyebut|dirinci|merinci)(?:kan)?|dijelaskan|menjelaskan|diumumkan|mengumumkan|diketahui|ada (?:keterangan|kabar|informasi|kepastian))|belum (?:jelas|pasti)|(?:hasn't|has not|haven't|have not|doesn't|does not|didn't|did not|yet to)\s+(?:\p{L}+\s+)?(?:say|said|name|named|mention\p{L}*|disclose\p{L}*|give|given|reveal\p{L}*|confirm\p{L}*|specif\p{L}*)|unclear|unknown|undisclosed|not (?:yet )?(?:been )?(?:known|disclosed|mentioned|specified|announced))(?!\p{L})/iu
const ABOUT_NEWS = /(?<!\p{L})(?:berita|beritanya|artikel(?:nya)?|laporan(?:nya)?|sumber(?:nya)?|media(?:nya)?|kabar(?:nya)?|the (?:story|article|report|news|outlet))(?!\p{L})[^.!?]{0,40}$/iu

/** Sentences on what the news leaves out. Only the news itself may say that something isn't known yet. */
export const isSilence = (sentence: string, story: Told) => {
  const line = shownOf(sentence).replaceAll('’', "'")
  const found = line.match(UNKNOWN)
  return Boolean(found) && (ABOUT_NEWS.test(line.slice(0, found!.index)) || !UNKNOWN.test(`${story.summary} ${story.article}`.replaceAll('’', "'")))
}
