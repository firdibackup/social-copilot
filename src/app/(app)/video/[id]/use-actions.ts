import { newId } from '@/lib/video/defaults'
import type { VideoDoc } from '@/lib/video/doc'
import { CAPTIONS_ID } from '@/lib/video/engine/boxes'
import { duplicateMany, removeMany } from '@/lib/video/engine/arrange'
import { clipSpans, MIN_ITEM_MS, reorderClip, split } from '@/lib/video/engine'
import { keepFocus } from './next-focus'
import type { Edit } from './use-project'
import type { Playhead } from './use-player'

export interface ItemActions {
  /** Cuts the selected item, else the clip under the playhead. */
  split: () => void
  copy: () => void
  remove: () => void
  move: (by: -1 | 1) => void
}

/** What the toolbar, the menu and the keys do with the selected items. */
export function itemActions({ selection, latest, playhead, edit, select, full, gone }: {
  selection: readonly string[]; latest: () => VideoDoc; playhead: Playhead; edit: Edit; select: (ids: readonly string[]) => void; full: () => void
  /** Says that `count` things went along with what was deleted. */
  gone: (count: number) => void
}): ItemActions {
  const lead = selection.at(-1) ?? null
  return {
    split: () => {
      const now = latest()
      const at = Math.round(playhead.get())
      const item = [...now.overlays, ...now.texts, ...now.audio].find((one) => one.id === lead)
      const clip = clipSpans(now).find((span) => at >= span.startMs && at < span.endMs)
      const [target, startMs, endMs] = item ? [item.id, item.startMs, item.startMs + item.durationMs] : clip ? [clip.clip.id, clip.startMs, clip.endMs] : [null, 0, 0]
      // Too close to an edge there is nothing to cut off.
      if (target && at - startMs >= MIN_ITEM_MS && endMs - at >= MIN_ITEM_MS) edit((before) => split(before, target, at, newId(), newId))
    },
    copy: () => {
      const items = selection.filter((id) => id !== CAPTIONS_ID)
      if (!items.length) return
      const made = duplicateMany(latest(), items, newId)
      if (made.full) return full()
      edit(() => made.doc)
      select(made.ids)
    },
    remove: () => {
      if (!selection.length) return
      const result = removeMany(latest(), selection)
      keepFocus()
      edit(() => result.doc)
      if (result.attached) gone(result.attached)
    },
    move: (by) => { if (lead) edit((now) => reorderClip(now, lead, now.clips.findIndex((clip) => clip.id === lead) + by)) },
  }
}
