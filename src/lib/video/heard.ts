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

/** What a pause inside a line is cut to; the one after a full stop keeps a little more. */
const BREATH_MS = 120
const STOP_MS = 180
/** A pause this long closes a sentence: the service leaves about a second there, and 0.4 s at a comma. */
const SENTENCE_PAUSE_MS = 700
/** Kept in front of the first sound. */
const LEAD_MS = 40

export interface Part { startMs: number; endMs: number }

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

/**
 * The parts of a line that stay when its pauses are cut short (owner, 30 Dec 2026: too many breaks). The service waits
 * 0.2 s before it speaks and stops at every comma and full stop. Only silence is left out, from the middle of a pause.
 * `endMs`: where the line is over, see `heardEndMs`.
 */
export function tightParts(levels: ArrayLike<number>, endMs: number): Part[] {
  const quiet = quietBelow(levels)
  const count = Math.min(levels.length, Math.floor(endMs / LEVEL_MS))
  let first = 0
  while (first < count && levels[first] <= quiet) first++
  if (first === count) return [{ startMs: 0, endMs }]
  const parts: Part[] = []
  let startMs = Math.max(0, first * LEVEL_MS - LEAD_MS)
  for (let at = first; at < count; at++) {
    if (levels[at] > quiet) continue
    let to = at
    while (to < count && levels[to] <= quiet) to++
    // The silence at the end is the tail `heardEndMs` kept.
    if (to === count) break
    const length = (to - at) * LEVEL_MS
    const keep = length >= SENTENCE_PAUSE_MS ? STOP_MS : BREATH_MS
    if (length > keep) {
      // More stays behind a sound than in front of the next: a word dies away slower than it starts.
      const behind = Math.round(keep * 0.6)
      parts.push({ startMs, endMs: at * LEVEL_MS + behind })
      startMs = to * LEVEL_MS - (keep - behind)
    }
    at = to - 1
  }
  return [...parts, { startMs, endMs }]
}

/** Where a moment of the line is once only `parts` of it are left. */
export function afterCut(parts: readonly Part[], ms: number): number {
  let before = 0
  for (const part of parts) {
    if (ms < part.endMs) return before + Math.max(0, ms - part.startMs)
    before += part.endMs - part.startMs
  }
  return before
}
