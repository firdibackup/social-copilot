/** Copy, cut and paste. What is copied is a piece of a project of its own, so it can be pasted in another one. */
import { MAX_DEPTH, VIDEO_MAX_MS, type AudioItem, type CaptionWord, type Clip, type Overlay, type TextItem, type VideoDoc } from '../doc'
import { clipSpans } from '../timeline'
import { clipOf, follow } from './attach'
import { depthOf } from './components'
import { MIN_ITEM_MS } from './edit'
import { freshGroups } from './groups'

export interface Copied {
  clips: Clip[]
  overlays: Overlay[]
  texts: TextItem[]
  audio: AudioItem[]
  words: CaptionWord[]
  /** What belongs to a copied clip, with that clip's id; the other items only keep their distance to each other. */
  homes: Readonly<Record<string, string>>
  /** Where each copied clip began. */
  starts: Readonly<Record<string, number>>
}

const middle = (word: CaptionWord) => (word.startMs + word.endMs) / 2

/** The chosen items, with everything that belongs to a chosen clip; null when nothing of it can be copied. */
export function copyItems(doc: VideoDoc, ids: readonly string[]): Copied | null {
  const spans = clipSpans(doc)
  const chosen = spans.filter(({ clip }) => ids.includes(clip.id))
  const homes: Record<string, string> = {}
  const take = <T extends { id: string }>(items: readonly T[]): T[] => items.filter(({ id }) => {
    const home = clipOf(doc, id)
    if (home && chosen.some(({ clip }) => clip.id === home)) homes[id] = home
    return ids.includes(id) || id in homes
  })
  const [overlays, texts, audio] = [take(doc.overlays), take(doc.texts), take(doc.audio)]
  if (!chosen.length && !overlays.length && !texts.length && !audio.length) return null
  // The words that are said in what is copied go with it.
  const heard: readonly (readonly [number, number])[] = [
    ...chosen.map(({ startMs, endMs }) => [startMs, endMs] as const),
    ...audio.filter((item) => item.role === 'voice').map((item) => [item.startMs, item.startMs + item.durationMs] as const),
  ]
  return structuredClone({
    clips: chosen.map(({ clip }) => clip), overlays, texts, audio, homes,
    words: doc.captions.words.filter((word) => heard.some(([from, to]) => middle(word) >= from && middle(word) < to)),
    starts: Object.fromEntries(chosen.map(({ clip, startMs }) => [clip.id, startMs])),
  })
}

/** Clips go in at the cut under the playhead, else after the clip it is on. */
export function pasteIndex(doc: Pick<VideoDoc, 'clips'>, atMs: number): number {
  const spans = clipSpans(doc)
  const at = spans.findIndex((span) => atMs < span.endMs - 100)
  return at < 0 ? spans.length : atMs <= spans[at].startMs + 100 ? at : at + 1
}

/**
 * Puts `copied` in `doc` at `atMs`. `depthLeft` is how many components deep it may still go here. `ids`: what was
 * added, the chosen clips or else the loose items; `atMs`: where it begins.
 */
export function pasteItems(doc: VideoDoc, copied: Copied, atMs: number, newId: () => string, depthLeft = MAX_DEPTH): { doc: VideoDoc; ids: string[]; atMs: number } | 'full' | 'deep' {
  if (depthOf(copied) > depthLeft) return 'deep'
  const loose = [...copied.overlays, ...copied.texts, ...copied.audio].filter((item) => !(item.id in copied.homes))
  const clipIds = new Map(copied.clips.map((clip) => [clip.id, newId()]))
  const index = pasteIndex(doc, atMs)
  const clips = doc.clips.toSpliced(index, 0, ...copied.clips.map((clip) => ({ ...clip, id: clipIds.get(clip.id)! })))
  const spans = clipSpans({ clips })
  if (copied.clips.length && (spans.at(-1)?.endMs ?? 0) > VIDEO_MAX_MS) return 'full'
  const begins = copied.clips.length ? spans[index].startMs : Math.round(atMs)
  const from = copied.clips.length ? copied.starts[copied.clips[0].id] : Math.min(...loose.map((item) => item.startMs))
  const byClip = new Map(copied.clips.map((clip, i) => [clip.id, spans[index + i].startMs - copied.starts[clip.id]]))
  const shiftOf = (id: string) => byClip.get(copied.homes[id]) ?? begins - from

  const ids = copied.clips.map((clip) => clipIds.get(clip.id)!)
  let full = false
  const place = <T extends Overlay | TextItem | AudioItem>(items: readonly T[]): T[] => items.map((item) => {
    const startMs = Math.max(0, item.startMs + shiftOf(item.id))
    const durationMs = Math.min(item.durationMs, VIDEO_MAX_MS - startMs)
    if (durationMs < Math.min(MIN_ITEM_MS, item.durationMs)) full = true
    const id = newId()
    if (!(item.id in copied.homes)) ids.push(id)
    const clipId = 'voice' in item ? clipIds.get(item.voice?.clipId ?? '') : undefined
    return { ...item, id, startMs, durationMs, ...(clipId && 'voice' in item && { voice: { ...item.voice, clipId } }) }
  })
  const [overlays, texts, audio] = [place(copied.overlays), place(copied.texts), place(copied.audio)]
  if (full) return 'full'

  const wordShift = (word: CaptionWord) => {
    const speaker = copied.audio.find((item) => item.role === 'voice' && middle(word) >= item.startMs && middle(word) < item.startMs + item.durationMs)
    if (speaker) return shiftOf(speaker.id)
    const home = copied.clips.findLast((clip) => middle(word) >= copied.starts[clip.id])
    return (home && byClip.get(home.id)) ?? begins - from
  }
  const words = copied.words.map((word) => { const by = wordShift(word); return { ...word, startMs: word.startMs + by, endMs: word.endMs + by } })

  const base = copied.clips.length ? follow(doc, { ...doc, clips }) : doc
  const next = structuredClone({
    ...base,
    overlays: [...base.overlays, ...overlays], texts: [...base.texts, ...texts], audio: [...base.audio, ...audio],
    captions: { ...base.captions, words: [...base.captions.words, ...words].sort((a, b) => a.startMs - b.startMs) },
  })
  return { doc: freshGroups(doc, next, newId), ids, atMs: begins }
}
