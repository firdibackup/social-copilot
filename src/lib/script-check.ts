import { intlLocale, type Locale } from '@/i18n/locale-config'
import { lengthOf } from './content-basics'
import { headlineLimit } from './image-options'
import type { ScriptPhotos } from './slide-photos'

/** A body line that is a point: its "- " or "• " marker, then its text. */
export const BULLET = /^(\s*[-•]\s)(.*)$/

export const SCRIPT_LABEL_MAX_LENGTH = 40
export const SCRIPT_TITLE_MAX_LENGTH = 120
export const SCRIPT_VISUAL_MAX_LENGTH = 300

export interface ScriptSlide {
  /** What the slide is for the owner, e.g. "Hook", "IN", or "CTA"; not written on the image. */
  label: string
  /** The slide's heading on the image. */
  title: string
  /** The rest of the slide's text: sentences or points, one per line. */
  body: string
  /** What the slide's picture should show, in the owner's words; absent or empty: the AI decides. Never written on the image. */
  visual?: string
  /** The owner wrote that picture, by hand or through Mimo: it goes before their own photos and the news photo, where the AI's suggestion does not. */
  visualAsked?: true
  /** The photos the slide will show, and whether the owner chose them (slide-photos.ts); absent: not matched yet. */
  photos?: ScriptPhotos
}

/** Everything the slide's image shows: the heading, then the body. */
export const scriptHeadline = (slide: ScriptSlide) => [slide.title, slide.body].filter(Boolean).join('\n')

export interface SlideIssue {
  key: 'message1' | 'message2' | 'message3' | 'message4' | 'message5' | 'visualLong'
  values: Record<string, string | number>
}

/** What is wrong with a slide, as a message of `editor.scriptOptions`, or null. The texts live with who shows them. */
export function slideIssue(slide: ScriptSlide, number: number, single = false, locale: Locale = 'id'): SlideIssue | null {
  if (!slide.title && !slide.body) return { key: 'message1', values: { v0: number } }
  if (lengthOf(slide.label) > SCRIPT_LABEL_MAX_LENGTH) return { key: 'message2', values: { v0: number } }
  if (lengthOf(slide.title) > SCRIPT_TITLE_MAX_LENGTH) return { key: 'message3', values: { v0: number, v1: SCRIPT_TITLE_MAX_LENGTH } }
  if (lengthOf(slide.visual ?? '') > SCRIPT_VISUAL_MAX_LENGTH) return { key: 'visualLong', values: { v0: number, v1: SCRIPT_VISUAL_MAX_LENGTH } }
  const limit = headlineLimit(single)
  if (lengthOf(scriptHeadline(slide)) <= limit) return null
  return single
    ? { key: 'message4', values: { v0: limit.toLocaleString(intlLocale(locale)) } }
    : { key: 'message5', values: { v0: number, v1: limit } }
}
