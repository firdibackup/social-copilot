import { onFreeLine } from './compose'
import { isCreditOf, newClip, newId, newOverlay } from './defaults'
import { isPlayed, VIDEO_MAX_MS, VIDEO_SIZES, type Clip, type Crop, type Media, type Overlay, type TextItem, type VideoDoc } from './doc'
import { clipOf, follow } from './engine/attach'
import { depthOf, wholeFrame } from './engine/components'
import { isLayered, moveToSpot, type Spot } from './engine/layers'
import { isCredit } from './engine/layout'
import type { VideoMedia } from './options'
import { clipSpans, docEndMs, pictureSpan, sourceMs, type ClipSpan } from './timeline'
import { DOC_LIMITS } from './validate'

/** A clip of the main track laid over the other clips, and back: the way clips are stacked in CapCut. Pure. */

export type Files = Readonly<Record<string, Pick<VideoMedia, 'width' | 'height' | 'durationMs' | 'credit' | 'sourceUrl'> | undefined>>
type Moved = { doc: VideoDoc; id: string }
/** What is cut off two sides, never more than a project may hold. */
const MAX_CROP = 0.9
const within = (a: number, b: number) => [a, b].map((part) => Math.max(0, part) * Math.min(1, MAX_CROP / Math.max(MAX_CROP, a + b)))

/** One side of a picture `size` px long on a frame: how much of the frame it takes, and what of it falls outside. */
function side(frame: number, size: number, focus: number) {
  if (size <= frame) return { share: size / frame, before: 0, after: 0 }
  const start = Math.max(frame - size, Math.min(0, frame / 2 - focus * size))
  return { share: 1, before: -start / size, after: 1 - (frame - start) / size }
}

/** The box and the crop that show a clip the way the main track does, so nothing jumps when it is lifted. */
function boxOf(clip: Clip, file: Files[string], ratio: VideoDoc['ratio']): Partial<Overlay> {
  const whole = { width: 1, height: 1 }
  if (!('assetId' in clip.media) || !file?.width || !file.height) return { ...whole, ...(clip.crop && { crop: clip.crop }) }
  const frame = VIDEO_SIZES[ratio]
  const cut: Crop = clip.crop ?? { left: 0, top: 0, right: 0, bottom: 0 }
  const [wide, high] = [1 - cut.left - cut.right, 1 - cut.top - cut.bottom]
  const [w, h] = [file.width * wide, file.height * high]
  const fits = [frame.width / w, frame.height / h]
  const scale = (clip.fit === 'cover' ? Math.max(...fits) : Math.min(...fits)) * (clip.fit === 'cover' ? clip.zoom : 1)
  const x = side(frame.width, w * scale, clip.focus.x)
  const y = side(frame.height, h * scale, clip.focus.y)
  const [left, right] = within(cut.left + x.before * wide, cut.right + x.after * wide)
  const [top, bottom] = within(cut.top + y.before * high, cut.bottom + y.after * high)
  const crop = { left, top, right, bottom }
  const at = { x: 0.5, y: 0.5, rotation: 0, opacity: 1 }
  return {
    width: Math.max(0.01, x.share), height: Math.max(0.01, y.share),
    ...(Object.values(crop).some((part) => part > 0.0005) && { crop }),
    ...(clip.fit !== 'cover' && clip.zoom !== 1 && { transform: { ...at, scale: clip.zoom } }),
  }
}

/** The clip as something over the video. What only a clip can do, a mirror image or a frame around a photo, comes along in a component. */
function asOverlay(clip: Clip, startMs: number, options: LiftOptions, ratio: VideoDoc['ratio']): Overlay {
  const group = clip.group && { group: clip.group }
  if ((clip.flipX || clip.flipY || clip.frame) && depthOf({ clips: [clip], overlays: [] }) < options.depthLeft) {
    const inside: Clip = { ...clip, id: newId(), group: undefined, transition: { ...clip.transition, kind: 'none' } }
    const media: Media = { kind: 'group', name: options.name, trimStartMs: 0, speed: 1, volume: 1, clips: [inside], overlays: [], texts: [], audio: [] }
    return { ...wholeFrame(media, startMs, clip.durationMs, clip.id), ...group }
  }
  return newOverlay(clip.media, startMs, clip.durationMs, {
    id: clip.id, radius: 0, enter: 'none', look: clip.look, ...(clip.effects && { effects: clip.effects }), ...group,
    ...boxOf(clip, 'assetId' in clip.media ? options.files[clip.media.assetId] : undefined, ratio),
  })
}

export interface LiftOptions {
  files: Files
  /** What a clip that needs a component of its own is called. */
  name: string
  /** How many components may still lie in one another here. */
  depthLeft: number
  /** Where it was dropped; without it, it stays over the moment it played at. */
  atMs?: number
  spot?: Spot
}

/** Whether `clip` can play `durationMs`: what stands still always can, a film as far as it goes. */
function canPlay(clip: Clip, durationMs: number, files: Files): boolean {
  if (clip.media.kind === 'image' || clip.media.kind === 'color') return true
  if (clip.media.kind !== 'video') return false
  const length = sourceMs(clip.media, (id) => files[id]?.durationMs || undefined)
  return length !== undefined && clip.media.trimStartMs + durationMs * clip.media.speed <= length
}

const lasting = (clip: Clip, ms: number): Clip => (ms > 0 ? { ...clip, transition: { ...clip.transition, durationMs: ms } } : clip)

/**
 * The main track without this clip and with every other clip and the voice where they were: a neighbour stays on longer,
 * else a plain background takes its place.
 */
function filled(doc: VideoDoc, spans: readonly ClipSpan[], index: number, files: Files): { clips: Clip[]; longer?: string } {
  const { clip, startMs, endMs, transitionMs } = spans[index]
  const [before, after] = [spans[index - 1], spans[index + 1]]
  const clips = after ? doc.clips.with(index + 1, lasting(after.clip, after.transitionMs)) : doc.clips
  if (before && canPlay(before.clip, endMs - before.startMs, files)) {
    return { clips: clips.with(index - 1, { ...before.clip, durationMs: endMs - before.startMs }).toSpliced(index, 1), longer: before.clip.id }
  }
  if (after && canPlay(after.clip, after.endMs - startMs, files)) {
    return { clips: clips.with(index + 1, { ...after.clip, durationMs: after.endMs - startMs, transition: lasting(clip, transitionMs).transition }).toSpliced(index, 1), longer: after.clip.id }
  }
  return { clips: clips.with(index, newClip({ kind: 'color', color: doc.background }, clip.durationMs, { transition: lasting(clip, transitionMs).transition })) }
}

const shifted = <T extends { startMs: number }>(item: T, by: number): T => ({ ...item, startMs: Math.max(0, item.startMs + by) })
const meets = (a: { startMs: number; endMs: number }, b: { startMs: number; endMs: number }) => a.startMs < b.endMs && b.startMs < a.endMs
const spoken = (doc: VideoDoc, { startMs, endMs }: { startMs: number; endMs: number }) =>
  doc.captions.words.filter((word) => (word.startMs + word.endMs) / 2 >= startMs && (word.startMs + word.endMs) / 2 < endMs)

/** `doc` with these words moved by `by`, the ones that would be said over others left out. */
function withWords(doc: VideoDoc, words: VideoDoc['captions']['words'], by: number): VideoDoc {
  const moved = words.map((word) => ({ ...word, startMs: word.startMs + by, endMs: word.endMs + by })).filter((word) => word.startMs >= 0 && !doc.captions.words.some((other) => meets(word, other)))
  return moved.length ? { ...doc, captions: { ...doc.captions, words: [...doc.captions.words, ...moved].toSorted((a, b) => a.startMs - b.startMs) } } : doc
}

const voiceIn = (doc: VideoDoc, span: { startMs: number; endMs: number }) =>
  doc.audio.some((item) => item.role === 'voice' && meets({ startMs: item.startMs, endMs: item.startMs + item.durationMs }, span))
const isLoud = (media: Media) => isPlayed(media) && media.volume > 0

/**
 * Takes a clip off the main track and lays it over the others. Under a narration the track keeps its times, so nothing
 * told loses its picture; without one it closes up, and what belonged to the clip goes with it. 'only': nothing would be
 * left under it. 'full': no room for another layer.
 */
export function liftClip(doc: VideoDoc, id: string, options: LiftOptions): Moved | 'only' | 'full' {
  const spans = clipSpans(doc)
  const index = doc.clips.findIndex((clip) => clip.id === id)
  if (index < 0 || spans.length < 2) return 'only'
  if (doc.overlays.length >= DOC_LIMITS.overlays) return 'full'
  const span = spans[index]
  const { clip } = span
  const narrated = voiceIn(doc, span)
  const fill = narrated ? filled(doc, spans, index, options.files) : null
  const clips = fill?.clips ?? doc.clips.toSpliced(index, 1)
  const rest = fill ? { ...doc, clips } : follow(doc, { ...doc, clips }, { hold: true })
  const now = clipSpans(rest)
  const endMs = now.at(-1)!.endMs
  // What stood behind the clip has come forward, and with it the place it was dropped on.
  const after = spans[index + 1]
  const closed = after && !narrated ? after.startMs - now.find((one) => one.clip.id === after.clip.id)!.startMs : 0
  const wanted = options.atMs === undefined ? span.startMs : options.atMs >= span.endMs ? options.atMs - closed : options.atMs
  // Always over another clip, never past the last one.
  const startMs = Math.round(Math.max(0, Math.min(wanted, endMs - clip.durationMs)))
  const by = startMs - span.startMs

  let next: VideoDoc = { ...rest, overlays: [asOverlay(clip, startMs, options, doc.ratio), ...rest.overlays] }
  if (fill) {
    const credits = doc.texts.filter((item) => isCreditOf(item.text, clip.credit) && clipOf(doc, item.id) === id)
    const held = fill.longer && doc.clips.find((one) => one.id === fill.longer)!
    let texts = next.texts.filter((item) => !credits.includes(item))
    if (held) {
      const picture = pictureSpan(now, now.findIndex((one) => one.clip.id === held.id))
      texts = texts.map((item) => isCreditOf(item.text, held.credit) && clipOf(doc, item.id) === held.id ? { ...item, startMs: picture.startMs, durationMs: picture.endMs - picture.startMs } : item)
    }
    for (const item of credits) texts = onFreeLine(doc, texts, { ...item, startMs, durationMs: clip.durationMs })
    next = { ...next, texts }
  } else {
    const mine = <T extends Overlay | TextItem | VideoDoc['audio'][number]>(items: readonly T[], left: readonly T[]) =>
      items.filter((item) => clipOf(doc, item.id) === id && !left.some((one) => one.id === item.id)).map((item) => shifted(item, by))
    const [credits, texts] = [true, false].map((credit) => mine(doc.texts, next.texts).filter((item) => isCreditOf(item.text, clip.credit) === credit))
    next = {
      ...next, overlays: [...next.overlays, ...mine(doc.overlays, next.overlays)], audio: [...next.audio, ...mine(doc.audio, next.audio)],
      texts: credits.reduce((all, item) => onFreeLine(doc, all, item), [...next.texts, ...texts]),
    }
    if (isLoud(clip.media)) next = withWords(next, spoken(doc, span), by)
  }
  // Right over the main track, behind what lay there. A project without layers keeps its own order that way.
  const spot = options.spot ?? { gap: 0 }
  const plain = !isLayered(doc) && (!options.spot || ('gap' in spot && spot.gap === 0))
  return { doc: plain ? next : moveToSpot(doc, id, spot, next), id }
}

/** Whether this can be a clip: a picture, a film, a component or a plain colour, not a shape or a colour correction. */
export const canLower = (item: Overlay): boolean => item.media.kind !== 'adjust' && !item.shape

/** The clip that was lifted in a component of its own. */
function unwrapped({ media, durationMs }: Overlay): Clip | null {
  if (media.kind !== 'group' || media.clips.length !== 1 || media.overlays.length || media.texts.length || media.audio.length) return null
  return media.trimStartMs === 0 && media.speed === 1 && media.volume === 1 && durationMs <= media.clips[0].durationMs ? media.clips[0] : null
}

/** Puts something over the video on the main track, at the cut nearest to `atMs`. Null when the video has no room for it. */
export function lowerToTrack(doc: VideoDoc, id: string, atMs: number, files: Files): Moved | null {
  const item = doc.overlays.find((one) => one.id === id)
  if (!item || !canLower(item) || doc.clips.length >= DOC_LIMITS.clips) return null
  const { media } = item
  const file = 'assetId' in media ? files[media.assetId] : undefined
  const frame = VIDEO_SIZES[doc.ratio]
  const was = { startMs: item.startMs, endMs: item.startMs + item.durationMs }
  // The credit that stands exactly under it goes along, with the words it has, such as "Ilustrasi".
  const shown = doc.texts.find((text) => isCredit(doc, text) && Math.abs(text.startMs - was.startMs) <= 100 && Math.abs(text.durationMs - item.durationMs) <= 100)
  const credit = shown && !isCreditOf(shown.text, file?.credit ?? '') ? shown.text : file?.credit ?? ''
  const inner = unwrapped(item)
  const group = { group: item.group }
  const clip = inner ? { ...inner, id, durationMs: item.durationMs, ...group } : newClip(media, item.durationMs, {
    id, look: item.look, effects: item.effects, crop: item.crop, credit, sourceUrl: file?.sourceUrl ?? '', ...group,
    fit: file?.width && file.width / file.height > 1.2 * (frame.width / frame.height) ? 'blur' : 'cover',
  })
  const index = clipSpans(doc).filter((span) => atMs >= (span.startMs + span.endMs) / 2).length
  const words = isLoud(media) && !voiceIn(doc, was) ? spoken(doc, was) : []
  const base: VideoDoc = {
    ...doc, overlays: doc.overlays.filter((one) => one.id !== id), texts: doc.texts.filter((text) => text !== shown),
    captions: words.length ? { ...doc.captions, words: doc.captions.words.filter((word) => !words.includes(word)) } : doc.captions,
  }
  const clips = base.clips.toSpliced(index, 0, clip)
  const moved = base.clips.length ? follow(base, { ...base, clips }) : { ...base, clips }
  const spans = clipSpans(moved)
  const picture = pictureSpan(spans, index)
  const texts = shown ? onFreeLine(doc, moved.texts, { ...shown, startMs: picture.startMs, durationMs: picture.endMs - picture.startMs }) : moved.texts
  const next = withWords({ ...moved, texts }, words, spans[index].startMs - was.startMs)
  return docEndMs(next) > VIDEO_MAX_MS ? null : { doc: next, id }
}
