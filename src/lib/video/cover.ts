import { isCreditOf } from './defaults'
import type { TextItem, VideoDoc } from './doc'
import { clipSpans } from './engine'
import { animMs } from './engine/anim'
import { frameAtOrAfter } from './engine/arrange'

/** The texts on screen, without the credits in the corner. */
export function headlines(doc: VideoDoc): TextItem[] {
  const credits = doc.clips.map((clip) => clip.credit)
  return doc.texts.filter((item) => item.text.trim() && !credits.some((credit) => isCreditOf(item.text, credit)))
}

/**
 * Where the cover starts out: the first headline once it stands, and a card once all of it is there. The very first
 * frame has neither yet.
 */
export function coverAt(doc: VideoDoc): number {
  const texts = headlines(doc).sort((a, b) => a.startMs - b.startMs)
  const first = texts[0]
  if (!first) return 0
  if (!first.card) return frameAtOrAfter(first.startMs + Math.min(1000, first.durationMs / 2))
  const endMs = clipSpans(doc).find((span) => span.endMs > first.startMs)?.endMs ?? first.startMs + first.durationMs
  const last = texts.findLast((item) => item.card && item.startMs < endMs)!
  // A card's texts leave again at its end, each in its own time.
  return frameAtOrAfter(Math.min(last.startMs + animMs(last.durationMs) + 100, last.startMs + last.durationMs / 2))
}
