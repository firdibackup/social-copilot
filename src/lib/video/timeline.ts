import { VIDEO_MAX_MS, type Clip, type VideoDoc } from './doc'

/** Where a main-track clip sits. It starts `transitionMs` before the clip in front of it ends. */
export interface ClipSpan { clip: Clip; index: number; startMs: number; endMs: number; transitionMs: number }

/** The one reading of the main track, for the editor, the preview and the render. */
export function clipSpans(doc: Pick<VideoDoc, 'clips'>): ClipSpan[] {
  const spans: ClipSpan[] = []
  for (const [index, clip] of doc.clips.entries()) {
    const before = spans.at(-1)
    // At most half of either clip, so three clips never overlap at once.
    const transitionMs = !before || clip.transition.kind === 'none' ? 0
      : Math.max(0, Math.min(clip.transition.durationMs, Math.floor(clip.durationMs / 2), Math.floor(before.clip.durationMs / 2)))
    const startMs = before ? before.endMs - transitionMs : 0
    spans.push({ clip, index, startMs, endMs: startMs + clip.durationMs, transitionMs })
  }
  return spans
}

/**
 * When a clip is the picture on screen: from halfway through the transition into it to halfway through the one out of
 * it. Its credit stands exactly then.
 */
export function pictureSpan(spans: readonly ClipSpan[], index: number): { startMs: number; endMs: number } {
  const span = spans[index]
  const next = spans[index + 1]
  return { startMs: span.startMs + Math.floor(span.transitionMs / 2), endMs: next ? next.startMs + Math.floor(next.transitionMs / 2) : span.endMs }
}

/** The main track decides the length; a voice or text that runs past its last clip still finishes, up to the limit. */
export const docDurationMs = (doc: Parameters<typeof docEndMs>[0]): number => Math.min(VIDEO_MAX_MS, docEndMs(doc))

/** Where the last thing ends, also past the limit: a document that runs over it is refused, never cut in silence. */
export function docEndMs(doc: Pick<VideoDoc, 'clips' | 'overlays' | 'texts' | 'audio'>): number {
  const ends = [
    clipSpans(doc).at(-1)?.endMs ?? 0,
    ...[...doc.overlays, ...doc.texts].map((item) => item.startMs + item.durationMs),
    // Music never makes a video longer: it is cut where the pictures end.
    ...doc.audio.filter((item) => item.role !== 'music').map((item) => item.startMs + item.durationMs),
  ]
  return Math.max(...ends)
}

/** Every stored file the document uses, once. */
export function docAssetIds(doc: Pick<VideoDoc, 'clips' | 'overlays' | 'audio'>): string[] {
  const behind = doc.clips.flatMap(({ frame }) => (frame?.film ? [frame.film] : []))
  const media = [...[...doc.clips, ...doc.overlays].map(({ media }) => media), ...behind].flatMap((one) => one.kind === 'color' ? [] : [one.assetId])
  return [...new Set([...media, ...doc.audio.map((item) => item.assetId)])]
}
