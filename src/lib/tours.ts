import type { Locale } from '@/i18n/locale-config'
import articleTours from '@/content/panduan/tur-artikel.json'
import appTour from '@/content/panduan/tour.json'
import pageTours from '@/content/panduan/tur-halaman.json'

/**
 * The in-app tours: the app tour (kenali-layar-utama, the menus) and one per guide article, each on the page where
 * that task is done. Kept apart from guide.ts so the app's bundle carries the tours, not every article's text.
 */
export interface TourStep {
  /** The element's data-tour value; empty for a card in the middle of the screen. */
  target: string
  title: string
  body: string
  /** gambar/<path> of a screenshot or example shown in the card (guideImage). A step with one stays, in the middle
   * of the screen, when its element isn't on the page: the picture still shows what it is about. */
  image?: string
  /** What the picture shows, for screen readers; the title when absent. */
  alt?: string
  /** A looping animation (tourVideo) shown instead of the picture; its poster when motion is reduced. */
  video?: string
  /** The data-tour of a control that shows the target, e.g. its tab: clicked when the target is hidden on its turn. */
  reveal?: string
  /** Where the step points when its target isn't on screen (a phone has no sidebar), e.g. Pengaturan for the Instagram
   * status; empty, or not there either: the card explains in the middle. Without one, such a step is left out. */
  fallback?: string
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
/** Where the app tour leads when it ends and Instagram isn't connected yet: connecting it, on Pengaturan. */
export const APP_TOUR_NEXT = 'hubungkan-instagram'
/** The window event that starts a tour on the page that is open; detail = the tour's slug, or none for APP_TOUR. */
export const TOUR_EVENT = 'carousely:tour'

type TourContent = { page: string } & Record<Locale, TourStep[]>
/** A page's own walk-through, not tied to one guide article: it has its own title in the tour menu. */
type PageTourContent = TourContent & { title: Record<Locale, string> }
const PAGE_TOURS: Record<string, PageTourContent> = pageTours
const TOURS: Record<string, TourContent> = { [APP_TOUR]: { page: '/kalender', ...appTour }, ...PAGE_TOURS, ...articleTours }

/**
 * The tour that starts by itself the first time each page is opened, once the app tour has been seen. Only pages
 * whose tour runs on that very page.
 */
const FIRST_VISIT: Record<string, string> = {
  '/buat': 'buat-konten',
  '/mimo': 'kenali-mimo',
  '/kalender': 'kenali-kalender',
  '/analitik': 'kenali-analitik',
  '/aset': 'kenali-aset',
  '/brand': 'kenali-brand',
  '/balasan': 'balasan-dan-auto-dm',
}
export const firstVisitTour = (pathname: string): string | null => (Object.hasOwn(FIRST_VISIT, pathname) ? FIRST_VISIT[pathname] : null)

/** The page tours for the tour menu, with their own titles. */
export const pageTourMenu = (locale: Locale): { slug: string; title: string; href: string }[] =>
  Object.entries(PAGE_TOURS).map(([slug, tour]) => ({ slug, title: tour.title[locale], href: tourHref(slug) as string }))

/** Every slug with a tour. */
export const tourSlugs = (): string[] => Object.keys(TOURS)

/** The tour for ?tur=<slug> (or ?tur=1, the app tour) in a language; null for anything else. */
export function findTour(value: string | null | undefined, locale: Locale): Tour | null {
  const slug = value === '1' ? APP_TOUR : value
  const tour = slug && Object.hasOwn(TOURS, slug) ? TOURS[slug] : null
  return tour && { slug: slug as string, page: tour.page, steps: tour[locale] }
}

/** Articles whose "Mulai tur" is their page's own tour rather than one of their own. */
const ARTICLE_PAGE_TOURS: Record<string, string> = {
  'kelola-foto-di-aset': 'kenali-aset',
  'baca-analitik-instagram': 'kenali-analitik',
}

/** The link that opens a tour's page and starts it there; null when the article has no tour. */
export function tourHref(article: string): string | null {
  const slug = Object.hasOwn(ARTICLE_PAGE_TOURS, article) ? ARTICLE_PAGE_TOURS[article] : article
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
