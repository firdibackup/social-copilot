/**
 * What plays when and how loud. Pure, so the preview (WebAudio) and the render mix use the same fades and the same
 * ducking. The render also sets the overall loudness; the preview does not.
 */
import type { VideoDoc } from '../doc'
import { clamp, lerp } from './anim'
import { clipSpans, projectDurationMs } from './time'

export const DUCK_GAIN = 0.22
export const DUCK_ATTACK_MS = 200
export const DUCK_RELEASE_MS = 450
/** Voice pauses shorter than this don't let the music back up. */
const DUCK_GAP_MS = 700

export interface AudioSegment {
  /** The clip, overlay or audio item it comes from. */
  id: string
  assetId: string
  role: 'voice' | 'music' | 'sfx' | 'clip'
  startMs: number
  durationMs: number
  /** Where in the source file it starts. */
  trimStartMs: number
  speed: number
  volume: number
  fadeInMs: number
  fadeOutMs: number
  duck: boolean
}

export function audioSegments(doc: VideoDoc): AudioSegment[] {
  const segments: AudioSegment[] = []
  const spans = clipSpans(doc)
  spans.forEach((span, i) => {
    const { media, id, durationMs } = span.clip
    if (media.kind !== 'video' || media.volume <= 0) return
    // The two clips of a transition cross-fade.
    segments.push({
      id, assetId: media.assetId, role: 'clip', startMs: span.startMs, durationMs, trimStartMs: media.trimStartMs, speed: media.speed,
      volume: media.volume, fadeInMs: span.transitionMs, fadeOutMs: spans[i + 1]?.transitionMs ?? 0, duck: false,
    })
  })
  for (const { id, media, startMs, durationMs } of doc.overlays) {
    if (media.kind !== 'video' || media.volume <= 0) continue
    segments.push({ id, assetId: media.assetId, role: 'clip', startMs, durationMs, trimStartMs: media.trimStartMs, speed: media.speed, volume: media.volume, fadeInMs: 0, fadeOutMs: 0, duck: false })
  }
  for (const item of doc.audio) {
    if (item.volume <= 0) continue
    segments.push({ ...item, speed: 1, duck: item.duck && item.role !== 'voice' })
  }
  const total = projectDurationMs(doc)
  return segments
    .filter((segment) => segment.startMs < total && segment.durationMs > 0)
    .map((segment) => ({ ...segment, durationMs: Math.min(segment.durationMs, total - segment.startMs) }))
}

export type Span = [startMs: number, endMs: number]

/** When someone is speaking: the voice tracks and the captioned words (speech inside an uploaded video). */
export function speechSpans(doc: VideoDoc): Span[] {
  const spans: Span[] = [
    ...doc.audio.filter((item) => item.role === 'voice' && item.volume > 0).map((item): Span => [item.startMs, item.startMs + item.durationMs]),
    ...doc.captions.words.map((word): Span => [word.startMs, word.endMs]),
  ].sort((a, b) => a[0] - b[0])
  const merged: Span[] = []
  for (const [start, end] of spans) {
    const last = merged.at(-1)
    if (last && start - last[1] < DUCK_GAP_MS) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}

export function duckGain(speech: readonly Span[], atMs: number): number {
  let gain = 1
  for (const [start, end] of speech) {
    let level = 1
    if (atMs >= start && atMs <= end) level = DUCK_GAIN
    else if (atMs < start && atMs > start - DUCK_ATTACK_MS) level = lerp(1, DUCK_GAIN, (atMs - (start - DUCK_ATTACK_MS)) / DUCK_ATTACK_MS)
    else if (atMs > end && atMs < end + DUCK_RELEASE_MS) level = lerp(DUCK_GAIN, 1, (atMs - end) / DUCK_RELEASE_MS)
    gain = Math.min(gain, level)
  }
  return gain
}

/** The segment's level at a time on the project's timeline; 0 outside it. */
export function gainAt(segment: AudioSegment, speech: readonly Span[], atMs: number): number {
  const local = atMs - segment.startMs
  if (local < 0 || local > segment.durationMs) return 0
  const fadeIn = segment.fadeInMs > 0 ? clamp(local / segment.fadeInMs, 0, 1) : 1
  const fadeOut = segment.fadeOutMs > 0 ? clamp((segment.durationMs - local) / segment.fadeOutMs, 0, 1) : 1
  return segment.volume * fadeIn * fadeOut * (segment.duck ? duckGain(speech, atMs) : 1)
}

/** Times and levels to ramp between, for scheduling in WebAudio. */
export function gainCurve(segment: AudioSegment, speech: readonly Span[], stepMs = 50): { atMs: number; gain: number }[] {
  const end = segment.startMs + segment.durationMs
  const times = new Set<number>([segment.startMs, end])
  const ramp = (from: number, to: number) => {
    if (to <= from) return
    for (let t = from; t < to; t += stepMs) if (t >= segment.startMs && t <= end) times.add(t)
    if (to >= segment.startMs && to <= end) times.add(to)
  }
  ramp(segment.startMs, segment.startMs + segment.fadeInMs)
  ramp(end - segment.fadeOutMs, end)
  if (segment.duck) {
    for (const [start, stop] of speech) {
      ramp(start - DUCK_ATTACK_MS, start)
      ramp(stop, stop + DUCK_RELEASE_MS)
    }
  }
  return [...times].sort((a, b) => a - b).map((atMs) => ({ atMs, gain: gainAt(segment, speech, atMs) }))
}
