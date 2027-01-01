/**
 * Taking a stretch of time out of the whole video: every track closes up over it together, so what is said, what is
 * seen and what is written stay with each other. Pauses, single words and filler words go this way.
 */
import { isPlayed, type AudioItem, type Clip, type Keyframe, type Media, type Overlay, type TextItem, type VideoDoc } from '../doc'
import { clipSpans } from '../timeline'

export interface Range { fromMs: number; toMs: number }

/** What is left of a clip or a line is at least this long; `validate.ts` refuses anything shorter. */
const LEAST_MS = 100
/** So short that it isn't heard as a fade, and long enough that a cut in a voice doesn't click. */
const CLICK_MS = 12

const later = (media: Media, byMs: number): Media =>
  isPlayed(media) ? { ...media, trimStartMs: Math.max(0, Math.round(media.trimStartMs + byMs * media.speed)) } : media

/** Ranges in order, whole milliseconds, the overlapping ones made one. */
export function tidyRanges(ranges: readonly Range[]): Range[] {
  const made: Range[] = []
  for (const { fromMs, toMs } of ranges.map((one) => ({ fromMs: Math.max(0, Math.round(one.fromMs)), toMs: Math.round(one.toMs) })).toSorted((a, b) => a.fromMs - b.fromMs)) {
    if (toMs <= fromMs) continue
    const last = made.at(-1)
    if (last && fromMs <= last.toMs) last.toMs = Math.max(last.toMs, toMs)
    else made.push({ fromMs, toMs })
  }
  return made
}

/** A transition that the cut touches goes: its two clips then meet where the second one began, so nothing else moves. */
function plainJoints(clips: readonly Clip[], from: number, to: number): Clip[] {
  const made = [...clips]
  clipSpans({ clips: made }).forEach(({ index, startMs, transitionMs }) => {
    if (!transitionMs || startMs + transitionMs <= from || startMs >= to) return
    made[index] = { ...made[index], transition: { ...made[index].transition, kind: 'none' } }
    made[index - 1] = { ...made[index - 1], durationMs: made[index - 1].durationMs - transitionMs }
  })
  return made
}

/** The part of a clip from `from` to `to`, both counted from its start. */
function part(clip: Clip, from: number, to: number): Clip {
  const span = clip.motionSpan ?? { from: 0, to: 1 }
  const at = (ms: number) => span.from + ((span.to - span.from) * ms) / clip.durationMs
  const film = clip.frame?.film
  return {
    ...clip, durationMs: to - from, media: later(clip.media, from), motionSpan: { from: at(from), to: at(to) },
    ...(film && { frame: { ...clip.frame!, film: later(film, from) as typeof film } }),
  }
}

function cutClips(given: readonly Clip[], from: number, to: number, newId: () => string): Clip[] {
  const clips = plainJoints(given, from, to)
  const made: Clip[] = []
  /** A sliver too short to be a clip of its own; its time goes to a neighbour, so the rest stays in place. */
  let spare = 0
  const add = (clip: Clip) => {
    if (clip.durationMs < LEAST_MS) {
      const last = made.at(-1)
      if (last) made[made.length - 1] = { ...last, durationMs: last.durationMs + clip.durationMs }
      else spare += clip.durationMs
      return
    }
    made.push(spare ? { ...clip, durationMs: clip.durationMs + spare } : clip)
    spare = 0
  }
  for (const { clip, startMs, endMs } of clipSpans({ clips })) {
    if (endMs <= from || startMs >= to) { made.push(spare ? { ...clip, durationMs: clip.durationMs + spare } : clip); spare = 0; continue }
    const head = from - startMs
    const tail = to - startMs
    if (head > 0) add(part(clip, 0, head))
    if (tail < clip.durationMs) {
      add({ ...part(clip, tail, clip.durationMs), ...(head > 0 && { id: newId(), transition: { ...clip.transition, kind: 'none' as const } }) })
    }
  }
  return made
}

/** `ranges` taken out of the video. What lies wholly inside goes with them. */
export function cutOut(doc: VideoDoc, ranges: readonly Range[], newId: () => string): VideoDoc {
  return tidyRanges(ranges).reduceRight((now, { fromMs, toMs }) => cutOne(now, fromMs, toMs, newId), doc)
}

function cutOne(doc: VideoDoc, from: number, to: number, newId: () => string): VideoDoc {
  const gone = to - from
  const at = (ms: number) => (ms <= from ? ms : ms >= to ? ms - gone : from)
  type Timed = { startMs: number; durationMs: number }
  const outside = (item: Timed) => item.startMs + item.durationMs <= from || item.startMs >= to
  const moved = <T extends Timed>(item: T): T => (item.startMs >= to ? { ...item, startMs: item.startMs - gone } : item)
  const long = <T extends Timed>(items: T[]) => items.filter((item) => item.durationMs >= LEAST_MS)

  const sounds = (item: AudioItem): AudioItem[] => {
    if (outside(item)) return [moved(item)]
    const end = item.startMs + item.durationMs
    const skipped = Math.max(0, to - item.startMs)
    const start = at(item.startMs)
    // Music and effects play on under the cut: a jump in a song is heard, a shorter song isn't.
    if (item.role !== 'voice') {
      const fresh = { ...item, startMs: start, durationMs: at(end) - start, trimStartMs: item.trimStartMs + (item.startMs > from ? skipped : 0) }
      return long([{ ...fresh, fadeInMs: Math.min(item.fadeInMs, fresh.durationMs), fadeOutMs: Math.min(item.fadeOutMs, fresh.durationMs) }])
    }
    const head = { ...item, durationMs: from - item.startMs, fadeInMs: Math.min(item.fadeInMs, Math.max(0, from - item.startMs)), fadeOutMs: CLICK_MS }
    const tail = { ...item, startMs: from, durationMs: end - to, trimStartMs: item.trimStartMs + skipped, fadeInMs: CLICK_MS, fadeOutMs: Math.min(item.fadeOutMs, Math.max(0, end - to)) }
    const kept = long([head, tail])
    return kept.length === 2 ? [kept[0], { ...kept[1], id: newId() }] : kept
  }

  function layers<T extends Overlay | TextItem>(item: T): T[] {
    if (outside(item)) return [moved(item)]
    const end = item.startMs + item.durationMs
    const start = at(item.startMs)
    const frames = item.keyframes.reduce<Keyframe[]>((kept, frame) => {
      const atMs = at(item.startMs + frame.atMs) - start
      return [...kept.filter((one) => one.atMs !== atMs), { ...frame, atMs }]
    }, [])
    if (!('media' in item) || !isPlayed(item.media)) return long([{ ...item, startMs: start, durationMs: at(end) - start, keyframes: frames }])
    const head = { ...item, durationMs: from - item.startMs, exit: 'none' as const, keyframes: frames.filter((one) => one.atMs <= from - item.startMs) }
    const skipped = to - item.startMs
    const into = Math.max(0, from - item.startMs)
    const tail = {
      ...item, startMs: from, durationMs: end - to, media: later(item.media, skipped),
      ...(into > 0 && { enter: 'none' as const }), keyframes: frames.filter((one) => one.atMs >= into).map((one) => ({ ...one, atMs: one.atMs - into })),
    }
    const kept = long([head, tail])
    return kept.length === 2 ? [kept[0], { ...kept[1], id: newId() }] : kept
  }

  const middle = (word: { startMs: number; endMs: number }) => (word.startMs + word.endMs) / 2
  return {
    ...doc,
    clips: cutClips(doc.clips, from, to, newId),
    overlays: doc.overlays.flatMap(layers),
    texts: doc.texts.flatMap(layers),
    audio: doc.audio.flatMap(sounds),
    captions: {
      ...doc.captions,
      words: doc.captions.words.flatMap((word) => (middle(word) >= from && middle(word) < to ? [] : [{ ...word, startMs: at(word.startMs), endMs: at(word.endMs) }])),
    },
    ...(doc.markers && { markers: [...new Set(doc.markers.map(at))] }),
  }
}
