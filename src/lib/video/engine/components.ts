/**
 * Several items made one component, and the way back. Pure. What lies in a component keeps its place on the frame and
 * its times counted from the component's start.
 */
import { isCreditOf, newClip, newOverlay } from '../defaults'
import { isPlayed, MAX_DEPTH, VIDEO_MAX_MS, type AudioItem, type Clip, type Component, type Keyframe, type Media, type Overlay, type TextItem, type Tracks, type Transform, type VideoDoc } from '../doc'
import { componentsIn, contentsDoc } from '../nested'
import { clipSpans, componentMs, pictureSpan } from '../timeline'
import { DOC_LIMITS } from '../validate'
import { keyframed } from './anim'
import { follow } from './attach'
import { cutOut } from './cut'
import { MIN_ITEM_MS, setSpeed } from './edit'
import { isLayered, lanes, unfold } from './layers'

/** Shown to its end, give or take a frame. */
const FRAME = 34

export const componentOf = (doc: Pick<Tracks, 'clips' | 'overlays'>, id: string): Component | null => {
  const media = [...doc.clips, ...doc.overlays].find((item) => item.id === id)?.media
  return media?.kind === 'group' ? media : null
}

/** How many components lie in each other in it, at most. */
export const depthOf = (tracks: Pick<Tracks, 'clips' | 'overlays'>): number => Math.max(0, ...componentsIn(tracks).map((one) => 1 + depthOf(one)))

/** `gap`: the chosen clips don't follow each other. `outside`: something chosen starts before or ends after the clips it would go with. */
export type CombineProblem = 'nothing' | 'gap' | 'outside' | 'deep'
type Chosen = { clips: Clip[]; from: number; overlays: Overlay[]; texts: TextItem[]; audio: AudioItem[]; startMs: number; endMs: number }

/** What of `ids` goes into the component. Music stays on its track: it belongs to the whole video. */
function chosenOf(doc: VideoDoc, ids: readonly string[]): Chosen | CombineProblem {
  const has = ({ id }: { id: string }) => ids.includes(id)
  const spans = clipSpans(doc)
  const run = spans.filter(({ clip }) => has(clip))
  const overlays = doc.overlays.filter(has)
  const audio = doc.audio.filter((item) => has(item) && item.role !== 'music')
  // The line that names a picture's maker goes where the picture goes.
  const credits = run.flatMap(({ clip, index }) => {
    const { startMs, endMs } = pictureSpan(spans, index)
    return doc.texts.filter((item) => isCreditOf(item.text, clip.credit) && item.startMs < endMs && item.startMs + item.durationMs > startMs).map(({ id }) => id)
  })
  const texts = doc.texts.filter((item) => has(item) || credits.includes(item.id))
  if (!run.length && !overlays.length && !texts.length) return 'nothing'
  if (depthOf({ clips: run.map(({ clip }) => clip), overlays }) >= MAX_DEPTH) return 'deep'
  const timed = [...overlays, ...texts.filter((item) => !credits.includes(item.id)), ...audio]
  const starts = timed.map((item) => item.startMs)
  const ends = timed.map((item) => item.startMs + item.durationMs)
  if (!run.length) return { clips: [], from: -1, overlays, texts, audio, startMs: Math.min(...starts), endMs: Math.max(...ends) }
  const [first, last] = [run[0], run.at(-1)!]
  if (last.index - first.index >= run.length) return 'gap'
  // Behind the last clip there is nothing it could push away.
  const open = last.index === spans.length - 1
  if (Math.min(first.startMs, ...starts) < first.startMs - FRAME || (!open && Math.max(last.endMs, ...ends) > last.endMs + FRAME)) return 'outside'
  return {
    clips: run.map(({ clip }) => clip), from: first.index, overlays, texts, audio, startMs: first.startMs,
    endMs: open ? Math.max(last.endMs, ...ends) : last.endMs,
  }
}

export function combineProblem(doc: VideoDoc, ids: readonly string[]): CombineProblem | null {
  const chosen = chosenOf(doc, ids)
  return typeof chosen === 'string' ? chosen : null
}

/**
 * Makes one component of `ids`: a clip when main-track clips are among them, else a layer. Everything stays where and
 * when it was. The caller pins the texts first (`pinTexts`), because the layout of the whole project no longer sees them.
 */
export function combine(doc: VideoDoc, ids: readonly string[], name: string, id: string): VideoDoc | CombineProblem {
  const chosen = chosenOf(doc, ids)
  if (typeof chosen === 'string') return chosen
  const { clips, from, startMs, endMs } = chosen
  const inside = new Set([...clips, ...chosen.overlays, ...chosen.texts, ...chosen.audio].map((item) => item.id))
  const shift = <T extends Overlay | TextItem | AudioItem>(item: T): T => ({ ...item, group: undefined, startMs: Math.max(0, item.startMs - startMs) })
  const media: Component = {
    kind: 'group', name, trimStartMs: 0, speed: 1, volume: 1,
    clips: clips.map((clip, i) => ({ ...clip, group: undefined, ...(i === 0 && { transition: { ...clip.transition, kind: 'none' as const } }) })),
    overlays: chosen.overlays.map(shift), texts: chosen.texts.map(shift),
    audio: chosen.audio.map((item) => {
      const tied = item.voice?.clipId
      return shift(tied && !inside.has(tied) ? { ...item, voice: { ...item.voice!, clipId: null } } : item)
    }),
  }
  const durationMs = endMs - startMs
  const stays = ({ id: one }: { id: string }) => !inside.has(one)
  const rest: VideoDoc = {
    ...doc, overlays: doc.overlays.filter(stays), texts: doc.texts.filter(stays),
    audio: doc.audio.filter(stays).map((item) => (item.voice?.clipId && inside.has(item.voice.clipId) ? { ...item, voice: { ...item.voice, clipId: id } } : item)),
  }
  if (!clips.length) {
    const at = Math.max(...chosen.overlays.map((item) => doc.overlays.indexOf(item)))
    const index = chosen.overlays.length ? doc.overlays.slice(0, at).filter(stays).length : rest.overlays.length
    if (rest.overlays.length >= DOC_LIMITS.overlays) return 'nothing'
    const numbers = [...chosen.overlays, ...chosen.texts].map((item) => item.layer ?? Infinity)
    const layer = Math.max(...numbers)
    return { ...rest, overlays: rest.overlays.toSpliced(index, 0, { ...wholeFrame(media, startMs, durationMs, id), ...(layer < Infinity && { layer }) }) }
  }
  // As long as they last now: next to a longer clip a transition would else take more of its time.
  const spans = clipSpans(doc)
  const lasting = (clip: Clip, ms: number) => ({ ...clip, transition: { ...clip.transition, ...(ms > 0 && { durationMs: ms }) } })
  const made = lasting(newClip(media, durationMs, { id, transition: clips[0].transition }), spans[from].transitionMs)
  const after = doc.clips[from + clips.length]
  return { ...rest, clips: doc.clips.toSpliced(from, clips.length + (after ? 1 : 0), made, ...(after ? [lasting(after, spans[from + clips.length].transitionMs)] : [])) }
}

/** A component as a layer over the whole frame, its items where they were. */
export const wholeFrame = (media: Component, startMs: number, durationMs: number, id?: string): Overlay =>
  newOverlay(media, startMs, durationMs, { ...(id && { id }), width: 1, height: 1, radius: 0, enter: 'none', exit: 'none' })

/** Where an item of a component stands on the frame once the component around it, placed by `outer`, is gone. */
function outside(outer: Transform, ratio: number) {
  const turn = (outer.rotation * Math.PI) / 180
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const point = (x: number, y: number) => {
    const [dx, dy] = [(x - 0.5) * ratio * outer.scale, (y - 0.5) * outer.scale]
    return { x: outer.x + (dx * cos - dy * sin) / ratio, y: outer.y + dx * sin + dy * cos }
  }
  return <T extends Overlay | TextItem>(item: T): T => {
    const frame = (one: Keyframe): Keyframe => ({
      ...one,
      ...((one.x !== undefined || one.y !== undefined) && (() => { const at = keyframed(item.transform, item.keyframes, one.atMs); return point(at.x, at.y) })()),
      ...(one.scale !== undefined && { scale: one.scale * outer.scale }), ...(one.rotation !== undefined && { rotation: one.rotation + outer.rotation }),
      ...(one.opacity !== undefined && { opacity: one.opacity * outer.opacity }),
    })
    const { x, y, scale, rotation, opacity } = item.transform
    return { ...item, keyframes: item.keyframes.map(frame), transform: { ...point(x, y), scale: scale * outer.scale, rotation: rotation + outer.rotation, opacity: opacity * outer.opacity } }
  }
}

/**
 * A component taken apart: what is seen of it goes back on the tracks, at normal speed. Its own effects, animation and
 * keyframes go with it. Null when it is no component or the project has no room for its items.
 */
export function takeApart(doc: VideoDoc, id: string, newId: () => string, frameRatio: number): { doc: VideoDoc; ids: string[] } | null {
  if (!componentOf(doc, id)) return null
  const plain = setSpeed(doc, id, 1)
  const index = plain.clips.findIndex((clip) => clip.id === id)
  const holder = index < 0 ? plain.overlays.find((item) => item.id === id)! : plain.clips[index]
  const media = holder.media as Component
  const { trimStartMs: from, volume } = media
  const until = from + holder.durationMs
  const cut = cutOut(contentsDoc(media), [{ fromMs: until, toMs: Math.max(until, 10 * VIDEO_MAX_MS) }, { fromMs: 0, toMs: from }], newId)
  // Names of their own: a copy of the same component may have been taken apart before.
  const ids = new Map([...cut.clips, ...cut.overlays, ...cut.texts, ...cut.audio].map((item) => [item.id, newId()]))
  const groups = new Map<string, string>()
  const groupOf = (name?: string) => {
    if (!name) return undefined
    if (!groups.has(name)) groups.set(name, newId())
    return groups.get(name)
  }
  const heard = (one: Media): Media => (isPlayed(one) ? { ...one, volume: Math.min(2, one.volume * volume) } : one)
  const place = index < 0 ? outside((holder as Overlay).transform, frameRatio) : <T,>(item: T) => item
  const startMs = index < 0 ? (holder as Overlay).startMs : clipSpans(plain)[index].startMs
  const back = <T extends Overlay | TextItem | AudioItem>(item: T): T => ({ ...item, id: ids.get(item.id)!, group: groupOf(item.group), startMs: item.startMs + startMs })
  const clips = cut.clips.map((clip) => ({ ...clip, id: ids.get(clip.id)!, group: groupOf(clip.group), media: heard(clip.media) }))
  const overlays = cut.overlays.map((item) => back(place({ ...item, media: heard(item.media) })))
  const texts = cut.texts.map((item) => back(place(item)))
  const audio = cut.audio.map((item) => back({
    ...item, volume: Math.min(2, item.volume * volume),
    ...(item.voice && { voice: { ...item.voice, clipId: (item.voice.clipId && ids.get(item.voice.clipId)) || null } }),
  }))
  let next: VideoDoc
  if (index < 0) {
    // A layer has no main track to give its clips back to: each becomes a layer of its own.
    const spans = clipSpans(cut)
    const layers = clips.map((clip, i) => place(newOverlay(clip.media, startMs + spans[i].startMs, clip.durationMs, {
      id: clip.id, group: clip.group, look: clip.look, effects: clip.effects, crop: clip.crop, width: 1, height: 1, radius: 0, enter: 'none', exit: 'none',
    })))
    const at = plain.overlays.indexOf(holder as Overlay)
    next = { ...plain, overlays: plain.overlays.toSpliced(at, 1, ...layers, ...overlays) }
  } else {
    const kept: Clip[] = [...clips]
    const left = holder.durationMs - (clipSpans({ clips }).at(-1)?.endMs ?? 0)
    // Where the component had words but no picture, the ground of the project stands.
    if (left >= MIN_ITEM_MS || !kept.length) kept.push(newClip({ kind: 'color', color: plain.background }, Math.max(MIN_ITEM_MS, left), { id: newId() }))
    const joint = (transition: Clip['transition'], beside: Clip) => ({ ...transition, durationMs: Math.min(transition.durationMs, Math.floor(beside.durationMs / 2)) })
    const { transition } = holder as Clip
    // The transitions around it first, as short as its first and last clip make them, so everything after is in time.
    const settled = follow(plain, { ...plain, clips: plain.clips.map((clip, i) => (i === index && i > 0 ? { ...clip, transition: joint(transition, kept[0]) } : i === index + 1 ? { ...clip, transition: joint(clip.transition, kept.at(-1)!) } : clip)) })
    const shifted = clipSpans(settled)[index].startMs - startMs
    const moved = <T extends { startMs: number }>(item: T) => (shifted ? { ...item, startMs: item.startMs + shifted } : item)
    kept[0] = { ...kept[0], transition: settled.clips[index].transition }
    next = {
      ...settled, clips: settled.clips.toSpliced(index, 1, ...kept), overlays: [...settled.overlays, ...overlays.map(moved)],
      audio: settled.audio.map((item) => (item.voice?.clipId === id ? { ...item, voice: { ...item.voice, clipId: kept[0].id } } : item)),
    }
    texts.forEach((item, i) => { texts[i] = moved(item) })
    audio.forEach((item, i) => { audio[i] = moved(item) })
  }
  next = { ...next, texts: [...next.texts, ...texts], audio: [...next.audio, ...audio] }
  if (next.clips.length > DOC_LIMITS.clips || next.overlays.length > DOC_LIMITS.overlays || next.texts.length > DOC_LIMITS.texts || next.audio.length > DOC_LIMITS.audio) return null
  if (isLayered(plain) || isLayered(cut)) {
    // The clips of a layer lie under all else that was in it.
    const inside = [...(index < 0 ? clips.map(({ id: one }) => [one]) : []), ...lanes(cut).map((row) => row.ids.flatMap((one) => ids.get(one) ?? []))]
    next = unfold(plain, id, inside, next)
  }
  const had = new Set([...plain.clips, ...plain.overlays, ...plain.texts, ...plain.audio].map((item) => item.id))
  return { doc: next, ids: [...next.clips, ...next.overlays, ...next.texts, ...next.audio].map((item) => item.id).filter((one) => !had.has(one)) }
}

/** The media of an item changed; a component's name, say. */
export const withComponent = (doc: VideoDoc, id: string, change: (media: Component) => Component): VideoDoc => {
  const set = <T extends Clip | Overlay>(item: T): T => (item.id === id && item.media.kind === 'group' ? { ...item, media: change(item.media) } : item)
  return { ...doc, clips: doc.clips.map(set), overlays: doc.overlays.map(set) }
}

/** What lies in the component at `path` as a project to edit, on the ground of the whole one; null when it is gone. */
export function opened(root: VideoDoc, path: readonly string[]): VideoDoc | null {
  let doc: VideoDoc = root
  for (const id of path) {
    const media = componentOf(doc, id)
    if (!media) return null
    doc = contentsDoc(media, root.ratio)
  }
  return path.length ? { ...doc, background: root.background } : root
}

/**
 * `next`, edited as the inside of the component at `path`, put back. A component that was shown to its end still is,
 * so it lasts longer or shorter with what lies in it, and the main track closes up. Shape and ground are the project's.
 */
export function putBack(root: VideoDoc, path: readonly string[], next: VideoDoc): VideoDoc {
  if (!path.length) return next
  const above = opened(root, path.slice(0, -1))
  const id = path.at(-1)!
  const old = above && componentOf(above, id)
  if (!above || !old) return root
  const { clips, overlays, texts, audio } = next
  const media: Component = { ...old, clips, overlays, texts, audio }
  const [was, now] = [componentMs(old), componentMs(media)]
  const resized = <T extends Clip | Overlay>(item: T): T => {
    if (item.id !== id) return item
    const trimStartMs = Math.min(old.trimStartMs, Math.max(0, now - MIN_ITEM_MS))
    const room = Math.round((now - trimStartMs) / old.speed)
    const toEnd = old.trimStartMs + item.durationMs * old.speed >= was - FRAME * old.speed
    const durationMs = now ? Math.max(MIN_ITEM_MS, toEnd ? room : Math.min(item.durationMs, room)) : item.durationMs
    return { ...item, media: { ...media, trimStartMs }, durationMs }
  }
  const changed = { ...above, clips: above.clips.map(resized) }
  const same = changed.clips.every((clip, i) => clip.durationMs === above.clips[i].durationMs)
  const placed = same ? changed : follow(above, changed, { hold: true })
  const outer = putBack(root, path.slice(0, -1), { ...placed, overlays: placed.overlays.map(resized) })
  return { ...outer, ratio: next.ratio, background: next.background }
}

/** The room a component takes when it is put in: as long as it plays, up to the limit of a video. */
export const fullLength = (media: Component): number =>
  Math.max(MIN_ITEM_MS, Math.min(VIDEO_MAX_MS, Math.round((componentMs(media) - media.trimStartMs) / media.speed)))

/** The part of `path` that still leads to a component. */
export function openPath(root: VideoDoc, path: readonly string[]): readonly string[] {
  let tracks: Pick<Tracks, 'clips' | 'overlays'> = root
  for (const [depth, id] of path.entries()) {
    const media = componentOf(tracks, id)
    if (!media) return path.slice(0, depth)
    tracks = media
  }
  return path
}

const placed = (doc: VideoDoc, id: string): { startMs: number; durationMs: number; media: Component } | null => {
  const media = componentOf(doc, id)
  if (!media) return null
  const span = clipSpans(doc).find(({ clip }) => clip.id === id)
  if (span) return { startMs: span.startMs, durationMs: span.clip.durationMs, media }
  const { startMs, durationMs } = doc.overlays.find((item) => item.id === id)!
  return { startMs, durationMs, media }
}
const within = (ms: number, end: number) => Math.max(0, Math.min(Math.max(0, end - FRAME), ms))

/** Moment `ms` of `doc` on the clock of its component `id`, and back. Outside the component it is the nearest moment in it. */
export function insideMs(doc: VideoDoc, id: string, ms: number): number {
  const at = placed(doc, id)
  return at ? Math.round(at.media.trimStartMs + within(ms - at.startMs, at.durationMs) * at.media.speed) : 0
}
export function outsideMs(doc: VideoDoc, id: string, ms: number): number {
  const at = placed(doc, id)
  return at ? Math.round(at.startMs + within((ms - at.media.trimStartMs) / at.media.speed, at.durationMs)) : 0
}
