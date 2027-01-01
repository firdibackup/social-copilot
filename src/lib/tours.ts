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
  /** Only about its element: left out, and not waited for, when that isn't on screen (the template choice while Desain
   * AI is on). */
  optional?: boolean
  /** What the card says instead when its target isn't on screen (every Boost FYP story already used, so no button). */
  otherwise?: { title: string; body: string }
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
interface PageTour {
  title: Record<Locale, string>
  /** The data-tour it is about: only with that on screen does it start by itself, or is it in the tour menu, which then
   * starts it right there so the open post stays open. */
  needs?: string
  /** Starts by itself only once this was on screen since the app was opened: the carousel being made, so someone who
   * opens an older post is left alone. */
  after?: string
  /** Starts by itself only on the page without an open post or idea (?id=, ?ide=), and not in Threads' editor. */
  bare?: boolean
  /** Starts by itself only while the field in this data-tour is empty: someone who already wrote a topic knows how. */
  blank?: string
  /** Not in the menu: it only makes sense at its own moment (Buat opened from a Boost FYP story). */
  unlisted?: boolean
}
const PAGE_TOURS: Record<string, TourContent & PageTour> = pageTours
const TOURS: Record<string, TourContent> = { [APP_TOUR]: { page: '/kalender', ...appTour }, ...PAGE_TOURS, ...articleTours }

/**
 * The tours that start by themselves on each page, each once, after the app tour; the first that fits now goes first.
 * Buat has two moments: a story brought from Boost FYP, and the empty composer. A finished carousel's tour (hasil-carousel)
 * covered the work, so it only starts from the tour menu.
 */
const AUTO_TOURS: Record<string, string[]> = {
  '/buat': ['boost-di-buat', 'buat-carousel'],
  '/boost': ['kenali-boost'],
  // The Desain choice of a bulk plan, the first time one is on screen (owner, 2026-12-23).
  '/mimo': ['kenali-mimo', 'konten-massal-desain'],
  '/kalender': ['kenali-kalender'],
  '/analitik': ['kenali-analitik'],
  '/aset': ['kenali-aset'],
  '/brand': ['kenali-brand'],
  '/balasan': ['balasan-dan-auto-dm'],
}

/** The page's tours that still start by themselves: those this account hasn't seen. */
export const pendingTours = (pathname: string, seen: (slug: string) => boolean): string[] =>
  (Object.hasOwn(AUTO_TOURS, pathname) ? AUTO_TOURS[pathname] : []).filter((slug) => !seen(slug))

/** The tours of the newest screens: skipping another tour leaves them, and skipping one leaves the others. */
const KEPT_ON_SKIP = ['buat-carousel', 'boost-di-buat', 'hasil-carousel', 'kenali-boost', 'konten-massal-desain']

/** What skipping a tour marks as seen. */
export const skippedWith = (slug: string | null): string[] =>
  slug && KEPT_ON_SKIP.includes(slug) ? [slug] : tourSlugs().filter((other) => !KEPT_ON_SKIP.includes(other))

/** What the pending tours wait for (PageTour.after), to be noted while it is on screen. */
export const awaited = (pending: string[]): string[] => pending.flatMap((slug) => PAGE_TOURS[slug]?.after ?? [])

/** What tourForNow asks the page: what is on screen, the awaited elements seen so far, and whether a field has text. */
export interface TourPage {
  search: string
  onScreen: (target: string) => boolean
  shown: ReadonlySet<string>
  filled: (target: string) => boolean
}

/** Which of the pending tours fits the page as it is now; null when none does (yet). */
export function tourForNow(pending: string[], { search, onScreen, shown, filled }: TourPage): string | null {
  const params = new URLSearchParams(search)
  const open = params.has('id') || params.has('ide') || params.get('platform') === 'threads'
  return pending.find((slug) => {
    const { needs, after, bare, blank }: Partial<PageTour> = PAGE_TOURS[slug] ?? {}
    return !(bare && open) && (!after || shown.has(after)) && (!needs || onScreen(needs)) && !(blank && filled(blank))
  }) ?? null
}

export interface TourMenuItem {
  slug: string
  title: string
  href: string
  needs?: string
}

/** The page tours for the tour menu, with their own titles. */
export const pageTourMenu = (locale: Locale): TourMenuItem[] =>
  Object.entries(PAGE_TOURS).filter(([, tour]) => !tour.unlisted).map(([slug, tour]) => ({
    slug, title: tour.title[locale], href: tourHref(slug) as string, ...(tour.needs && { needs: tour.needs }),
  }))

/** Every slug with a tour. */
export const tourSlugs = (): string[] => Object.keys(TOURS)

/** The tour for ?tur=<slug> (or an older link: ?tur=1 the app tour, buat-konten Buat's) in a language; null for anything else. */
export function findTour(value: string | null | undefined, locale: Locale): Tour | null {
  const slug = value === '1' ? APP_TOUR : value === 'buat-konten' ? 'buat-carousel' : value
  const tour = slug && Object.hasOwn(TOURS, slug) ? TOURS[slug] : null
  return tour && { slug: slug as string, page: tour.page, steps: tour[locale] }
}

/** Articles whose "Mulai tur" is their page's own tour rather than one of their own. */
const ARTICLE_PAGE_TOURS: Record<string, string> = {
  'kelola-foto-di-aset': 'kenali-aset',
  'baca-analitik-instagram': 'kenali-analitik',
  'ubah-berita-jadi-carousel': 'kenali-boost',
}

/** Which page is open, for holding page tours after the app tour: a post, an idea and Buat's composer are pages of their own. */
export function tourPageKey(pathname: string, search: string): string {
  const params = new URLSearchParams(search)
  return [pathname, ...['id', 'ide', 'baru'].map((name) => params.get(name) ?? '')].join('|')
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
