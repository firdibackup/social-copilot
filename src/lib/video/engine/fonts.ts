/** Which font files a project needs. Both sides load these, from the same Google Fonts catalogue. */
import type { VideoDoc } from '../doc'
import { fallbackWeight, scriptNeeds } from './scripts'
import { SUPERS_FONTS } from './supers'
import { resolveFont } from './text'

export interface FontNeed {
  name: string
  weight: number
  /** The text it is wanted for: the browser fetches only the parts of the font that cover it. */
  sample: string
}

/** Each text the project shows, with its style. */
function written(doc: VideoDoc) {
  return [
    ...doc.texts.filter((item) => item.text.trim()).map((item) => ({ style: item.style, text: item.text })),
    ...(doc.captions.on && doc.captions.words.length
      ? [doc.captions.style, ...(doc.captions.look ? SUPERS_FONTS[doc.captions.look] ?? [] : []).map((font) => ({ ...doc.captions.style, ...font }))]
        .map((style) => ({ style, text: doc.captions.words.map((word) => word.text).join(' ') }))
      : []),
  ]
}

/** The texts' own fonts, and the families for their emoji and other writing systems, only where one is used. */
export function docFonts(doc: VideoDoc): FontNeed[] {
  const needs = new Map<string, FontNeed>()
  for (const { style, text } of written(doc)) {
    const own = resolveFont(style.font, style.weight)
    const families = scriptNeeds(text).families.map((name) => ({ name, weight: fallbackWeight(name, own.weight) }))
    for (const font of [own, ...families]) {
      const key = `${font.name}:${font.weight}`
      // Both cases: the style, or a subtitle preset, may show the text in capitals.
      const characters = new Set(`${needs.get(key)?.sample ?? ''}${text}${text.toLocaleUpperCase('id-ID')}`)
      needs.set(key, { ...font, sample: [...characters].sort().join('') })
    }
  }
  return [...needs.values()]
}

/** The characters of the project that none of the fonts can draw: warned about before the render. */
export const unsupportedCharacters = (doc: VideoDoc): string[] => [...new Set(written(doc).flatMap(({ text }) => scriptNeeds(text).missing))]

export const fontCssUrl = ({ name, weight }: Pick<FontNeed, 'name' | 'weight'>) =>
  `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@${weight}`
