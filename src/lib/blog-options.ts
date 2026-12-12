/**
 * A blog post as the editor edits it, and the SEO panel's rules (Shared/carousely/blog/SPEC.md §3 and §7). Pure and
 * shared: the editor shows the checks live, and the server runs the same blockers before it publishes.
 */
import { isSlug, safeHref, slugify, wordCount, type DocAnalysis, type DocNode, type ImageCredit, type ImageKind } from './blog-render'

export const TITLE_TAG_MAX = 60
export const TITLE_RANGE = [30, 60] as const
export const META_RANGE = [120, 155] as const
export const EXCERPT_MAX = 200
export const KEYWORDS_MAX = 5
export const TAGS_MAX = 8
export const MIN_WORDS = 600
export const MAX_KEYWORD_SHARE = 0.025
export const MAX_IMAGE_BYTES = 250_000
export const CATEGORY_WORDS = [40, 160] as const

/** A stored image: the largest stored width as `src`, the other widths beside it, and where it came from. */
export interface BlogImageData {
  src: string
  widths: number[]
  alt: string
  width: number
  height: number
  bytes: number
  kind: ImageKind
  caption: string
  credit: ImageCredit | null
}

/** The cover also gets the link picture (1200×630) and the three crops BlogPosting's `image` asks for. */
export interface BlogCover extends BlogImageData {
  crops: { og: string; wide: string; standard: string; square: string }
}

export interface BlogPostInput {
  title: string
  slug: string
  seoTitle: string
  metaDescription: string
  excerpt: string
  focusKeyword: string
  keywords: string[]
  content: DocNode
  cover: BlogCover | null
  categoryId: string | null
  tags: string[]
  noindex: boolean
  canonicalUrl: string
}

export type PostStatus = 'draft' | 'scheduled' | 'published' | 'archived'

/** What the public sees: a published post whose time has come; one still ahead is scheduled. */
export function postStatus(status: string, publishedAt: Date | null, now = new Date()): PostStatus {
  if (status === 'archived') return 'archived'
  if (status !== 'published' || !publishedAt) return 'draft'
  return publishedAt.getTime() > now.getTime() ? 'scheduled' : 'published'
}

/** `<title>`: "{seo title} · Carousely" when that fits 60 characters, else the SEO title alone (SPEC.md §3). */
export function titleTag(seoTitle: string, title: string): { absolute: string } {
  const base = (seoTitle || title).trim()
  const branded = `${base} · Carousely`
  return { absolute: branded.length <= TITLE_TAG_MAX ? branded : base }
}

const normalize = (text: string) => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const includes = (haystack: string, needle: string) => !!needle && normalize(haystack).includes(normalize(needle))

/** How often a phrase occurs in a text, as whole words. */
export function occurrences(text: string, phrase: string): number {
  const needle = normalize(phrase)
  if (!needle) return 0
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return (normalize(text).match(new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'g')) ?? []).length
}

/** A file name used as alt text ("IMG_001.jpg", "foto-kopi.webp") says nothing about the image. */
const looksLikeFileName = (alt: string, src: string) =>
  /\.(jpe?g|png|webp|avif|gif)$/i.test(alt) || slugify(alt) === slugify(decodeURIComponent(src.split('/').pop() ?? '').replace(/(-\d+)?\.\w+$/, ''))

export const altProblem = (alt: string, src: string) => alt.trim().length < 5 || looksLikeFileName(alt.trim(), src)

const isPreviewHost = (href: string) => {
  try {
    const host = new URL(href).hostname
    return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.vercel.app')
  } catch {
    return false
  }
}

export const validCanonical = (value: string) => value === '' || /^https:\/\/carousely\.ai\.id\/[^\s]*$/.test(value)

export type CheckId =
  | 'title' | 'slug' | 'slugTaken' | 'meta' | 'category' | 'cover' | 'coverAlt' | 'imageAlt' | 'bodyH1' | 'previewLink'
  | 'stockCredit' | 'canonical'
  | 'titleLength' | 'metaLength' | 'keywordTitle' | 'keywordSlug' | 'keywordIntro' | 'keywordHeading' | 'keywordMeta'
  | 'keywordDensity' | 'thin' | 'internalLinks' | 'guideLink' | 'unsourcedNumber' | 'headingSkip' | 'cannibal'
  | 'duplicateTitle' | 'duplicateMeta' | 'heavyImage' | 'noindex'

export interface Check {
  id: CheckId
  /** Values for the message: a count, a length, another post's title… */
  values?: Record<string, string | number>
  /** For cannibalization: the other post. */
  link?: { title: string; href: string }
}

/** A published post the checks compare against (cannibalization, duplicates). */
export interface OtherPost {
  id: string
  title: string
  slug: string
  seoTitle: string
  metaDescription: string
  focusKeyword: string
}

/** What stops "Terbit" (SPEC.md §7): the button stays off and these are its reasons. */
export function publishBlockers(post: BlogPostInput, doc: DocAnalysis, options: { slugTaken?: boolean } = {}): Check[] {
  const blockers: Check[] = []
  if (!post.title.trim()) blockers.push({ id: 'title' })
  if (!isSlug(post.slug)) blockers.push({ id: 'slug' })
  else if (options.slugTaken) blockers.push({ id: 'slugTaken' })
  if (!post.metaDescription.trim()) blockers.push({ id: 'meta' })
  if (!post.categoryId) blockers.push({ id: 'category' })
  if (!post.cover) blockers.push({ id: 'cover' })
  else if (altProblem(post.cover.alt, post.cover.src)) blockers.push({ id: 'coverAlt' })
  const badAlts = doc.images.filter((image) => altProblem(image.alt, image.src)).length
  if (badAlts > 0) blockers.push({ id: 'imageAlt', values: { count: badAlts } })
  if (doc.bodyH1 > 0) blockers.push({ id: 'bodyH1', values: { count: doc.bodyH1 } })
  const preview = doc.links.filter((link) => isPreviewHost(link.href)).length
  if (preview > 0) blockers.push({ id: 'previewLink', values: { count: preview } })
  const uncredited = doc.images.filter((image) => image.kind === 'stock' && !image.credit).length + (post.cover?.kind === 'stock' && !post.cover.credit ? 1 : 0)
  if (uncredited > 0) blockers.push({ id: 'stockCredit', values: { count: uncredited } })
  if (!validCanonical(post.canonicalUrl)) blockers.push({ id: 'canonical' })
  return blockers
}

/** Numbers and percentages ("37%", "2,5 juta", "10.000") that a reader would want a source for; years excluded. */
const STATISTIC = /(\d+(?:[.,]\d+)?\s?(?:%|(?:persen|juta|miliar|ribu|rb)\b))|(\b\d{1,3}(?:\.\d{3})+\b)/i

/** Yellow warnings (SPEC.md §7): the post may still go out. */
export function publishWarnings(post: BlogPostInput, doc: DocAnalysis, others: OtherPost[] = [], currentId?: string): Check[] {
  const warnings: Check[] = []
  const title = (post.seoTitle || post.title).trim()
  if (title && (title.length < TITLE_RANGE[0] || title.length > TITLE_RANGE[1])) warnings.push({ id: 'titleLength', values: { length: title.length } })
  const meta = post.metaDescription.trim()
  if (meta && (meta.length < META_RANGE[0] || meta.length > META_RANGE[1])) warnings.push({ id: 'metaLength', values: { length: meta.length } })

  const keyword = post.focusKeyword.trim()
  if (keyword) {
    if (!includes(`${post.title} ${post.seoTitle}`, keyword)) warnings.push({ id: 'keywordTitle' })
    if (!post.slug.includes(slugify(keyword))) warnings.push({ id: 'keywordSlug' })
    if (!includes(doc.text.split(/\s+/).slice(0, 100).join(' '), keyword)) warnings.push({ id: 'keywordIntro' })
    if (!doc.headings.some((heading) => heading.level === 2 && includes(heading.text, keyword))) warnings.push({ id: 'keywordHeading' })
    if (!includes(meta, keyword)) warnings.push({ id: 'keywordMeta' })
    const words = doc.words
    const count = occurrences(doc.text, keyword)
    if (words > 0 && (count * wordCount(keyword)) / words > MAX_KEYWORD_SHARE) warnings.push({ id: 'keywordDensity', values: { count } })
    const twin = others.find((other) => other.id !== currentId && other.focusKeyword && normalize(other.focusKeyword) === normalize(keyword))
    if (twin) warnings.push({ id: 'cannibal', link: { title: twin.title, href: `/blog/${twin.slug}` } })
  }

  if (doc.words < MIN_WORDS) warnings.push({ id: 'thin', values: { count: doc.words } })
  const internal = doc.links.filter((link) => link.internal && link.href.startsWith('/'))
  if (internal.length < 2) warnings.push({ id: 'internalLinks', values: { count: internal.length } })
  if (!internal.some((link) => link.href.startsWith('/panduan/') || link.href === '/fitur' || link.href.startsWith('/fitur#'))) warnings.push({ id: 'guideLink' })
  const unsourced = doc.paragraphs.filter((paragraph) => STATISTIC.test(paragraph.text) && !paragraph.linksOut).length
  if (unsourced > 0) warnings.push({ id: 'unsourcedNumber', values: { count: unsourced } })
  let previous = 1
  for (const heading of doc.headings) {
    if (heading.level > previous + 1) {
      warnings.push({ id: 'headingSkip', values: { from: previous, to: heading.level } })
      break
    }
    previous = heading.level
  }
  const sameTitle = others.find((other) => other.id !== currentId && title && normalize(other.seoTitle || other.title) === normalize(title))
  if (sameTitle) warnings.push({ id: 'duplicateTitle', link: { title: sameTitle.title, href: `/blog/${sameTitle.slug}` } })
  const sameMeta = others.find((other) => other.id !== currentId && meta && normalize(other.metaDescription) === normalize(meta))
  if (sameMeta) warnings.push({ id: 'duplicateMeta', link: { title: sameMeta.title, href: `/blog/${sameMeta.slug}` } })
  const heavy = docImageBytes(post.content).filter((bytes) => bytes > MAX_IMAGE_BYTES).length + (post.cover && post.cover.bytes > MAX_IMAGE_BYTES ? 1 : 0)
  if (heavy > 0) warnings.push({ id: 'heavyImage', values: { count: heavy } })
  if (post.noindex) warnings.push({ id: 'noindex' })
  return warnings
}

/** The stored byte size of each image in a document (the largest width's file). */
function docImageBytes(node: DocNode): number[] {
  const own = node.type === 'blogImage' && typeof node.attrs?.bytes === 'number' ? [node.attrs.bytes] : []
  const kids = Array.isArray(node.content) ? (node.content as DocNode[]).flatMap((child) => (child && typeof child === 'object' ? docImageBytes(child) : [])) : []
  return [...own, ...kids]
}

const cleanList = (value: unknown, max: number, length: number, map = (item: string) => item) =>
  Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string').map((item) => map(item.trim().slice(0, length))).filter(Boolean))].slice(0, max)
    : []

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '')

function parseCredit(value: unknown): ImageCredit | null {
  if (!value || typeof value !== 'object') return null
  const credit = value as Record<string, unknown>
  const name = text(credit.name, 120).trim()
  if (!name) return null
  return { name, url: safeHref(credit.url), source: text(credit.source, 40).trim(), sourceUrl: safeHref(credit.sourceUrl), license: safeHref(credit.license) }
}

/** A cover from the client, or null when it isn't one of ours (any URL outside `isOurs` is refused). */
export function parseCover(value: unknown, isOurs: (src: string) => boolean): BlogCover | null {
  if (!value || typeof value !== 'object') return null
  const cover = value as Record<string, unknown>
  const crops = (cover.crops ?? {}) as Record<string, unknown>
  const src = text(cover.src, 1000)
  const cropUrls = { og: text(crops.og, 1000), wide: text(crops.wide, 1000), standard: text(crops.standard, 1000), square: text(crops.square, 1000) }
  if (!isOurs(src) || !Object.values(cropUrls).every(isOurs)) return null
  const kind: ImageKind = cover.kind === 'ai' || cover.kind === 'stock' ? cover.kind : 'upload'
  return {
    src,
    widths: Array.isArray(cover.widths) ? cover.widths.filter((width): width is number => Number.isInteger(width)) : [],
    alt: text(cover.alt, 300).trim(),
    width: Number.isInteger(cover.width) ? (cover.width as number) : 0,
    height: Number.isInteger(cover.height) ? (cover.height as number) : 0,
    bytes: Number.isInteger(cover.bytes) ? (cover.bytes as number) : 0,
    kind,
    caption: text(cover.caption, 300).trim(),
    credit: kind === 'stock' ? parseCredit(cover.credit) : null,
    crops: cropUrls,
  }
}

/** The editor's payload, trimmed to the stored limits. The document itself is sanitized when rendered. */
export function parsePostInput(value: unknown, isOurs: (src: string) => boolean): BlogPostInput {
  const input = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const content = input.content && typeof input.content === 'object' && (input.content as DocNode).type === 'doc' ? (input.content as DocNode) : { type: 'doc', content: [] }
  return {
    title: text(input.title, 200).trim(),
    slug: text(input.slug, 80).trim(),
    seoTitle: text(input.seoTitle, 120).trim(),
    metaDescription: text(input.metaDescription, 320).trim(),
    excerpt: text(input.excerpt, EXCERPT_MAX).trim(),
    focusKeyword: text(input.focusKeyword, 100).trim(),
    keywords: cleanList(input.keywords, KEYWORDS_MAX, 100),
    content,
    cover: parseCover(input.cover, isOurs),
    categoryId: typeof input.categoryId === 'string' && /^[0-9a-f-]{36}$/i.test(input.categoryId) ? input.categoryId : null,
    tags: cleanList(input.tags, TAGS_MAX, 40, (tag) => tag.toLowerCase()),
    noindex: input.noindex === true,
    canonicalUrl: text(input.canonicalUrl, 500).trim(),
  }
}

/** A JSON document's size cap: a post far larger than any real article is refused rather than stored. */
export const MAX_CONTENT_BYTES = 400_000

/** A category description must be 40–160 words (SPEC.md §1). */
export const categoryDescriptionOk = (description: string) => {
  const words = wordCount(description)
  return words >= CATEGORY_WORDS[0] && words <= CATEGORY_WORDS[1]
}

/** "2026-12-12T09:00" in WIB (the editor's datetime-local) as a Date, or null. */
export function parseWib(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const date = new Date(`${value}:00+07:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

/** A Date as the editor's datetime-local value in WIB. */
export function toWib(date: Date): string {
  return new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16)
}
