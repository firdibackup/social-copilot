import { newText } from '@/lib/video/defaults'
import { VIDEO_MAX_MS } from '@/lib/video/doc'
import { animMs, typewriterMs } from '@/lib/video/engine/anim'
import { frameAtOrAfter } from '@/lib/video/engine/arrange'
import { inLanguage, textFromPreset, type TextPreset } from '@/lib/video/presets'
import type { Editor } from './editor-context'
import { freeHeight } from './use-boxes'

/** Puts a new text in the look of `preset` at the playhead, and selects it. */
export function addText({ playhead, edit, select, seek, locale }: Pick<Editor, 'playhead' | 'edit' | 'select' | 'seek' | 'locale'>, preset: TextPreset) {
  const { y, ...look } = textFromPreset(preset)
  const item = newText(inLanguage(preset.sample, locale), 0, undefined, { ...look, transform: { x: 0.5, y, scale: 1, rotation: 0, opacity: 1 } })
  // Near the end of the longest video it starts early enough to fit.
  item.startMs = Math.max(0, Math.min(Math.round(playhead.get()), VIDEO_MAX_MS - item.durationMs))
  // A new text is not put on the subtitles, a credit or another text.
  edit((doc) => ({ ...doc, texts: [...doc.texts, { ...item, transform: { ...item.transform, y: freeHeight(doc, item) } }] }))
  select(item.id)
  // On its first frame the text is still coming in and can't be seen; show it once it has arrived.
  seek(frameAtOrAfter(item.startMs + (item.enter === 'typewriter' ? typewriterMs(item.durationMs, item.text.length) : animMs(item.durationMs))))
}
