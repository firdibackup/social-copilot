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

/** One message of the chat beside the script. `change`: what the script was and what that answer made of it, kept only on the latest one that changed it. */
export interface ScriptTurn { from: 'owner' | 'mimo'; text: string; change?: { before: string; after: string }; /** Numbers and names in the new text that its story lacks. */ unsure?: string[] }
export const CHAT_MESSAGE_MAX = 1000
const TURNS_MAX = 30
const words = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '')

export function readTurns(value: unknown): ScriptTurn[] {
  return (Array.isArray(value) ? value : []).slice(-TURNS_MAX).flatMap((one): ScriptTurn[] => {
    const { from, text, change, unsure } = (typeof one === 'object' && one !== null ? one : {}) as Record<string, unknown>
    if (from !== 'owner' && from !== 'mimo') return []
    const { before, after } = (typeof change === 'object' && change !== null ? change : {}) as Record<string, unknown>
    const names = (Array.isArray(unsure) ? unsure : []).flatMap((name) => words(name, 80) || []).slice(0, 10)
    return [{
      from, text: words(text, CHAT_MESSAGE_MAX * 2),
      ...(typeof before === 'string' && typeof after === 'string' && { change: { before: words(before, SCRIPT_MAX), after: words(after, SCRIPT_MAX) } }),
      ...(names.length > 0 && { unsure: names }),
    }]
  })
}

/** The lines of a script that weren't in the one before it. */
export function newLines(before: string, after: string): Set<string> {
  const old = new Set(before.split('\n'))
  return new Set(after.split('\n').filter((line) => line.trim() && !old.has(line)))
}

/** What the worker hands over for approval. `thin`: the story had too little for the length that was asked for, and nothing was made up to fill it. */
export interface ReelDraft { text: string; length: ReelLength; thin: boolean; /** What was said about it with Mimo. */ chat?: ScriptTurn[] }
export function readDraft(value: unknown): ReelDraft | null {
  const { text, length, thin, chat } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const turns = readTurns(chat)
  return typeof text === 'string' && text ? { text, length: isReelLength(length) ? length : 'lengkap', thin: thin === true, ...(turns.length > 0 && { chat: turns }) } : null
}
