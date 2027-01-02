import { createTranslator } from 'use-intl/core'
import type { Locale } from '@/i18n/locale-config'
import idMessages from '../../messages/id/editor.json'
import enMessages from '../../messages/en/editor.json'
/** A post's slide-by-slide script, written by the AI from an idea and edited by the owner. Shared by the editor and the server. */
import { isObject, lengthOf, truncate } from './content-basics'
import { HEADLINE_MAX_LENGTH, MAX_SLIDES } from './image-options'
import { readScriptPhotos } from './slide-photos'
import { SCRIPT_LABEL_MAX_LENGTH, SCRIPT_TITLE_MAX_LENGTH, SCRIPT_VISUAL_MAX_LENGTH, slideIssue, type ScriptSlide } from './script-check'

export { BULLET, SCRIPT_LABEL_MAX_LENGTH, SCRIPT_TITLE_MAX_LENGTH, SCRIPT_VISUAL_MAX_LENGTH, scriptHeadline, type ScriptSlide } from './script-check'

const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim() : '')

/** Clip at a sentence or word boundary; only a word longer than the limit is cut inside. */
export function clip(value: string, max: number): string {
  const chars = Array.from(value)
  if (chars.length <= max) return value
  const head = chars.slice(0, max).join('')
  // A full stop right at the limit ends a sentence only when a space follows; in "tokoku.co.id" it doesn't.
  if (/[.!?]$/.test(head) && /\s/.test(chars[max])) return head
  const sentence = Math.max(head.lastIndexOf('\n'), ...['. ', '! ', '? '].map((end) => head.lastIndexOf(end) + 1))
  if (sentence >= head.length / 2) return head.slice(0, sentence).trimEnd()
  const space = head.lastIndexOf(' ')
  return (space > 0 ? head.slice(0, space) : head).trimEnd()
}

/** `clip`, but a sentence cut in the middle ends at its last comma when half of it stands before: never "…, dan beri". */
export function clipClause(value: string, max: number): string {
  const cut = clip(value, max)
  if (cut === value || /[.!?]$/.test(cut)) return cut
  const comma = Math.max(...[', ', '; ', ': '].map((mark) => cut.lastIndexOf(mark)))
  return comma >= cut.length / 2 ? cut.slice(0, comma) : cut
}

const oneLine = (value: unknown) => text(value).replace(/\s+/g, ' ')
const withVisual = (slide: ScriptSlide, visual: string, asked = false): ScriptSlide => (visual ? { ...slide, visual, ...(asked && { visualAsked: true }) } : slide)

/** One slide of the AI's answer, trimmed to what fits: the body gives way so the image text stays within its limit. */
export function cleanScriptSlide(value: unknown): ScriptSlide | null {
  if (!isObject(value)) return null
  const label = truncate(text(value.label), SCRIPT_LABEL_MAX_LENGTH)
  const title = truncate(text(value.title), SCRIPT_TITLE_MAX_LENGTH)
  const room = HEADLINE_MAX_LENGTH - (title ? lengthOf(title) + 1 : 0)
  const body = clip(text(value.body), room)
  return title || body ? withVisual({ label, title, body }, clip(oneLine(value.visual), SCRIPT_VISUAL_MAX_LENGTH)) : null
}

/** Why the slide can't be made as written, or null. A single post's one slide gets the single post's text limit. */
export function slideProblem(slide: ScriptSlide, number: number, single = false, locale: Locale = 'id'): string | null {
  const issue = slideIssue(slide, number, single, locale)
  if (!issue) return null
  const t = createTranslator({ locale, messages: locale === 'en' ? enMessages : idMessages, namespace: 'scriptOptions' })
  return t(issue.key, issue.values)
}

/** Validates a script the owner edited or that was stored. The server action's parameter type is only a hint. */
export function parseScript(value: unknown, locale: Locale = 'id'): { script: ScriptSlide[] } | { error: string } {
  const t = createTranslator({ locale, messages: locale === 'en' ? enMessages : idMessages, namespace: 'scriptOptions' })

  if (!Array.isArray(value) || value.length === 0) return { error: t('message6') }
  if (value.length > MAX_SLIDES) return { error: t('message7', { v0: MAX_SLIDES }) }
  const script: ScriptSlide[] = []
  for (const [index, raw] of value.entries()) {
    if (!isObject(raw)) return { error: t('message8') }
    const slide = withVisual({ label: text(raw.label), title: text(raw.title), body: text(raw.body) }, oneLine(raw.visual), raw.visualAsked === true)
    const photos = readScriptPhotos(raw.photos)
    if (photos) slide.photos = photos
    const problem = slideProblem(slide, index + 1, value.length === 1, locale)
    if (problem) return { error: problem }
    script.push(slide)
  }
  return { script }
}

// "Gambar: …" in a slide says what its picture shows ("Visual: …" in scripts written before 2026-11-25). Their "Layout: …"
// is left out, so it never becomes text on the image.
const NOTE_LINE = /^\s*(gambar|visual|picture|layout)\s*:/i

// "Slide 2 — Isi", also with "-", "–" or ":" or without a label; "Slide 2 hari lagi" is text.
const SLIDE_LINE = /^\s*slide\s+\d+\s*(?:[—–:-]\s*(.*?))?\s*$/i

/** A script as text: each slide's "Slide N — label" line, its title, its body, then its picture, a blank line apart. */
export const scriptToText = (script: ScriptSlide[]): string =>
  script
    .map((slide, index) =>
      [
        `Slide ${index + 1}${slide.label ? ` — ${slide.label}` : ''}`,
        slide.title,
        slide.body,
        slide.visual && `Gambar: ${slide.visual}`,
      ].filter(Boolean).join('\n'),
    )
    .join('\n\n')

export interface ScriptLine {
  /** Text above the first slide line, a slide line, a slide's title (its first line with text), or the rest. */
  kind: 'intro' | 'slide' | 'title' | 'body' | 'visual' | 'layout'
  /** The slide's index, -1 above the first slide line. */
  slide: number
}

/**
 * What each line of the composer's text is, as readScriptText reads it. With `longNotes` a "Gambar: …" under the
 * slide's text runs on to the next blank line, as a pasted one may.
 */
export function scriptLines(value: string, longNotes = false): ScriptLine[] {
  let slide = -1
  let titled = false
  let running: 'visual' | 'layout' | null = null
  return value.split('\n').map((line): ScriptLine => {
    if (SLIDE_LINE.test(line)) {
      slide += 1
      titled = false
      running = null
      return { kind: 'slide', slide }
    }
    if (slide < 0) return { kind: 'intro', slide }
    const note = NOTE_LINE.exec(line)?.[1]?.toLowerCase()
    if (note) {
      const kind = note === 'layout' ? 'layout' : 'visual'
      if (longNotes && titled) running = kind
      return { kind, slide }
    }
    if (!line.trim()) running = null
    if (running) return { kind: running, slide }
    if (titled || !line.trim()) return { kind: 'body', slide }
    titled = true
    return { kind: 'title', slide }
  })
}

/** The composer's text split into slides, unchecked; null when it has no slide line and is a plain topic. */
export function splitScriptText(value: string): { intro: string; slides: ScriptSlide[] } | null {
  const rows = value.replace(/\r\n/g, '\n').split('\n')
  const lines = scriptLines(rows.join('\n'), true)
  const count = lines.filter((line) => line.kind === 'slide').length
  if (count === 0) return null
  const join = (slide: number, kind: ScriptLine['kind']) =>
    rows
      .filter((_, at) => lines[at].slide === slide && lines[at].kind === kind)
      .join('\n')
      .trim()
  const slides = Array.from({ length: count }, (_, slide) => withVisual({
    label: join(slide, 'slide').match(SLIDE_LINE)?.[1] ?? '',
    title: join(slide, 'title'),
    body: join(slide, 'body'),
  }, oneLine(join(slide, 'visual').replace(NOTE_LINE, ''))))
  return { intro: join(-1, 'intro'), slides }
}

/** The composer's text as a checked script, an error naming the slide that can't be made, or null for a plain topic. */
export function readScriptText(value: string, locale: Locale = 'id'): { intro: string; script: ScriptSlide[] } | { error: string } | null {
  const split = splitScriptText(value)
  if (!split) return null
  // Typed or pasted by the owner: its pictures are theirs.
  const checked = parseScript(split.slides.map((slide) => (slide.visual ? { ...slide, visualAsked: true } : slide)), locale)
  return 'error' in checked ? checked : { intro: split.intro, script: checked.script }
}
