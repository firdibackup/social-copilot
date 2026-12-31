import type { VideoDoc } from '@/lib/video/doc'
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
