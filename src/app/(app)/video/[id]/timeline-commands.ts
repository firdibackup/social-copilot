'use client'

import { useTranslations } from 'next-intl'
import { newId } from '@/lib/video/defaults'
import { CAPTIONS_ID } from '@/lib/video/engine/boxes'
import { keepFocus } from './next-focus'
import { duplicateMany, frameAtOrAfter, nudge, removeMany, splitAt, trimAt } from '@/lib/video/engine/arrange'
import { TEXT_PRESETS } from '@/lib/video/presets'
import { addText } from './add-text'
import { useEditor } from './editor-context'
import { sourceLength } from './source-length'

/** What the timeline's buttons, its menu and its keys do with the selection. */
export function useCommands() {
  const editor = useEditor()
  const t = useTranslations('video.kanvas')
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
    selectAll: () => {
      const now = latest()
      select([...now.clips, ...now.overlays, ...now.texts, ...now.audio].map((item) => item.id).concat(now.captions.on && now.captions.words.length ? [CAPTIONS_ID] : []))
    },
    newText: () => { if (!locked) addText(editor, TEXT_PRESETS[0]) },
  }
}
export type Commands = ReturnType<typeof useCommands>
