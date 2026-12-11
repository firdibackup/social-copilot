import type { Locale } from '@/i18n/locale-config'
import articleTours from '@/content/panduan/tur-artikel.json'
import appTour from '@/content/panduan/tour.json'

/**
 * The in-app tours: the app tour (kenali-layar-utama, the menus) and one per guide article, each on the page where
 * that task is done. Kept apart from guide.ts so the app's bundle carries the tours, not every article's text.
 */
export interface TourStep {
  /** The element's data-tour value; empty for a card in the middle of the screen. */
  target: string
  title: string
  body: string
}

export interface Tour {
  /** The guide article's slug. */
  slug: string
  /** The app page the tour runs on. */
  page: string
  steps: TourStep[]
}

/** The tour of the menus: started once on a first visit, and by older ?tur=1 links. */
export const APP_TOUR = 'kenali-layar-utama'
/** The window event that starts a tour on the page that is open; detail = the tour's slug, or none for APP_TOUR. */
export const TOUR_EVENT = 'carousely:tour'

type TourContent = { page: string } & Record<Locale, TourStep[]>
const TOURS: Record<string, TourContent> = { [APP_TOUR]: { page: '/kalender', ...appTour }, ...articleTours }

/** Every slug with a tour. */
export const tourSlugs = (): string[] => Object.keys(TOURS)

/** The tour for ?tur=<slug> (or ?tur=1, the app tour) in a language; null for anything else. */
export function findTour(value: string | null | undefined, locale: Locale): Tour | null {
  const slug = value === '1' ? APP_TOUR : value
  const tour = slug && Object.hasOwn(TOURS, slug) ? TOURS[slug] : null
  return tour && { slug: slug as string, page: tour.page, steps: tour[locale] }
}

/** The link that opens a tour's page and starts it there; null when the article has no tour. */
export function tourHref(slug: string): string | null {
  if (!Object.hasOwn(TOURS, slug)) return null
  const { page } = TOURS[slug]
  return `${page}${page.includes('?') ? '&' : '?'}tur=${encodeURIComponent(slug)}`
}

export const TOUR_HREF = tourHref(APP_TOUR) as string

/** Text split on **bold** (a button or menu name as on screen). */
export function inlineParts(text: string): { text: string; bold: boolean }[] {
  const parts: { text: string; bold: boolean }[] = []
  const pattern = /\*\*(.+?)\*\*/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index), bold: false })
    parts.push({ text: match[1], bold: true })
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last), bold: false })
  return parts
}
