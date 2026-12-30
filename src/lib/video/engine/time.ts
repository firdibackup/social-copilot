/**
 * What is on screen at a time. Pure. Where the clips sit and how long the video is come from `../timeline`, which
 * the editor, the preview and the render share.
 */
import { VIDEO_FPS, type Clip, type Component, type Media, type Played, type VideoDoc } from '../doc'
import { contentsDoc } from '../nested'
import { clipSpans, componentMs, docDurationMs, type ClipSpan } from '../timeline'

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
export const sourceTimeMs = (media: Pick<Played, 'trimStartMs' | 'speed'>, localMs: number) =>
  media.trimStartMs + Math.max(0, localMs) * media.speed

/** How far into its media a clip is. One held past its end keeps its last picture, which in a component is the one before the end. */
export const clipLocalMs = (clip: Clip, localMs: number) =>
  Math.max(0, Math.min(localMs, clip.media.kind === 'group' ? clip.durationMs - 1 : clip.durationMs))

/** Where in its own timeline a component is. One held past its end stays on the last moment something is in it. */
export const innerTimeMs = (media: Component, localMs: number) =>
  Math.max(0, Math.min(sourceTimeMs(media, localMs), componentMs(media) - 1))

/**
 * What a clip plays over its time: its own picture, and under an id of its own the film behind its frame. Each video
 * among them needs its own decoder.
 */
export const clipMedia = ({ id, media, frame }: Clip): { id: string; media: Media }[] =>
  [{ id, media }, ...(frame?.film ? [{ id: `${id}:behind`, media: frame.film }] : [])]

export interface VideoNeed {
  /** The clip, the film behind it or the overlay that shows it: each gets its own decoder. */
  itemId: string
  assetId: string
  /** Time since the item started; in a component, on the component's own timeline. */
  localMs: number
  sourceMs: number
}

/** The video frames `drawFrame` will ask for at `atMs`. */
export function videoNeeds(doc: VideoDoc, atMs: number): VideoNeed[] {
  const needs: VideoNeed[] = []
  const add = (itemId: string, media: Media, localMs: number) => {
    if (media.kind === 'video') needs.push({ itemId, assetId: media.assetId, localMs: Math.max(0, localMs), sourceMs: sourceTimeMs(media, localMs) })
    if (media.kind === 'group') for (const need of videoNeeds(contentsDoc(media), innerTimeMs(media, localMs))) needs.push({ ...need, itemId: `${itemId}/${need.itemId}` })
  }
  const active = activeClips(clipSpans(doc), atMs)
  for (const span of [active?.previous, active?.current]) {
    if (span) for (const { id, media } of clipMedia(span.clip)) add(id, media, clipLocalMs(span.clip, atMs - span.startMs))
  }
  for (const overlay of doc.overlays) if (isVisible(overlay, atMs)) add(overlay.id, overlay.media, atMs - overlay.startMs)
  return needs
}

/** Something with a picture, on the timeline of the whole video. What lies in a component stands here by itself. */
export interface PlayItem {
  /** With the components it lies in before it: `component/item`. */
  id: string
  /** The clip or overlay of the project it is, or lies in. */
  top: string
  /** Of a video in a component: with the component's own trim and speed worked in. */
  media: Exclude<Media, Component>
  startMs: number
  endMs: number
}

/** Whether it lies in a component, which the ids of such items say. */
export const isNested = ({ id }: Pick<PlayItem, 'id'>) => id.includes('/')

/** Everything the project shows, and when. The last clip stays up while something runs past it. */
export function playItems(doc: VideoDoc): PlayItem[] {
  const total = projectDurationMs(doc)
  const spans = clipSpans(doc)
  const items = [
    ...spans.flatMap(({ clip, startMs, endMs, index }) =>
      clipMedia(clip).map((shown) => ({ ...shown, top: clip.id, startMs, endMs: index === spans.length - 1 ? total : endMs, durationMs: clip.durationMs }))),
    ...doc.overlays.map(({ id, media, startMs, durationMs }) => ({ id, top: id, media, startMs, endMs: startMs + durationMs, durationMs })),
  ]
  return items.flatMap(({ media, durationMs, ...item }): PlayItem[] => (media.kind === 'group' ? itemsIn(item, media, durationMs) : [{ ...item, media }]))
}

/** What the stretch of a component that is `durationMs` long shows. What is up at its end stays up as long as the component does. */
function itemsIn({ id, top, startMs, endMs }: Omit<PlayItem, 'media'>, component: Component, durationMs: number): PlayItem[] {
  const { trimStartMs: opens, speed } = component
  const closes = Math.min(opens + durationMs * speed, componentMs(component))
  const at = (ms: number) => startMs + (ms - opens) / speed
  return playItems(contentsDoc(component)).flatMap((inner): PlayItem[] => {
    const from = Math.max(inner.startMs, opens)
    if (from >= Math.min(inner.endMs, closes)) return []
    const media = inner.media.kind === 'video'
      ? { ...inner.media, trimStartMs: inner.media.trimStartMs + (from - inner.startMs) * inner.media.speed, speed: inner.media.speed * speed }
      : inner.media
    return [{ id: `${id}/${inner.id}`, top, media, startMs: at(from), endMs: inner.endMs >= closes ? endMs : at(inner.endMs) }]
  })
}
