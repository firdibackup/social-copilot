/**
 * One line, two readings: "{Rp2,485 juta|dua koma empat delapan lima juta rupiah}" is shown as its first half and
 * spoken as its second. Pure. Rules by the Writing Partner (Shared/carousely/video-editor/naskah/PROMPT-REELS.md).
 */

const MARK = /\{([^{}|]+)\|([^{}|]+)\}/g
const UNITS = ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas']
const SCALES: [number, string][] = [[1e12, 'triliun'], [1e9, 'miliar'], [1e6, 'juta'], [1000, 'ribu']]

/** A marker the model broke (not closed, not opened, half empty) down to its shown half: no brace or bar ever reaches the viewer. */
const withoutBroken = (line: string) => line.replace(/\{([^{}|]*)\|[^{}.!?\n]*\}?/g, '$1').replace(/\|[^{}|.!?\n]*\}/g, '').replace(/[{}|]/g, '')

export const shownOf = (line: string) => withoutBroken(line.replace(MARK, '$1'))
/** Whether a brace or bar stands outside a whole marker. */
export const brokenMark = (line: string) => /[{}|]/.test(line.replace(MARK, ''))
export const spokenOf = (line: string) => line.replace(MARK, '$2')

/** 2836 → "dua ribu delapan ratus tiga puluh enam". */
export function numberWords(value: number): string {
  if (value < 12) return UNITS[value]
  if (value < 20) return `${UNITS[value - 10]} belas`
  const [size, name] = value < 100 ? [10, 'puluh'] : value < 1000 ? [100, 'ratus'] : SCALES.find(([scale]) => value >= scale)!
  const head = Math.floor(value / size)
  const rest = value % size
  const start = head === 1 && (size === 100 || size === 1000) ? `se${name}` : `${numberWords(head)} ${name}`
  return rest ? `${start} ${numberWords(rest)}` : start
}

/** How each number in `text` is read: a dot groups thousands, a comma is followed by single digits. */
export function readNumbers(text: string): string[] {
  // "07.00" is said as "tujuh".
  return [...text.replace(/\b(\d{1,2})[.:]00\b/g, '$1').matchAll(/(\d+(?:\.\d{3})*)(?:,(\d+))?/g)].map(([, whole, decimals]) => {
    const start = numberWords(Number(whole.replaceAll('.', '')))
    return decimals ? `${start} koma ${[...decimals].map((digit) => UNITS[Number(digit)]).join(' ')}` : start
  })
}

/** Whether a marker's spoken half says every number of its shown half, in that order. */
function readsRight(shown: string, spoken: string): boolean {
  const said = spoken.toLowerCase()
  let from = 0
  for (const words of readNumbers(shown)) {
    const found = said.indexOf(words, from)
    if (found < 0) return false
    from = found + words.length
  }
  return (!shown.includes('Rp') || said.includes('rupiah')) && (!shown.includes('%') || said.includes('persen'))
}

/** The markers whose spoken half says another number than the one shown. */
export const misread = (line: string): string[] => [...line.matchAll(MARK)].filter(([, shown, spoken]) => !readsRight(shown, spoken)).map(([mark]) => mark)

/** Broken or misread markers become their shown half, which the voice reads by itself: never a number the subtitle doesn't show. */
export function repairSpoken(line: string): string {
  const marks: string[] = []
  const kept = line.replace(MARK, (mark, shown: string, spoken: string) => readsRight(shown, spoken) ? `\u0000${marks.push(mark) - 1}\u0000` : shown)
  return withoutBroken(kept).replace(/\u0000(\d+)\u0000/g, (_, index: string) => marks[Number(index)])
}
