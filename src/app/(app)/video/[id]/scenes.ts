import { headlines } from '@/lib/video/cover'
import type { TextItem, VideoDoc } from '@/lib/video/doc'
import { clipSpans } from '@/lib/video/engine'

export interface Scene {
  key: string
  /** The clip that opens it; null for a voice that goes with no clip. */
  clipId: string | null
  /** The id its sentence goes by in `useVoices`, or null while nothing is said here. */
  line: string | null
  startMs: number
  endMs: number
}

/** A voice that runs less than this into the next clip doesn't make that clip part of its scene. */
const OVERHANG_MS = 500
/** A text may start a frame before its clip: both are rounded to frames on their own. */
const FRAME_SLACK_MS = 40

/** A scene is a clip with a sentence, and the silent clips behind it for as long as that sentence is still heard. */
export function scenes(doc: VideoDoc): Scene[] {
  const voices = doc.audio.filter((item) => item.role === 'voice' && item.voice)
  const placed = new Set<string>()
  const out: Scene[] = []
  let heardUntil = 0
  for (const { clip, startMs, endMs } of clipSpans(doc)) {
    const voice = voices.find((item) => item.voice?.clipId === clip.id)
    const last = out.at(-1)
    if (last && !voice && !clip.line && heardUntil > startMs + OVERHANG_MS) last.endMs = endMs
    else out.push({ key: clip.id, clipId: clip.id, line: voice?.id ?? (clip.line ? clip.id : null), startMs, endMs })
    if (voice) {
      placed.add(voice.id)
      heardUntil = voice.startMs + voice.durationMs
    }
  }
  const loose = voices.filter((item) => !placed.has(item.id)).map((item) => ({ key: item.id, clipId: null, line: item.id, startMs: item.startMs, endMs: item.startMs + item.durationMs }))
  return [...out, ...loose].sort((a, b) => a.startMs - b.startMs)
}

/**
 * What a scene says on screen: every line of its card, or else its largest text. A scene still lasts while the next
 * one comes in, so a text belongs to the last scene that began before it.
 */
export function textsOf(doc: VideoDoc, rows: readonly Scene[], scene: Scene): TextItem[] {
  const own = headlines(doc).filter((item) => rows.findLast((row) => row.clipId && row.startMs <= item.startMs + FRAME_SLACK_MS) === scene)
  // An arrow or a dash of the design says nothing on its own.
  const card = own.filter((item) => item.card && /[\p{L}\p{N}]/u.test(item.text))
  if (card.length) return card
  const size = (item: TextItem) => item.style.size * item.transform.scale
  const largest = own.reduce<TextItem | null>((best, item) => best && size(best) >= size(item) ? best : item, null)
  return largest ? [largest] : []
}
