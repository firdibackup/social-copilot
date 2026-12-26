import { newText } from '@/lib/video/defaults'
import { VIDEO_MAX_MS } from '@/lib/video/doc'
import { textFromPreset, type TextPreset } from '@/lib/video/presets'
import type { Editor } from './editor-context'

/** Puts a new text in the look of `preset` at the playhead, and selects it. */
export function addText({ playhead, edit, select }: Pick<Editor, 'playhead' | 'edit' | 'select'>, preset: TextPreset) {
  const { y, ...look } = textFromPreset(preset)
  const item = newText(preset.sample, 0, undefined, { ...look, transform: { x: 0.5, y, scale: 1, rotation: 0, opacity: 1 } })
  // Near the end of the longest video it starts early enough to fit.
  item.startMs = Math.max(0, Math.min(Math.round(playhead.get()), VIDEO_MAX_MS - item.durationMs))
  edit((doc) => ({ ...doc, texts: [...doc.texts, item] }))
  select(item.id)
}
