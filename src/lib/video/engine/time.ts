/**
 * What is on screen at a time. Pure. Where the clips sit and how long the video is come from `../timeline`, which
 * the editor, the preview and the render share.
 */
import { VIDEO_FPS, type Media, type VideoDoc } from '../doc'
import { clipSpans, docDurationMs, type ClipSpan } from '../timeline'

export { clipSpans }
export type { ClipSpan }
export const projectDurationMs = docDurationMs

export const frameCount = (doc: VideoDoc) => Math.round((projectDurationMs(doc) * VIDEO_FPS) / 1000)
export const frameTimeMs = (frame: number) => (frame * 1000) / VIDEO_FPS

export interface ActiveClips {
  current: ClipSpan
  /** The clip still on screen under a running transition. */
  previous: ClipSpan | null
  /** 0..1 through the transition; 1 when there is none. */
  progress: number
}

/** The clip(s) on screen at `atMs`. Past the end of the main track (a text or voice still running), the last clip stays. */
export function activeClips(spans: readonly ClipSpan[], atMs: number): ActiveClips | null {
  if (spans.length === 0) return null
  let i = spans.length - 1
  while (i > 0 && atMs < spans[i].startMs) i--
  const current = spans[i]
  const into = atMs - current.startMs
  if (current.transitionMs > 0 && into < current.transitionMs) {
    return { current, previous: spans[i - 1], progress: Math.max(0, into / current.transitionMs) }
  }
  return { current, previous: null, progress: 1 }
}

export const isVisible = (item: { startMs: number; durationMs: number }, atMs: number) =>
  atMs >= item.startMs && atMs < item.startMs + item.durationMs

/** Where in its source file a video is, `localMs` after its own start. */
export const sourceTimeMs = (media: Extract<Media, { kind: 'video' }>, localMs: number) =>
  media.trimStartMs + Math.max(0, localMs) * media.speed

export interface VideoNeed {
  /** The clip or overlay that shows it: each gets its own decoder. */
  itemId: string
  assetId: string
  /** Time since the item started. */
  localMs: number
  sourceMs: number
}

/** The video frames `drawFrame` will ask for at `atMs`. */
export function videoNeeds(doc: VideoDoc, atMs: number): VideoNeed[] {
  const needs: VideoNeed[] = []
  const add = (itemId: string, media: Media, localMs: number) => {
    if (media.kind === 'video') needs.push({ itemId, assetId: media.assetId, localMs: Math.max(0, localMs), sourceMs: sourceTimeMs(media, localMs) })
  }
  const active = activeClips(clipSpans(doc), atMs)
  // A clip held past its end keeps its last frame.
  const clipLocal = (span: ClipSpan) => Math.min(atMs - span.startMs, span.clip.durationMs)
  if (active?.previous) add(active.previous.clip.id, active.previous.clip.media, clipLocal(active.previous))
  if (active) add(active.current.clip.id, active.current.clip.media, clipLocal(active.current))
  for (const overlay of doc.overlays) if (isVisible(overlay, atMs)) add(overlay.id, overlay.media, atMs - overlay.startMs)
  return needs
}
