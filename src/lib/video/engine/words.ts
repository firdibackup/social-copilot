/**
 * Word times for subtitles. Pure. A speech engine reports words without punctuation, and a script may be read
 * differently from how it is written ("Rp25.000" / "dua puluh lima ribu"); both are lined up with the written text.
 */
import type { CaptionWord } from '../doc'

/** A word as it is compared: no capitals, no punctuation. */
export const bare = (word: string) => word.toLocaleLowerCase('id-ID').replace(/[^\p{L}\p{N}]+/gu, '')

/** Puts the spoken words' times on the words of `text` as written, punctuation included. */
export function alignBoundaries(text: string, spoken: readonly CaptionWord[]): CaptionWord[] {
  const tokens = [...text.matchAll(/\S+/g)].map((match) => ({ text: match[0], start: match.index, end: match.index + match[0].length }))
  const lower = text.toLocaleLowerCase('id-ID')
  const words: (CaptionWord & { first: number; last: number })[] = []
  let cursor = 0
  for (const word of spoken) {
    const found = lower.indexOf(word.text.toLocaleLowerCase('id-ID'), cursor)
    const previous = words.at(-1)
    if (found < 0 || !word.text) {
      // Read in a way the text doesn't show: the word before stays lit a little longer.
      if (previous) previous.endMs = Math.max(previous.endMs, word.endMs)
      continue
    }
    cursor = found + word.text.length
    const first = tokens.findIndex((token) => found >= token.start && found < token.end)
    const last = tokens.findIndex((token) => cursor > token.start && cursor <= token.end)
    if (first < 0) continue
    if (previous && first <= previous.last) {
      previous.endMs = Math.max(previous.endMs, word.endMs)
      previous.last = Math.max(previous.last, last)
    } else {
      words.push({ ...word, first, last: Math.max(first, last) })
    }
  }
  // Words nobody said (a dash, an emoji) stay with their neighbour.
  return words.map((word, i) => {
    const from = i === 0 ? 0 : word.first
    const to = i === words.length - 1 ? tokens.length - 1 : Math.max(word.last, words[i + 1].first - 1)
    return { text: tokens.slice(from, to + 1).map((token) => token.text).join(' '), startMs: word.startMs, endMs: word.endMs }
  })
}

/**
 * The written words of a line, timed by how it was read. Words both versions share anchor the rest; between two
 * anchors the time is shared by word length. Also for a subtitle line the owner has edited.
 */
export function retimeWords(spoken: readonly CaptionWord[], written: string): CaptionWord[] {
  const target = written.split(/\s+/).filter(Boolean)
  if (!target.length || !spoken.length) return []
  const a = spoken.map((word) => bare(word.text))
  const b = target.map(bare)
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] = a[i] && a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const out: CaptionWord[] = []
  const share = (words: string[], startMs: number, endMs: number) => {
    const total = words.reduce((sum, word) => sum + word.length, 0)
    let at = startMs
    for (const word of words) {
      const next = at + ((endMs - startMs) * word.length) / total
      out.push({ text: word, startMs: Math.round(at), endMs: Math.round(next) })
      at = next
    }
  }
  let i = 0
  let j = 0
  let fromA = 0
  let fromB = 0
  const gap = (toA: number, toB: number) => {
    const words = target.slice(fromB, toB)
    if (!words.length) {
      // Said but not written, "US$2 juta" read with "dolar Amerika": the word before stays on while the voice goes on.
      const last = out.at(-1)
      if (last && toA > fromA) last.endMs = Math.max(last.endMs, spoken[toA - 1].endMs)
      return
    }
    const startMs = fromA < spoken.length ? spoken[fromA].startMs : spoken.at(-1)!.endMs
    const endMs = toA > fromA ? spoken[toA - 1].endMs : spoken[Math.min(toA, spoken.length - 1)].startMs
    if (endMs - startMs >= words.length * 60) return share(words, startMs, endMs)
    // Words that were written but not read: they appear with the word before.
    const last = out.pop()
    if (last) return share([last.text, ...words], last.startMs, Math.max(last.endMs, endMs))
    share(words, spoken[0].startMs, spoken[0].endMs)
  }
  while (i < a.length && j < b.length) {
    if (a[i] && a[i] === b[j]) {
      gap(i, j)
      // Before the first written word, the voice may already be saying something: it is on from there.
      out.push({ text: target[j], startMs: out.length ? spoken[i].startMs : spoken[0].startMs, endMs: spoken[i].endMs })
      fromA = ++i
      fromB = ++j
    } else if (table[i + 1][j] >= table[i][j + 1]) i++
    else j++
  }
  gap(a.length, b.length)
  return out
}
