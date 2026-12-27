import { newId } from '@/lib/video/defaults'
import { VIDEO_MAX_MS, type VideoDoc } from '@/lib/video/doc'
import { CAPTIONS_ID } from '@/lib/video/engine/boxes'
import { clipSpans, duplicate, MIN_ITEM_MS, remove, reorderClip, split } from '@/lib/video/engine'
import { docDurationMs } from '@/lib/video/timeline'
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
export function itemActions({ selection, latest, playhead, edit, select, full }: {
  selection: readonly string[]; latest: () => VideoDoc; playhead: Playhead; edit: Edit; select: (ids: readonly string[]) => void; full: () => void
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
      if (target && at - startMs >= MIN_ITEM_MS && endMs - at >= MIN_ITEM_MS) edit((before) => split(before, target, at, newId()))
    },
    copy: () => {
      const items = selection.filter((id) => id !== CAPTIONS_ID)
      if (!items.length) return
      const made: string[] = []
      const next = items.reduce((doc, id) => { made.push(newId()); return duplicate(doc, id, made.at(-1)!) }, latest())
      if (docDurationMs(next) > VIDEO_MAX_MS) return full()
      edit(() => next)
      select(made)
    },
    remove: () => { if (selection.length) edit((now) => selection.reduce(remove, now)) },
    move: (by) => { if (lead) edit((now) => reorderClip(now, lead, now.clips.findIndex((clip) => clip.id === lead) + by)) },
  }
}
