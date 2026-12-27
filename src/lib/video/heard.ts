import type { CaptionWord } from './doc'

/** One loudness value per this many ms, see `soundLevels`. */
export const LEVEL_MS = 10
/** The voice comes as an MP3 of 24 kHz, whose encoder puts 1105 samples in front of the sound the word times were counted on. */
const MP3_LEAD_MS = 46
/** A word this far behind its time is not late, but lost in a pause: its time is kept. */
const LATEST_MS = 450
/** Of the loudest moment of the line. */
const QUIET = 0.04

/** Kept after the last sound, so a soft final letter isn't cut off. */
const TAIL_MS = 120

const quietBelow = (levels: ArrayLike<number>) => {
  let loudest = 0
  for (let at = 0; at < levels.length; at++) loudest = Math.max(loudest, levels[at])
  return loudest * QUIET
}

/** Where the line is over. The voice service adds most of a second of silence to every file it makes. */
export function heardEndMs(levels: ArrayLike<number>, durationMs: number): number {
  const quiet = quietBelow(levels)
  let end = levels.length
  while (end > 0 && levels[end - 1] <= quiet) end--
  return end ? Math.min(durationMs, end * LEVEL_MS + TAIL_MS) : durationMs
}

/**
 * Word times as they are heard. The voice service times a word from where it begins to make it: after a pause, or for a
 * word that starts with a p, t, k or s, the sound itself follows 100 to 240 ms later, for Gadis more than for Ardi.
 */
export function heardWords(words: readonly CaptionWord[], levels: ArrayLike<number>, durationMs: number): CaptionWord[] {
  const quiet = quietBelow(levels)
  return words.map((word) => {
    const startMs = Math.min(durationMs, word.startMs + MP3_LEAD_MS)
    const endMs = Math.min(durationMs, word.endMs + MP3_LEAD_MS)
    let at = Math.floor(startMs / LEVEL_MS)
    const last = Math.min(levels.length - 1, Math.floor(Math.min(endMs, startMs + LATEST_MS) / LEVEL_MS))
    while (at < last && levels[at] < quiet) at++
    return { ...word, startMs: at < last ? Math.max(startMs, at * LEVEL_MS) : startMs, endMs: Math.max(endMs, startMs) }
  })
}
