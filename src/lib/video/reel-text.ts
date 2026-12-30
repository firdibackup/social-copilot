/** The script of a reel as text: a line a sentence, "# " before a chapter mark. Shared by the script screen and the server. */

export interface NarrationLine { text: string; /** A chapter mark: spoken, and shown large. */ chapter: boolean }

/** How long a reel may be told, in spoken words and in what they take to read out. The owner's own two, 30 Dec 2026, and a longer one. */
export const REEL_LENGTHS = {
  ringkas: { words: [116, 134], seconds: [40, 50] },
  lengkap: { words: [170, 240], seconds: [60, 90] },
  panjang: { words: [280, 420], seconds: [100, 160] },
} as const
export type ReelLength = keyof typeof REEL_LENGTHS
export const REEL_LENGTH_NAMES = Object.keys(REEL_LENGTHS) as ReelLength[]
export const isReelLength = (value: unknown): value is ReelLength => REEL_LENGTH_NAMES.some((name) => name === value)

/** What the voices read in a second, their pauses cut. */
const WORDS_PER_SECOND = 2.8
/** Under the three minutes a project may last, because this is an estimate. */
const SECONDS_MAX = 170
const WORDS_LEAST = 40
const LINES_LEAST = 4
/** One spoken line at a time goes to the voice, with room for its spelled-out numbers. */
const LINE_MAX = 300
export const SCRIPT_MAX = 6000

const CHAPTER_WORDS = 6
export const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length

/** How many words a whole number is read as: 2016 is "dua ribu enam belas". */
function numberWords(n: number): number {
  if (n < 12) return n ? 1 : 0
  if (n < 20) return 2
  if (n < 100) return 2 + numberWords(n % 10)
  if (n < 1000) return (n < 200 ? 1 : 2) + numberWords(n % 100)
  if (n < 2000) return 1 + numberWords(n % 1000)
  const size = n < 1e6 ? 1e3 : n < 1e9 ? 1e6 : n < 1e12 ? 1e9 : 1e12
  return n < 1e15 ? numberWords(Math.floor(n / size)) + 1 + numberWords(n % size) : 20
}
/** "17,2" is read as four words, "2.000.000" as two. */
function figureWords(figure: string): number {
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(figure)) return numberWords(Number(figure.replace(/\D/g, '')))
  const [whole, ...rest] = figure.split(/[.,]/)
  return Math.max(1, numberWords(Number(whole))) + (rest.join('') ? 1 + rest.join('').length : 0)
}

/** How many words are really spoken: a number counts as what it is read as. */
export const spokenWords = (text: string) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word))
  .reduce((sum, word) => sum + (/\d/.test(word) ? (word.match(/\d+(?:[.,]\d+)*/g) ?? []).reduce((all, one) => all + figureWords(one), 0) + (/[\p{L}%]/u.test(word) ? 1 : 0) : 1), 0)
export const spokenSeconds = (text: string) => Math.round(spokenWords(text) / WORDS_PER_SECOND)

/** The lines somebody approved, word for word: only the marks that would break the voice's own markers are left out. */
export const scriptLines = (text: string): NarrationLine[] => text.normalize('NFC').split('\n').flatMap((row): NarrationLine[] => {
  const line = row.replace(/[{}|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim()
  const said = line.replace(/^#+\s*/, '')
  if (!/[\p{L}\p{N}]/u.test(said)) return []
  // A chapter of a whole sentence is a sentence.
  if (line.startsWith('#') && wordsIn(said) <= CHAPTER_WORDS) return [{ text: said, chapter: true }]
  return (said.length > LINE_MAX ? said.split(/(?<=[.!?…])\s+/) : [said]).map((one) => ({ text: one, chapter: false }))
})
export const scriptText = (lines: readonly NarrationLine[]) => lines.map(({ text, chapter }) => (chapter ? `# ${text}` : text)).join('\n')

export type ScriptProblem = 'script_short' | 'script_long' | 'script_line'
/** Why no video can be made of this text, or null. */
export function scriptProblem(text: string): ScriptProblem | null {
  const lines = scriptLines(text)
  const said = lines.map((line) => line.text).join(' ')
  if (text.length > SCRIPT_MAX || spokenSeconds(said) > SECONDS_MAX) return 'script_long'
  if (lines.length < LINES_LEAST || spokenWords(said) < WORDS_LEAST) return 'script_short'
  return lines.some((line) => line.text.length > LINE_MAX) ? 'script_line' : null
}

/** What the worker hands over for approval. `thin`: the story had too little for the length that was asked for, and nothing was made up to fill it. */
export interface ReelDraft { text: string; length: ReelLength; thin: boolean }
export function readDraft(value: unknown): ReelDraft | null {
  const { text, length, thin } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  return typeof text === 'string' && text ? { text, length: isReelLength(length) ? length : 'lengkap', thin: thin === true } : null
}
