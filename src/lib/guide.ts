import type { Locale } from '@/i18n/locale-config'
import enArticles from '@/content/panduan/en.json'
import idArticles from '@/content/panduan/id.json'
import imageSizes from '@/content/panduan/images.json'
import collections from '@/content/panduan/koleksi.json'
import tour from '@/content/panduan/tour.json'

/**
 * Panduan (/panduan): the help center's articles and the in-app tour, written by the team in the shared folder and
 * copied here by scripts/panduan-sync.mjs. One article per slug in each language, in collections, each a task told
 * step by step: before you start, steps with a marked screenshot, tips.
 */
export interface GuideStep {
  title: string
  /** Plain text; **bold** marks a button or menu name exactly as on screen. */
  body: string
  /** gambar/<path> in the shared folder; shown only once synced (images.json). */
  image?: string
  alt?: string
}

export interface GuideArticle {
  slug: string
  collection: string
  order: number
  title: string
  summary: string
  minutes?: number
  before?: string[]
  steps: GuideStep[]
  tips?: string[]
  related?: string[]
}

export interface GuideCollection {
  id: string
  title: string
  description: string
  articles: GuideArticle[]
}

export interface TourStep {
  /** The element's data-tour value; empty for a card in the middle of the screen. */
  target: string
  title: string
  body: string
}

const ARTICLES: Record<Locale, GuideArticle[]> = { id: idArticles, en: enArticles }

export const guideHref = (article: Pick<GuideArticle, 'collection' | 'slug'>) => `/panduan/${article.collection}/${article.slug}`

/** Every collection with its articles in order; a collection with none yet is left out. */
export function guideCollections(locale: Locale): GuideCollection[] {
  const articles = ARTICLES[locale]
  return collections
    .map((collection) => ({
      id: collection.id,
      title: locale === 'en' ? collection.en_title : collection.id_title,
      description: locale === 'en' ? collection.en_description : collection.id_description,
      articles: articles.filter((article) => article.collection === collection.id).sort((a, b) => a.order - b.order),
    }))
    .filter((collection) => collection.articles.length > 0)
}

/** Articles in reading order, across collections: the order of "Sebelumnya / Berikutnya". */
export const guideArticles = (locale: Locale) => guideCollections(locale).flatMap((collection) => collection.articles)

export function findGuideArticle(locale: Locale, collection: string, slug: string): GuideArticle | null {
  return ARTICLES[locale].find((article) => article.collection === collection && article.slug === slug) ?? null
}

export function findGuideArticleBySlug(locale: Locale, slug: string): GuideArticle | null {
  return ARTICLES[locale].find((article) => article.slug === slug) ?? null
}

const SIZES: Record<string, { width: number; height: number }> = imageSizes

/** A step's synced screenshot: the English one (`1-en.png`) when there is one for English, else the shared one. */
export function guideImage(path: string | undefined, locale: Locale): { src: string; width: number; height: number } | null {
  if (!path) return null
  const english = path.replace(/\.png$/, '-en.png')
  const key = locale === 'en' && SIZES[english] ? english : path
  const size = SIZES[key]
  return size ? { src: `/panduan/${key.replace(/\.png$/, '.webp')}`, ...size } : null
}

/** **bold** spans of a step's text, for rendering without HTML. An unclosed ** stays as written. */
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

export const plainText = (text: string) => text.replace(/\*\*(.+?)\*\*/g, '$1')

export interface GuideSearchEntry {
  href: string
  title: string
  collection: string
  summary: string
  /** Lower-cased words of the whole article, for matching. */
  text: string
}

export function guideSearchIndex(locale: Locale): GuideSearchEntry[] {
  return guideCollections(locale).flatMap((collection) => collection.articles.map((article) => ({
    href: guideHref(article),
    title: article.title,
    collection: collection.title,
    summary: article.summary,
    text: normalize([article.title, article.summary, ...(article.before ?? []), ...article.steps.flatMap((step) => [step.title, step.body]), ...(article.tips ?? [])].join(' ')),
  })))
}

const normalize = (text: string) => plainText(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/**
 * Articles that hold every word of the query, best first: a word in the title counts most, then the summary, then
 * the rest. "hubungkan ig" finds "Menghubungkan akun Instagram" (words match as prefixes of words).
 */
export function searchGuide(index: GuideSearchEntry[], query: string, limit = 8): GuideSearchEntry[] {
  const words = normalize(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (words.length === 0) return []
  const has = (text: string, word: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(word)}`, 'u').test(text)
  return index
    .map((entry) => {
      const title = normalize(entry.title)
      const summary = normalize(entry.summary)
      let score = 0
      for (const word of words) {
        if (has(title, word)) score += 5
        else if (has(summary, word)) score += 2
        else if (has(entry.text, word) || title.includes(word) || entry.text.includes(word)) score += 1
        else return null
      }
      return { entry, score }
    })
    .filter((hit) => hit !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((hit) => hit.entry)
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The tour starts on the calendar, the first page after sign-in; ProductTour starts on ?tur=1. */
export const TOUR_HREF = '/kalender?tur=1'
/** The window event that starts the tour on the page that is open. */
export const TOUR_EVENT = 'carousely:tour'

export const tourSteps = (locale: Locale): TourStep[] => tour[locale]
