/**
 * What goes with a clip when the main track changes: titles, credits, layers, sounds and subtitle words. Items don't
 * store a clip, so it is read from where they stand. This is the only place that decides it.
 *
 * - An item inside one clip belongs to it: it moves, is trimmed, is copied and is removed with that clip.
 * - An item over several clips is never removed with them: it covers what is left of them, or stays where its first
 *   one went.
 * - A credit that covered its clip stays on exactly as long as that clip is the picture (`pictureSpan`).
 * - A sound keeps its length, a title or layer can get shorter with its clips. Music is `followMusic`'s.
 * - Two narration lines never start talking at once: a photo is held longer, a dragged edge stops (`talkingOver`).
 */
import { isCreditOf } from '../defaults'
import { VIDEO_MAX_MS, type AudioItem, type CaptionWord, type Overlay, type TextItem, type VideoDoc } from '../doc'
import { clipSpans, pictureSpan, type ClipSpan } from '../timeline'
import { clamp } from './anim'

export interface ClipChange {
  /** Cut off the front of a video clip (negative: given back): what stays is that much earlier in it. */
  headCut?: Readonly<Record<string, number>>
  /** How much longer a clip's picture takes now, after a change of speed. */
  stretch?: Readonly<Record<string, number>>
  /** The part of clip `of` from `atMs` (from its start) is now the clip `id`. */
  split?: { of: string; id: string; atMs: number }
  /** Clip `id` is a new copy of clip `of`: what belongs to one is copied to the other. */
  copy?: { of: string; id: string }
  /** A picture is held while its narration line would now talk over the next one or run past the last clip. */
  hold?: boolean
  newId?: () => string
}

type Item = Overlay | TextItem | AudioItem

/** A hair's breadth: an item that sticks out of its clip by no more than this is still inside it. */
const SLACK = 100
const MIN_MS = 200

/** A clip's own stretch of the timeline: up to where the next one starts coming in. */
const slotEnd = (spans: readonly ClipSpan[], index: number) => spans[index + 1]?.startMs ?? spans[index].endMs
const mainEnd = (spans: readonly ClipSpan[]) => spans.at(-1)?.endMs ?? 0
const middle = (word: CaptionWord) => (word.startMs + word.endMs) / 2
const isVoice = (item: Item): item is AudioItem => 'role' in item && item.role === 'voice'
const isMusic = (item: Item) => 'role' in item && item.role === 'music'

/** The clips (by index) an item is on: one it belongs to, several it runs over, or none after the last clip. */
function coveredBy(spans: readonly ClipSpan[], startMs: number, endMs: number): number[] {
  if (startMs >= mainEnd(spans)) return []
  const length = endMs - startMs
  const on = spans.map((span, i) => ({ i, ms: Math.min(endMs, slotEnd(spans, i)) - Math.max(startMs, span.startMs), slot: slotEnd(spans, i) - span.startMs }))
  const most = on.reduce((best, one) => (one.ms > best.ms ? one : best), on[0])
  if (spans.some((span) => startMs >= span.startMs - SLACK && endMs <= span.endMs + SLACK)) return [most.i]
  const over = on.filter(({ ms, slot }) => ms > SLACK && (ms >= length * 0.25 || ms >= slot * 0.5))
  return over.length ? over.map((one) => one.i) : most.ms > 0 ? [most.i] : []
}

/** The clip an item belongs to, when it belongs to just one. */
export function clipOf(doc: VideoDoc, id: string): string | null {
  const item = [...doc.overlays, ...doc.texts, ...doc.audio].find((entry) => entry.id === id)
  if (!item || isMusic(item)) return null
  const spans = clipSpans(doc)
  const covered = coveredBy(spans, item.startMs, item.startMs + item.durationMs)
  return covered.length === 1 ? spans[covered[0]].clip.id : null
}

function place(before: VideoDoc, after: VideoDoc, change: ClipChange): VideoDoc {
  const { headCut = {}, stretch = {}, split, copy, newId = () => crypto.randomUUID() } = change
  const was = clipSpans(before)
  const now = clipSpans(after)
  const nowAt = new Map(now.map((span, i) => [span.clip.id, i]))
  const oldIds = new Set(was.map((span) => span.clip.id))
  const oldOrder = after.clips.map((clip) => clip.id).filter((id) => oldIds.has(id))
  const endDelta = mainEnd(now) - mainEnd(was)

  /** Where the moment `x` ms into the old clip `id` is now: which clip, and how far into it. */
  const spot = (id: string, x: number) => {
    if (split && id === split.of && x >= split.atMs) return { id: split.id, x: x - split.atMs }
    const cut = headCut[id] ?? 0
    // What started with the clip still does when footage comes back in front of it.
    return { id, x: (cut < 0 && x <= SLACK ? x : x - cut) * (stretch[id] ?? 1) }
  }
  const timeOf = (id: string, x: number): number => {
    const found = spot(id, x)
    const span = now[nowAt.get(found.id)!]
    return Math.round(span.startMs + clamp(found.x, 0, span.clip.durationMs))
  }
  const lastPiece = (id: string) => (split?.of === id ? split.id : id)
  const startOf = (id: string) => now[nowAt.get(id)!].startMs
  const endOfSlot = (id: string) => slotEnd(now, nowAt.get(id)!)
  /** An end that reached the end of its clip still does; any other stays with its moment of the picture. */
  const endTime = (index: number, endMs: number) => {
    const { id } = was[index].clip
    const past = endMs - slotEnd(was, index)
    return past >= -SLACK ? endOfSlot(lastPiece(id)) + past : timeOf(id, endMs - was[index].startMs)
  }

  /** The new start and end of an item, or null when its clip is gone and it goes too. */
  const moved = (item: Item): { startMs: number; endMs: number } | null => {
    const { startMs, durationMs } = item
    const endMs = startMs + durationMs
    const sound = 'role' in item
    const covered = coveredBy(was, startMs, endMs)
    if (!covered.length) return { startMs: startMs + endDelta, endMs: endMs + endDelta }
    const alive = covered.filter((i) => nowAt.has(was[i].clip.id))
    if (!alive.length) {
      if (covered.length === 1) return null
      const next = was.slice(covered.at(-1)! + 1).find((span) => nowAt.has(span.clip.id))
      const from = next ? startOf(next.clip.id) : Math.max(0, mainEnd(now) - durationMs)
      // A title or layer does not make the video longer than its pictures.
      return { startMs: from, endMs: sound ? from + durationMs : Math.min(from + durationMs, Math.max(mainEnd(now), from + MIN_MS)) }
    }
    const first = was[covered[0]]
    const last = covered.at(-1)!
    const places = alive.map((i) => oldOrder.indexOf(was[i].clip.id))
    const inOrder = places.every((at, i) => i === 0 || at === places[i - 1] + 1)
    if (inOrder) {
      const from = alive[0] === covered[0] ? timeOf(first.clip.id, startMs - first.startMs) : startOf(was[alive[0]].clip.id)
      const to = alive.at(-1) === last ? endTime(last, endMs) : endOfSlot(lastPiece(was[alive.at(-1)!].clip.id))
      return { startMs: from, endMs: sound ? from + durationMs : to }
    }
    // The same clips in another order, and the item covered all of them: it covers them all again.
    const sorted = places.toSorted((a, b) => a - b)
    const together = sorted.every((at, i) => i === 0 || at === sorted[i - 1] + 1)
    if (!sound && together && alive.length === covered.length && startMs <= first.startMs + SLACK && endMs >= slotEnd(was, last) - SLACK) {
      return { startMs: startOf(oldOrder[sorted[0]]), endMs: endOfSlot(oldOrder[sorted.at(-1)!]) }
    }
    const anchor = was[alive[0]]
    const from = alive[0] === covered[0] ? timeOf(anchor.clip.id, startMs - anchor.startMs) : startOf(anchor.clip.id)
    return { startMs: from, endMs: from + durationMs }
  }

  const fit = <T extends Item>(item: T, startMs: number, endMs: number): T => {
    const from = Math.round(clamp(startMs, 0, VIDEO_MAX_MS - Math.min(MIN_MS, item.durationMs)))
    const length = Math.round('role' in item ? item.durationMs : Math.max(Math.min(MIN_MS, item.durationMs), endMs - startMs))
    const durationMs = Math.min(length, VIDEO_MAX_MS - from)
    return from === item.startMs && durationMs === item.durationMs ? item : { ...item, startMs: from, durationMs }
  }

  /** The clip a narration line is tied to after the change. */
  const tie = (item: AudioItem, next: AudioItem): AudioItem => {
    const clipId = item.voice?.clipId
    if (!clipId) return next
    const at = was.findIndex((span) => span.clip.id === clipId)
    const covered = coveredBy(was, item.startMs, item.startMs + item.durationMs)
    const stays = at >= 0 && covered.includes(at) && nowAt.has(clipId)
    const on = stays ? spot(clipId, item.startMs + item.durationMs / 2 - was[at].startMs).id
      : now[coveredBy(now, next.startMs, next.startMs + next.durationMs)[0] ?? -1]?.clip.id ?? clipId
    return on === clipId ? next : { ...next, voice: { ...next.voice!, clipId: on } }
  }

  const placed = new Map<string, Item | null>()
  const copies = new Map<string, Item>()
  const extra: { overlays: Overlay[]; texts: TextItem[]; audio: AudioItem[] } = { overlays: [], texts: [], audio: [] }

  const run = <T extends Item>(track: keyof typeof extra, items: T[]): T[] => items.flatMap((item): T[] => {
    if (isMusic(item)) return [item]
    const covered = coveredBy(was, item.startMs, item.startMs + item.durationMs)
    const home = covered.length === 1 ? was[covered[0]] : null
    // A credit that stood for its clip's picture follows the picture, not the clip's edges.
    const picture = home && 'text' in item && isCreditOf(item.text, home.clip.credit)
      && item.startMs <= pictureSpan(was, covered[0]).startMs + SLACK && item.startMs + item.durationMs >= slotEnd(was, covered[0]) - SLACK
    const onPicture = <U extends Item>(entry: U, clipId: string): U => {
      const at = pictureSpan(now, nowAt.get(clipId)!)
      return fit(entry, at.startMs, at.endMs)
    }
    if (home && copy?.of === home.clip.id) {
      const from = startOf(copy.id) + item.startMs - home.startMs
      const past = item.startMs + item.durationMs - slotEnd(was, covered[0])
      const to = !('role' in item) && past >= -SLACK ? endOfSlot(copy.id) + past : from + item.durationMs
      let twin: T = fit({ ...structuredClone(item), id: newId() }, from, to)
      if (picture) twin = onPicture(twin, copy.id)
      if (isVoice(item) && item.voice?.clipId) twin = { ...twin, voice: { ...item.voice, clipId: copy.id } }
      copies.set(item.id, twin)
      ;(extra[track] as T[]).push(twin)
    }
    const to = moved(item)
    if (!to || (picture && !nowAt.has(home.clip.id))) { placed.set(item.id, null); return [] }
    let next = fit(item, to.startMs, to.endMs)
    if (picture) {
      next = onPicture(item, home.clip.id)
      if (split?.of === home.clip.id) (extra[track] as T[]).push(onPicture({ ...structuredClone(item), id: newId() }, split.id))
    }
    if (isVoice(item)) next = tie(item, next as AudioItem) as T
    placed.set(item.id, next)
    return [next]
  })

  const overlays = run('overlays', before.overlays)
  const texts = run('texts', before.texts)
  const audio = run('audio', before.audio)

  // Words belong to whatever speaks them: a sound or a film layer, else the clip under them.
  const speakers: Item[] = [
    ...before.audio.filter(isVoice), ...before.audio.filter((item) => item.role === 'sfx'),
    ...before.overlays.filter((item) => item.media.kind === 'video' && item.media.volume > 0),
  ]
  const shifted = (word: CaptionWord, byMs: number): CaptionWord => byMs ? { ...word, startMs: Math.max(0, Math.round(word.startMs + byMs)), endMs: Math.max(0, Math.round(word.endMs + byMs)) } : word
  const words = before.captions.words.flatMap((word): CaptionWord[] => {
    const at = middle(word)
    const speaker = speakers.find((item) => at >= item.startMs && at < item.startMs + item.durationMs)
    if (speaker) {
      const next = placed.get(speaker.id)
      const twin = copies.get(speaker.id)
      return [...(next ? [shifted(word, next.startMs - speaker.startMs)] : []), ...(twin ? [shifted(word, twin.startMs - speaker.startMs)] : [])]
    }
    const index = was.findLastIndex((span) => at >= span.startMs)
    if (index < 0 || at >= mainEnd(was)) return [shifted(word, endDelta)]
    const { clip, startMs } = was[index]
    const x = at - startMs
    const twin = copy?.of === clip.id ? [shifted(word, startOf(copy.id) - startMs)] : []
    const found = spot(clip.id, x)
    const span = now[nowAt.get(found.id) ?? -1]
    // Footage that was cut away takes its words with it.
    if (!span || (clip.media.kind === 'video' && (found.x < 0 || found.x > span.clip.durationMs))) return twin
    const [from, to] = [timeOf(clip.id, word.startMs - startMs), timeOf(clip.id, word.endMs - startMs)]
    return [from === word.startMs && to === word.endMs ? word : { ...word, startMs: from, endMs: Math.max(from, to) }, ...twin]
  })
  words.sort((a, b) => a.startMs - b.startMs)

  return {
    ...after,
    overlays: [...overlays, ...extra.overlays],
    texts: [...texts, ...extra.texts],
    audio: [...audio, ...extra.audio],
    captions: { ...after.captions, words },
  }
}

/**
 * A narration line that now runs into the next one, or past the last clip, though it did not before: by how much.
 * `startMs` is where the next line begins, null for the end of the video. `slack` is the overlap that is let pass.
 */
export function talkingOver(before: VideoDoc, result: VideoDoc, slack = SLACK): { startMs: number | null; byMs: number } | null {
  const lines = result.audio.filter(isVoice).toSorted((a, b) => a.startMs - b.startMs)
  const old = new Map(before.audio.map((item) => [item.id, item]))
  const end = (item: AudioItem) => item.startMs + item.durationMs
  for (let i = 1; i < lines.length; i++) {
    const [a, b] = [lines[i - 1], lines[i]]
    const byMs = end(a) - b.startMs
    const [was, then] = [old.get(a.id), old.get(b.id)]
    if (!was || !then || byMs <= Math.max(slack, Math.min(end(was), end(then)) - Math.max(was.startMs, then.startMs))) continue
    if (end(was) <= then.startMs + SLACK || end(then) <= was.startMs + SLACK) return { startMs: b.startMs, byMs }
  }
  const last = lines.at(-1)
  const was = last && old.get(last.id)
  if (!last || !was) return null
  const byMs = end(last) - mainEnd(clipSpans(result))
  const past = end(was) - mainEnd(clipSpans(before))
  return byMs > Math.max(slack, past) && past <= SLACK ? { startMs: null, byMs } : null
}

/**
 * `after` is `before` with another main track (`after.clips`); everything else in it is read from `before`. Returns
 * `after` with what hangs on the clips put where its clips went.
 */
export function follow(before: VideoDoc, after: VideoDoc, change: ClipChange = {}): VideoDoc {
  let clips = after.clips
  let result = place(before, after, change)
  if (!change.hold) return result
  for (let turn = 0; turn < clips.length; turn++) {
    const clash = talkingOver(before, result)
    if (!clash) break
    const spans = clipSpans({ clips })
    const next = clash.startMs === null ? clips.length : spans.findIndex((span) => Math.abs(span.startMs - clash.startMs!) <= SLACK)
    const front = clips[next - 1]
    // A film can't simply be held longer: its file has an end.
    if (!front || front.media.kind === 'video') break
    const byMs = Math.min(clash.byMs, VIDEO_MAX_MS - mainEnd(spans))
    if (byMs <= 0) break
    clips = clips.with(next - 1, { ...front, durationMs: front.durationMs + byMs })
    result = place(before, { ...after, clips }, change)
  }
  return result
}
