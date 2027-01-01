/**
 * Emoji and writing systems beyond the project's own font. The same Noto families (SIL OFL 1.1) are loaded in the
 * browser and on the server, only for a text that needs them, so the preview and the file show the same letters.
 * `coverage.json` says which characters each one really has: what none has is warned about before the render.
 * Pure: safe on both sides.
 */
import coverage from './coverage.json'

type Family = keyof typeof coverage

export const EMOJI_FAMILY = 'Noto Color Emoji'

/** The families that come in one weight only. */
const ONE_WEIGHT = new Set<string>([EMOJI_FAMILY, 'Noto Sans Symbols 2'])
export const fallbackWeight = (name: string, weight: number) => (!ONE_WEIGHT.has(name) && weight >= 600 ? 700 : 400)

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter() : null
/** Characters as a reader sees them: a flag or a family emoji is one. */
export const graphemes = (text: string): string[] =>
  segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text)

const tables = new Map<Family, number[]>()

/** Starts and ends (exclusive) of the family's runs of characters, ascending. */
function runs(family: Family): number[] {
  let found = tables.get(family)
  if (!found) {
    const parts = coverage[family].split(',')
    found = []
    let at = 0
    for (let i = 0; i < parts.length; i += 2) {
      const start = at + parseInt(parts[i], 36)
      at = start + parseInt(parts[i + 1], 36)
      found.push(start, at)
    }
    tables.set(family, found)
  }
  return found
}

export function hasCharacter(family: Family, code: number): boolean {
  const list = runs(family)
  let low = 0
  let high = list.length
  // How many run edges are at or before `code`: odd means inside a run.
  while (low < high) {
    const middle = (low + high) >> 1
    if (list[middle] <= code) low = middle + 1
    else high = middle
  }
  return low % 2 === 1
}

/** Joiners, direction marks, variation selectors, tags and skin tones draw nothing by themselves. */
const SILENT = /^[\s\p{Cc}\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFE00-\uFE0F\u{E0000}-\u{E007F}\u{1F3FB}-\u{1F3FF}]$/u
/** Every Google Font of the catalogue has these: Latin and everyday punctuation. */
const inOwnFont = (code: number) => code < 0x180 || (code >= 0x2010 && code <= 0x2027) || code === 0x20ac || code === 0x2122
const isEmoji = (grapheme: string) => /\p{Emoji_Presentation}|\p{Regional_Indicator}|\u20E3|\p{Extended_Pictographic}\uFE0F/u.test(grapheme)

export interface ScriptNeeds {
  /** Fallback families, in the order they are tried after the text's own font. */
  families: string[]
  /** Characters none of the fonts has, each once. */
  missing: string[]
}

const NONE: ScriptNeeds = { families: [], missing: [] }
const seen = new Map<string, ScriptNeeds>()

/** Japanese, Chinese and Korean share characters that each draws its own way; the rest of the text says which. */
function hanOrder(text: string): Family[] {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return ['Noto Sans JP', 'Noto Sans SC', 'Noto Sans KR']
  if (/\p{Script=Hangul}/u.test(text)) return ['Noto Sans KR', 'Noto Sans SC', 'Noto Sans JP']
  return ['Noto Sans SC', 'Noto Sans JP', 'Noto Sans KR']
}

export function scriptNeeds(text: string): ScriptNeeds {
  // Most texts are Latin only, and keep exactly the font they had.
  if (/^[\x00-\u017F\u2010-\u2027\u20AC\u2122]*$/.test(text)) return NONE
  let found = seen.get(text)
  if (found) return found

  const order: Family[] = ['Noto Sans', 'Noto Sans Arabic', ...hanOrder(text), 'Noto Sans Symbols', 'Noto Sans Symbols 2', EMOJI_FAMILY]
  const used = new Set<Family>()
  const missing = new Set<string>()
  let emoji = false
  for (const grapheme of graphemes(text)) {
    const codes = Array.from(grapheme).filter((char) => !SILENT.test(char)).map((char) => char.codePointAt(0)!)
    if (isEmoji(grapheme)) {
      emoji = true
      if (codes.some((code) => !hasCharacter(EMOJI_FAMILY, code))) missing.add(grapheme)
      continue
    }
    for (const code of codes) {
      if (inOwnFont(code)) continue
      const family = order.find((name) => hasCharacter(name, code))
      if (family) used.add(family)
      else missing.add(grapheme)
    }
  }
  // Emoji first: the symbol fonts have black-and-white versions of some.
  const families = [...(emoji ? [EMOJI_FAMILY] : []), ...order.filter((name) => used.has(name) && !(emoji && name === EMOJI_FAMILY))]
  found = { families, missing: [...missing] }
  // A text being typed asks again on every key.
  if (seen.size > 500) seen.clear()
  seen.set(text, found)
  return found
}

/** A sign that is plain text unless the mark after it asks for the picture: ❤️ ✈️ ⚠️. */
const PICTURED = /^(?!\p{Emoji_Presentation})\p{Extended_Pictographic}\uFE0F/u

export interface Run { text: string; picture: boolean }

/**
 * The text cut where a sign has to come from the emoji font: a canvas takes it from the first font that has the sign,
 * and the text's own often has it in black and white. `null` when nothing has to be cut.
 */
export function pictureRuns(text: string): Run[] | null {
  if (!text.includes('\uFE0F')) return null
  const runs: Run[] = []
  for (const grapheme of graphemes(text)) {
    const picture = PICTURED.test(grapheme)
    const run = runs.at(-1)
    if (run && run.picture === picture) run.text += grapheme
    else runs.push({ text: grapheme, picture })
  }
  return runs.some((run) => run.picture) ? runs : null
}

/** Whether the text reads from right to left: its first letter is Arabic or Hebrew. */
export const isRightToLeft = (text: string) => /^[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text.match(/\p{L}/u)?.[0] ?? '')

/** A canvas lays a line out left to right; marks at both ends make its punctuation follow the Arabic. */
export const directed = (line: string, rightToLeft: boolean) => (rightToLeft && line ? `\u200F${line}\u200F` : line)

/**
 * The words of one line from left to right. Words that read the other way than their page keep their own order
 * among themselves: an Arabic phrase in an Indonesian line, or a brand name in an Arabic one.
 */
export function visualOrder<T extends { text: string }>(words: readonly T[], rightToLeft: boolean): T[] {
  const runs: { rtl: boolean; words: T[] }[] = []
  for (const word of words) {
    // Numbers and emoji go with the page.
    const rtl = /\p{L}/u.test(word.text) ? isRightToLeft(word.text) : rightToLeft
    const run = runs.at(-1)
    if (run?.rtl === rtl) run.words.push(word)
    else runs.push({ rtl, words: [word] })
  }
  const ordered = runs.map((run) => (run.rtl ? [...run.words].reverse() : run.words))
  return (rightToLeft ? ordered.reverse() : ordered).flat()
}

/** Letters that join: space between them would tear the word apart. */
export const joinsLetters = (text: string) => /\p{Script=Arabic}/u.test(text)

const GENERIC = /,\s*(sans-serif|serif|cursive|monospace)$/

/** `family` (a CSS font-family value) with the fallbacks before its generic one, where they can still be reached. */
export function withFallbacks(family: string, fallbacks: readonly string[]): string {
  if (!fallbacks.length) return family
  const extra = fallbacks.map((name) => `'${name}'`).join(', ')
  return GENERIC.test(family) ? family.replace(GENERIC, `, ${extra}, $1`) : `${family}, ${extra}`
}
