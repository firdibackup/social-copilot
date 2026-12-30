/** Items that are selected, moved and deleted as one. A group is only the name its items share. */
import type { VideoDoc } from '../doc'

type Tracks = Pick<VideoDoc, 'clips' | 'overlays' | 'texts' | 'audio'>
const itemsOf = (doc: Tracks) => [...doc.clips, ...doc.overlays, ...doc.texts, ...doc.audio]

/** Gives every item the group that `of` says; undefined takes it out of its own. */
function regroup(doc: VideoDoc, of: (item: { id: string; group?: string }) => string | undefined): VideoDoc {
  const set = <T extends { id: string; group?: string }>(item: T): T => {
    const group = of(item)
    return group === item.group ? item : { ...item, group }
  }
  return { ...doc, clips: doc.clips.map(set), overlays: doc.overlays.map(set), texts: doc.texts.map(set), audio: doc.audio.map(set) }
}

/** `ids` with everything grouped with them; what was asked for stays last, so it stays the one the panel shows. */
export function withGroups(doc: Tracks, ids: readonly string[]): string[] {
  const items = itemsOf(doc)
  const groups = new Set(items.flatMap((item) => (item.group && ids.includes(item.id) ? [item.group] : [])))
  if (!groups.size) return [...ids]
  return [...items.filter((item) => item.group && groups.has(item.group) && !ids.includes(item.id)).map((item) => item.id), ...ids]
}

export const canGroup = (doc: Tracks, ids: readonly string[]): boolean => {
  const chosen = itemsOf(doc).filter((item) => ids.includes(item.id))
  return chosen.length > 1 && !(chosen[0].group && chosen.every((item) => item.group === chosen[0].group))
}
export const hasGroup = (doc: Tracks, ids: readonly string[]): boolean => itemsOf(doc).some((item) => item.group && ids.includes(item.id))

/** Makes one group of `ids`; null when there are not two things to hold together. */
export function group(doc: VideoDoc, ids: readonly string[], name: string): VideoDoc | null {
  if (!canGroup(doc, ids)) return null
  return regroup(doc, (item) => (ids.includes(item.id) ? name : item.group))
}

export function ungroup(doc: VideoDoc, ids: readonly string[]): VideoDoc | null {
  const groups = new Set(itemsOf(doc).flatMap((item) => (item.group && ids.includes(item.id) ? [item.group] : [])))
  return groups.size ? regroup(doc, (item) => (item.group && groups.has(item.group) ? undefined : item.group)) : null
}

/** Copies stand in groups of their own, not in those of what they were copied from. */
export function freshGroups(before: VideoDoc, after: VideoDoc, newId: () => string): VideoDoc {
  const old = new Set(itemsOf(before).map((item) => item.id))
  const names = new Map<string, string>()
  return regroup(after, (item) => {
    if (!item.group || old.has(item.id)) return item.group
    if (!names.has(item.group)) names.set(item.group, newId())
    return names.get(item.group)
  })
}
