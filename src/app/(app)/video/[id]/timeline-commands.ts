'use client'

import { useTranslations } from 'next-intl'
import { VIDEO_SIZES, type Clip } from '@/lib/video/doc'
import { newId } from '@/lib/video/defaults'
import { CAPTIONS_ID, hasLayer, shift, type Shift } from '@/lib/video/engine/layers'
import { keepFocus } from './next-focus'
import { combine, componentOf, takeApart } from '@/lib/video/engine/components'
import { componentsIn } from '@/lib/video/nested'
import { errorCode, videoApi } from '@/lib/video/client'
import { pinnedDoc } from './use-boxes'
import { duplicateMany, frameAtOrAfter, nudge, removeMany, splitAt, trimAt } from '@/lib/video/engine/arrange'
import { group, ungroup } from '@/lib/video/engine/groups'
import { toggleMarker } from '@/lib/video/engine/markers'
import { clipSpans } from '@/lib/video/engine/time'
import { TEXT_PRESETS } from '@/lib/video/presets'
import { addText } from './add-text'
import { useEditor } from './editor-context'
import { sourceLength } from './source-length'

export const COMPONENTS_CHANGED = 'video-components'

/** What the timeline's buttons, its menu and its keys do with the selection. */
export function useCommands() {
  const editor = useEditor()
  const t = useTranslations('video.kanvas')
  const all = useTranslations('video')
  const { latest, selection, playhead, edit, select, say, seek, files, locked } = editor
  const at = () => Math.round(playhead.get())

  return {
    split: () => {
      if (locked) return
      const made = splitAt(latest(), selection, at(), newId)
      if (made.tooClose) return say(t('tooClose'))
      if (!made.ids.length) return
      edit(() => made.doc)
      select(made.ids)
    },
    /** Cuts everything under the playhead, whatever is selected. */
    splitAll: () => {
      if (locked) return
      const now = latest()
      const made = splitAt(now, [...now.clips, ...now.overlays, ...now.texts, ...now.audio].map((item) => item.id), at(), newId)
      if (!made.ids.length) return say(t('tooClose'))
      edit(() => made.doc)
      select(made.ids)
    },
    marker: () => {
      if (locked) return
      const made = toggleMarker(latest(), at())
      if (made.added === null) return say(t('markersFull'), 'bad')
      edit(() => made.doc)
      say(t(made.added ? 'markerAdded' : 'markerGone'))
    },
    /** Turns the selected clips round, else the one at the playhead. */
    flip: (side: 'flipX' | 'flipY') => {
      if (locked) return
      const now = latest()
      const under = clipSpans(now).findLast((span) => at() >= span.startMs)?.clip.id
      const ids = now.clips.some((clip) => selection.includes(clip.id)) ? selection : [under]
      const other = side === 'flipX'
        ? (clip: Clip): Clip => ({ ...clip, flipX: !clip.flipX })
        : (clip: Clip): Clip => ({ ...clip, flipY: clip.flipY ? undefined : true })
      edit((before) => ({ ...before, clips: before.clips.map((clip) => ids.includes(clip.id) && clip.media.kind !== 'color' ? other(clip) : clip) }))
    },
    trim: (side: 'before' | 'after') => {
      if (locked) return
      const now = latest()
      const cut = trimAt(now, selection, at(), side, (id) => sourceLength(now, id, files))
      if (cut.tooClose) return say(t('tooClose'))
      if (cut.doc === now) return
      edit(() => cut.doc)
      if (side === 'before') seek(frameAtOrAfter(cut.atMs))
    },
    duplicate: () => {
      if (locked) return
      const made = duplicateMany(latest(), selection, newId)
      if (made.full) say(t('full'), 'bad')
      if (!made.ids.length) return
      edit(() => made.doc)
      select(made.ids)
    },
    remove: () => {
      if (locked) return
      const now = latest()
      const result = removeMany(now, selection)
      if (result.doc === now) return
      keepFocus()
      edit(() => result.doc)
      select(null)
      say(result.attached ? t('deletedWith', { count: result.attached }) : t(result.removed ? 'deleted' : 'captionsKept'))
    },
    nudge: (direction: -1 | 1) => {
      if (locked) return
      const now = latest()
      const next = nudge(now, selection, direction)
      if (next !== now) edit(() => next)
    },
    /** Puts what is selected over or under the other layers. */
    order: (where: Shift) => {
      if (locked) return
      const now = latest()
      if (!hasLayer(now, selection)) return say(all('lapis.pick'))
      const next = shift(now, selection, where)
      if (next === now) return say(all(where === 'front' || where === 'forward' ? 'lapis.isFront' : 'lapis.isBack'))
      edit(() => next)
    },
    group: () => {
      if (locked) return
      const made = group(latest(), selection, newId())
      if (!made) return say(t('groupNeeds'))
      edit(() => made)
      say(t('grouped'))
    },
    ungroup: () => {
      const made = locked ? null : ungroup(latest(), selection)
      if (!made) return
      edit(() => made)
      say(t('ungrouped'))
    },
    /** One component of what is selected, where and when it is. */
    combine: () => {
      if (locked) return
      const now = pinnedDoc(latest(), selection)
      const id = newId()
      const made = combine(now, selection, all('komponen.defaultName', { number: componentsIn(now).length + 1 }), id)
      if (typeof made === 'string') return say(all(`komponen.problem.${made}`), 'bad')
      edit(() => made)
      select(id)
      say(all('komponen.made'))
    },
    takeApart: (id = selection.at(-1) ?? '') => {
      const now = latest()
      if (locked || !componentOf(now, id)) return
      const { width, height } = VIDEO_SIZES[now.ratio]
      const made = takeApart(now, id, newId, width / height)
      if (!made) return say(all('komponen.problem.full'), 'bad')
      edit(() => made.doc)
      select(made.ids)
      say(all('komponen.apartDone'))
    },
    /** Puts the component in the account's own library, to be used in any video. */
    keep: async (id: string) => {
      const media = componentOf(latest(), id)
      if (!media) return
      try {
        await videoApi('components', { method: 'POST', body: { name: media.name, media } })
        window.dispatchEvent(new Event(COMPONENTS_CHANGED))
        say(all('komponen.kept'))
      } catch (cause) {
        say(all(`errors.${errorCode(cause)}`), 'bad')
      }
    },
    selectAll: () => {
      const now = latest()
      select([...now.clips, ...now.overlays, ...now.texts, ...now.audio].map((item) => item.id).concat(now.captions.on && now.captions.words.length ? [CAPTIONS_ID] : []))
    },
    newText: () => { if (!locked) addText(editor, TEXT_PRESETS[0]) },
  }
}
export type Commands = ReturnType<typeof useCommands>
