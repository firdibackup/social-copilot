/** Which font files a project needs. Both sides load these, from the same Google Fonts catalogue. */
import type { VideoDoc } from '../doc'
import { resolveFont } from './text'

export interface FontNeed { name: string; weight: number }

export function docFonts(doc: VideoDoc): FontNeed[] {
  const styles = [
    ...doc.texts.filter((item) => item.text.trim()).map((item) => item.style),
    ...(doc.captions.on && doc.captions.words.length ? [doc.captions.style] : []),
  ]
  const needs = new Map<string, FontNeed>()
  for (const style of styles) {
    const font = resolveFont(style.font, style.weight)
    needs.set(`${font.name}:${font.weight}`, font)
  }
  return [...needs.values()]
}

export const fontCssUrl = ({ name, weight }: FontNeed) =>
  `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@${weight}`
