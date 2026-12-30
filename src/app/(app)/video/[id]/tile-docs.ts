import type { Locale } from '@/i18n/locale-config'
import { emptyDoc, newText } from '@/lib/video/defaults'
import { isStyled, type TextItem, type TextStyle, type VideoDoc } from '@/lib/video/doc'
import { CAPTION_SAMPLE, inLanguage, SUPER_PRESETS, type CaptionPreset, type TextPreset } from '@/lib/video/presets'
import type { Sticker } from '@/lib/video/stickers'

/** The small documents behind the tiles of the Text and Subtitle panels. */

export const TEXT_LOOP_MS = 2200
export const CAPTION_LOOP_MS = 1800

const alone = (id: string, text: string, scale: number, look: Partial<TextItem>, width = 0.92): VideoDoc => ({
  ...emptyDoc(), background: '#27272a',
  texts: [{ ...newText(text, 0, TEXT_LOOP_MS, { ...look, width: width / scale, transform: { x: 0.5, y: 0.5, scale, rotation: 0, opacity: 1 } }), id }],
})

/** A preset alone on a dark tile, large enough to read. */
export function textTile(preset: TextPreset, locale: Locale): VideoDoc {
  const { style, enter, exit, enterMs } = preset
  const sample = inLanguage(preset.sample, locale)
  // About as large as the longest line allows, and never so large that a word is broken.
  const letter = style.size * (style.uppercase ? 0.75 : 0.62) * (1 + style.letterSpacing)
  const longest = (parts: string[]) => Math.max(...parts.map((part) => part.length)) * letter
  const scale = Math.min(2.8, 0.24 / style.size, Math.max(1, 2.1 / longest(sample.split('\n'))), 1.15 / longest(sample.split(/\s/)))
  return alone(preset.id, sample, scale, { style, enter, exit, enterMs }, style.box?.shape || style.align === 'left' ? 0.8 : undefined)
}

const PLAIN: TextStyle = {
  font: 'Open Sans', size: 0.3, weight: 400, italic: false, uppercase: false, align: 'center', color: '#ffffff',
  stroke: null, shadow: false, box: null, lineHeight: 1.2, letterSpacing: 0,
}
/** A sticker as the text item it becomes. */
export const stickerLook = (sticker: Sticker, locale: Locale): Pick<TextItem, 'text' | 'style' | 'enter' | 'exit' | 'icon'> => 'icon' in sticker
  ? { text: inLanguage(sticker.name, locale), icon: sticker.icon, style: { ...PLAIN, color: sticker.color }, enter: 'none', exit: 'none' }
  : { text: sticker.emoji, style: PLAIN, enter: 'none', exit: 'none' }

export function stickerTile(sticker: Sticker, locale: Locale): VideoDoc {
  const { text, ...look } = stickerLook(sticker, locale)
  return alone(sticker.name.id, text, 1.6, look)
}

/** The big words need a picture's own shape; the others stand alone on a wide tile. */
export function captionTile(preset: CaptionPreset, locale: Locale): VideoDoc {
  const isBig = SUPER_PRESETS.includes(preset)
  const doc = emptyDoc(isBig ? '9:16' : '1:1')
  const words = inLanguage(CAPTION_SAMPLE, locale).split(' ').map((text, i, all) => ({ text, startMs: Math.round(i * CAPTION_LOOP_MS / all.length), endMs: Math.round((i + 1) * CAPTION_LOOP_MS / all.length) }))
  const { look } = preset
  if (isBig) return { ...doc, background: '#52525b', captions: { ...doc.captions, ...look, words } }
  const { style } = look
  const larger = isStyled(look.preset) ? Math.min(2.4, 0.26 / style.size) : Math.min(0.14, style.size * 1.55) / style.size
  // Their outline and corners belong to the size of the letters.
  const more = isStyled(look.preset) ? { stroke: style.stroke && { ...style.stroke, width: style.stroke.width * larger }, box: style.box && { ...style.box, radius: style.box.radius * larger } } : {}
  return { ...doc, background: '#27272a', captions: { ...doc.captions, ...look, on: true, words, y: 0.5, style: { ...style, size: style.size * larger, ...more } } }
}
