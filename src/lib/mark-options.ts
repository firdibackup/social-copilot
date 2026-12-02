/**
 * A template's small details: the account handle, the slide number, a swipe arrow and a progress bar, read from the
 * template image once (template-ai.ts). They are stamped in code after the image is made (mark-stamp.ts), the same
 * on every slide, because the image model writes only the slide's text and draws them unevenly. Pure, for tests.
 */

export const MARK_KINDS = ['handle', 'number', 'arrow', 'progress'] as const
export type MarkKind = (typeof MARK_KINDS)[number]

/** Only the edges: a mark in the middle of a slide would sit on the content. */
export const MARK_ZONES = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const
export type MarkZone = (typeof MARK_ZONES)[number]

/** How a template writes its slide number: "01", "1/5" or "1". */
export const NUMBER_FORMATS = ['padded', 'fraction', 'plain'] as const
export type NumberFormat = (typeof NUMBER_FORMATS)[number]

export interface TemplateMark {
  kind: MarkKind
  at: MarkZone
  /** For a number only. */
  format?: NumberFormat
  /** A big page number or arrow that is part of the design, rather than a small label. */
  size?: 'large'
}

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value)

/** The AI's or the database's words for a zone: "top", "bottom" and "*-centre" mean the centre of that edge. */
function readZone(value: unknown): MarkZone | null {
  const text = typeof value === 'string' ? value.trim().toLowerCase().replace('centre', 'center') : ''
  const zone = text === 'top' || text === 'bottom' ? `${text}-center` : text
  return isOneOf(MARK_ZONES, zone) ? zone : null
}

/**
 * A page counter as templates write one: "01", "1/5", "01 of 05", "Page 2". A year, an issue number or a hashtag such
 * as "#2027" stays the same on every slide, so it is not one.
 */
const PAGE_NUMBER = /^(?:page|slide|hal(?:aman)?\.?)?\s*\d{1,2}(?:\s*(?:\/|of|dari)\s*\d{1,2})?$/i
export const isPageNumber = (text: string) => PAGE_NUMBER.test(text.trim())

/**
 * The marks a template has, at most one of each kind; anything unknown, or away from the edges, is left out, and so
 * is a number whose text (when the AI gave it) is not a page counter.
 */
export function readMarks(value: unknown): TemplateMark[] {
  if (!Array.isArray(value)) return []
  const marks: TemplateMark[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue
    const fields = item as Record<string, unknown>
    const at = readZone(fields.at ?? fields.position)
    if (!isOneOf(MARK_KINDS, fields.kind) || !at || marks.some((mark) => mark.kind === fields.kind)) continue
    if (fields.kind === 'number' && typeof fields.text === 'string' && !isPageNumber(fields.text)) continue
    const mark: TemplateMark = fields.kind === 'number'
      ? { kind: 'number', at, format: isOneOf(NUMBER_FORMATS, fields.format) ? fields.format : 'padded' }
      : { kind: fields.kind, at }
    // A progress bar runs along an edge at one thickness, whatever its length.
    marks.push(fields.size === 'large' && mark.kind !== 'progress' ? { ...mark, size: 'large' } : mark)
  }
  return marks
}

/** The slide number as the template writes it. */
export function numberText(format: NumberFormat, index: number, count: number): string {
  if (format === 'fraction') return `${index}/${count}`
  return format === 'padded' ? String(index).padStart(2, '0') : String(index)
}

/**
 * A pack's details, the same on each of its slides: the slide template's own, plus any kind that only its sibling
 * templates show, where they show it. Each template is read alone, and one often lacks a detail the others have.
 */
export function packMarks(own: TemplateMark[], siblings: TemplateMark[][]): TemplateMark[] {
  const marks = [...own]
  for (const mark of siblings.flat()) {
    if (!marks.some((item) => item.kind === mark.kind)) marks.push(mark)
  }
  return marks
}

/**
 * The marks this slide gets: none where the logo goes, a number or progress bar only inside a carousel, and a swipe
 * arrow only where there is a next slide.
 */
export function marksForSlide(marks: TemplateMark[], slide: { index: number; count: number } | null, logoZone: MarkZone | null, handle: string | null): TemplateMark[] {
  const carousel = slide !== null && slide.count > 1
  return marks.filter((mark) => {
    if (mark.at === logoZone) return false
    if (mark.kind === 'handle') return Boolean(handle)
    if (mark.kind === 'number' || mark.kind === 'progress') return carousel
    if (mark.kind === 'arrow') return carousel && slide.index < slide.count
    return true
  })
}

const AREA: Record<MarkZone, string> = {
  'top-left': 'top left corner',
  'top-center': 'centre of the top edge',
  'top-right': 'top right corner',
  'bottom-left': 'bottom left corner',
  'bottom-center': 'centre of the bottom edge',
  'bottom-right': 'bottom right corner',
}

const WHAT: Record<MarkKind, string> = {
  handle: 'the account handle',
  number: 'the slide number',
  arrow: 'a swipe arrow',
  progress: 'a progress bar',
}

/** The line that keeps the image model from drawing the marks itself and out of their places. */
export function marksClearanceRule(marks: TemplateMark[]): string {
  if (marks.length === 0) return ''
  const places = marks.map((mark) => `${WHAT[mark.kind]} in the ${AREA[mark.at]}`).join(', ')
  return `Small details: do not draw any account handle, slide number, swipe arrow, page dots or progress bar yourself, even where the template has one. They are added afterwards, exactly where the template has them (${places}): keep those small areas plain, without text or important details.`
}

export interface MarkBox {
  left: number
  top: number
  width: number
  height: number
}

/** The gap to the slide's edges, as a share of its width; the logo's is 4%. */
export const MARK_MARGIN_SHARE = 0.05

/**
 * Where each mark of one zone goes on the slide, laid side by side along the edge in the given order: from the
 * corner inwards, or centred.
 */
export function layoutZone(slide: { width: number; height: number }, zone: MarkZone, sizes: { width: number; height: number }[], gap: number): MarkBox[] {
  const margin = Math.round(slide.width * MARK_MARGIN_SHARE)
  const [vertical, horizontal] = zone.split('-')
  const total = sizes.reduce((sum, size) => sum + size.width, 0) + gap * Math.max(0, sizes.length - 1)
  const tallest = Math.max(0, ...sizes.map((size) => size.height))
  let left = horizontal === 'left' ? margin : horizontal === 'right' ? slide.width - margin - total : Math.round((slide.width - total) / 2)
  return sizes.map((size) => {
    const box = {
      left,
      // Centred on one line, so a number and an arrow of different heights sit level.
      top: vertical === 'top' ? margin + Math.round((tallest - size.height) / 2) : slide.height - margin - tallest + Math.round((tallest - size.height) / 2),
      width: size.width,
      height: size.height,
    }
    left += size.width + gap
    return box
  })
}
