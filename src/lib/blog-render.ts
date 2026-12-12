/**
 * The blog's documents (the editor's Tiptap JSON) as HTML, and what the SEO panel reads from them. Shared by the
 * server (public pages, publish checks) and the editor (live SEO panel), so it has no server or DOM imports.
 *
 * This is the sanitizer (SPEC.md §9): only the node and mark types below are written, every text and attribute is
 * escaped, links must be a site path, an anchor, mailto or http(s), and images must come from the blog bucket or a
 * stock photo host. Anything else in a document is dropped; an unknown wrapper keeps only its text. No `style`,
 * `on*`, `iframe` or `script` can come out, whatever the stored JSON says.
 */

export interface DocNode {
  type?: unknown
  attrs?: Record<string, unknown>
  content?: unknown
  marks?: unknown
  text?: unknown
}

export const EMPTY_DOC = { type: 'doc', content: [] } as const

/** Where stock photos come from; hotlinked images (Unsplash) and downloaded ones both pass. */
const STOCK_HOSTS = new Set(['images.unsplash.com', 'images.pexels.com', 'cdn.pixabay.com'])

/** The widths an image is stored at (SPEC.md §8); a small image keeps only the ones it reaches. */
export const IMAGE_WIDTHS = [640, 960, 1280, 1600] as const
export const IMAGE_SIZES = '(min-width: 800px) 720px, 100vw'
export const SLUG_MAX = 60

/** Default caption of an AI image; it may be reworded, never removed. */
export const AI_CAPTION = 'Ilustrasi dibuat dengan AI'

export type ImageKind = 'upload' | 'ai' | 'stock'

/** An image's source credit, for the caption and ImageObject (stock photos only). */
export interface ImageCredit {
  name: string
  url: string | null
  source: string
  sourceUrl: string | null
  license: string | null
}

export interface DocImage {
  src: string
  alt: string
  kind: ImageKind
  caption: string
  credit: ImageCredit | null
}

export interface RenderOptions {
  /** Origin of the Supabase project whose public `blog` bucket holds uploaded images. */
  storageOrigin?: string
}

export interface Heading {
  level: 2 | 3 | 4
  text: string
  id: string
}

export interface DocLink {
  href: string
  text: string
  internal: boolean
}

export interface DocAnalysis {
  html: string
  headings: Heading[]
  /** H1s in the body; the title is the page's only H1, so any here blocks publishing. */
  bodyH1: number
  words: number
  images: DocImage[]
  links: DocLink[]
  /** Each paragraph's plain text with whether it links out, for the "number without a source" warning. */
  paragraphs: { text: string; linksOut: boolean }[]
  /** Plain text of the whole body, for the keyword checks. */
  text: string
}

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const str = (value: unknown, max = 2000) => (typeof value === 'string' ? value.slice(0, max) : '')

const children = (node: DocNode): DocNode[] =>
  Array.isArray(node.content) ? node.content.filter((child): child is DocNode => typeof child === 'object' && child !== null) : []

/** A link target that is safe to write: a site path, an in-page anchor, mailto, or http(s). Null otherwise. */
export function safeHref(value: unknown): string | null {
  const href = str(value, 1000).trim()
  if (!href) return null
  if (href.startsWith('/') && !href.startsWith('//') && !href.includes('\\')) return href
  if (href.startsWith('#')) return href
  try {
    const url = new URL(href)
    return url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:' ? url.toString() : null
  } catch {
    return null
  }
}

/** Whether an image may be shown: the blog bucket of this project, or a stock photo host, over https. */
export function safeImageSrc(value: unknown, options: RenderOptions = {}): string | null {
  const src = str(value, 1000).trim()
  try {
    const url = new URL(src)
    if (options.storageOrigin && url.origin === new URL(options.storageOrigin).origin && url.pathname.startsWith('/storage/v1/object/public/blog/')) {
      return url.toString()
    }
    return url.protocol === 'https:' && STOCK_HOSTS.has(url.hostname) ? url.toString() : null
  } catch {
    return null
  }
}

/** The stored widths of an image, from its attribute; only the known ones, ascending. */
export const imageWidths = (value: unknown): number[] =>
  Array.isArray(value) ? IMAGE_WIDTHS.filter((width) => value.includes(width)) : []

/**
 * `srcset` for an image: stored ones are `<name>-<width>.webp` at each of `widths`; Unsplash resizes by query
 * string. Null when there is only one size.
 */
export function imageSrcSet(src: string, widths: number[]): string | null {
  const stored = /-(\d+)\.webp$/.exec(src)
  if (stored && widths.length > 1) return widths.map((width) => `${src.replace(/-\d+\.webp$/, `-${width}.webp`)} ${width}w`).join(', ')
  try {
    const url = new URL(src)
    if (url.hostname !== 'images.unsplash.com') return null
    return IMAGE_WIDTHS.map((width) => {
      const sized = new URL(url)
      sized.searchParams.set('w', String(width))
      sized.searchParams.set('fm', 'webp')
      sized.searchParams.set('q', '75')
      return `${sized.toString()} ${width}w`
    }).join(', ')
  } catch {
    return null
  }
}

/** A URL slug: lowercase ASCII letters and digits joined by single hyphens, at most `max` characters. */
export function slugify(text: string, max = SLUG_MAX): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' dan ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '')
}

/**
 * A slug while it's being typed: the same characters as slugify, but a hyphen just typed (trailing, or one in a row)
 * stays so the next word can follow. slugify finishes it on blur and on save.
 */
export function slugDraft(text: string, max = SLUG_MAX): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, max)
}

export const isSlug = (value: string) => value.length > 0 && value.length <= SLUG_MAX && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)

/** `base`, or `base-2`, `base-3`… whichever isn't taken. */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  const root = base || 'artikel'
  if (!used.has(root)) return root
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const candidate = `${root.slice(0, SLUG_MAX - suffix.length).replace(/-+$/g, '')}${suffix}`
    if (!used.has(candidate)) return candidate
  }
}

function textOf(node: DocNode): string {
  if (node.type === 'text') return str(node.text, 100_000)
  if (node.type === 'hardBreak') return ' '
  const blocks = new Set(['doc', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'table', 'tableRow', 'tableCell', 'tableHeader'])
  return children(node).map(textOf).join(blocks.has(String(node.type)) ? ' ' : '')
}

function imageCredit(attrs: Record<string, unknown> | undefined): ImageCredit | null {
  const name = str(attrs?.credit, 120).trim()
  if (!name) return null
  return {
    name,
    url: safeHref(attrs?.creditUrl),
    source: str(attrs?.source, 40).trim(),
    sourceUrl: safeHref(attrs?.sourceUrl),
    license: safeHref(attrs?.license),
  }
}

/** "Foto: Name / Unsplash" with links (rel noopener only, SPEC.md §6). */
function creditHtml(credit: ImageCredit | null): string {
  if (!credit) return ''
  const link = (label: string, href: string | null) => (href ? `<a href="${escape(href)}" rel="noopener" target="_blank">${escape(label)}</a>` : escape(label))
  return `<span class="blog-credit">Foto: ${link(credit.name, credit.url)}${credit.source ? ` / ${link(credit.source, credit.sourceUrl)}` : ''}</span>`
}

/** The `<img>` of a stored or stock image, with every size the page needs to avoid layout shift. */
export function imageTag(image: { src: string; alt: string; width?: unknown; height?: unknown; widths?: unknown }, options: { lcp?: boolean; sizes?: string } = {}): string {
  const width = Number(image.width)
  const height = Number(image.height)
  const size = Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 ? ` width="${width}" height="${height}"` : ''
  const srcset = imageSrcSet(image.src, imageWidths(image.widths))
  const loading = options.lcp ? ' fetchpriority="high"' : ' loading="lazy"'
  return `<img src="${escape(image.src)}"${srcset ? ` srcset="${escape(srcset)}" sizes="${escape(options.sizes ?? IMAGE_SIZES)}"` : ''} alt="${escape(image.alt)}"${size}${loading} decoding="async">`
}

export function analyzeDoc(doc: unknown, options: RenderOptions = {}): DocAnalysis {
  const headings: Heading[] = []
  const images: DocImage[] = []
  const links: DocLink[] = []
  const paragraphs: DocAnalysis['paragraphs'] = []
  const ids = new Map<string, number>()
  let bodyH1 = 0
  let paragraphLinksOut = false

  const uniqueId = (text: string) => {
    const base = slugify(text) || 'bagian'
    const seen = ids.get(base) ?? 0
    ids.set(base, seen + 1)
    return seen === 0 ? base : `${base}-${seen + 1}`
  }

  const marked = (node: DocNode): string => {
    const raw = str(node.text, 100_000)
    let html = escape(raw)
    const marks = Array.isArray(node.marks) ? (node.marks as DocNode[]) : []
    for (const mark of marks) {
      if (!mark || typeof mark !== 'object') continue
      switch (mark.type) {
        case 'bold': html = `<strong>${html}</strong>`; break
        case 'italic': html = `<em>${html}</em>`; break
        case 'underline': html = `<u>${html}</u>`; break
        case 'strike': html = `<s>${html}</s>`; break
        case 'code': html = `<code>${html}</code>`; break
        case 'link': {
          const href = safeHref(mark.attrs?.href)
          if (!href) break
          const internal = href.startsWith('/') || href.startsWith('#')
          if (!internal) paragraphLinksOut = true
          links.push({ href, text: raw, internal })
          // Sources get noopener only; paid or affiliate links are marked sponsored (SPEC.md §6).
          const rel = internal ? '' : String(mark.attrs?.rel ?? '').split(/\s+/).includes('sponsored') ? ' rel="sponsored noopener" target="_blank"' : ' rel="noopener" target="_blank"'
          html = `<a href="${escape(href)}"${rel}>${html}</a>`
          break
        }
      }
    }
    return html
  }

  const inner = (node: DocNode) => children(node).map(render).join('')

  function render(node: DocNode): string {
    switch (node.type) {
      case 'text': return marked(node)
      case 'hardBreak': return '<br>'
      case 'paragraph': {
        paragraphLinksOut = false
        const body = inner(node)
        const text = textOf(node).trim()
        if (text) paragraphs.push({ text, linksOut: paragraphLinksOut })
        return body ? `<p>${body}</p>` : ''
      }
      case 'heading': {
        const text = textOf(node).replace(/\s+/g, ' ').trim()
        if (!text) return ''
        const asked = Number(node.attrs?.level)
        if (asked === 1) bodyH1++
        // The page title is the only H1; a body H1 is written as an H2 (and blocks publishing until it's fixed).
        const level = (asked >= 2 && asked <= 4 ? asked : 2) as Heading['level']
        const id = uniqueId(text)
        headings.push({ level, text, id })
        return `<h${level} id="${escape(id)}">${inner(node)}</h${level}>`
      }
      case 'bulletList': return `<ul>${inner(node)}</ul>`
      case 'orderedList': {
        const start = Number(node.attrs?.start)
        return `<ol${Number.isInteger(start) && start > 1 ? ` start="${start}"` : ''}>${inner(node)}</ol>`
      }
      case 'listItem': return `<li>${inner(node)}</li>`
      case 'blockquote': return `<blockquote>${inner(node)}</blockquote>`
      case 'codeBlock': return `<pre><code>${escape(textOf(node))}</code></pre>`
      case 'horizontalRule': return '<hr>'
      case 'table': {
        const rows = inner(node)
        return rows ? `<div class="blog-table"><table><tbody>${rows}</tbody></table></div>` : ''
      }
      case 'tableRow': return `<tr>${inner(node)}</tr>`
      case 'tableHeader': return `<th>${inner(node)}</th>`
      case 'tableCell': return `<td>${inner(node)}</td>`
      case 'blogImage': {
        const src = safeImageSrc(node.attrs?.src, options)
        if (!src) return ''
        const alt = str(node.attrs?.alt, 300).trim()
        const kind: ImageKind = node.attrs?.kind === 'ai' || node.attrs?.kind === 'stock' ? node.attrs.kind : 'upload'
        const credit = kind === 'stock' ? imageCredit(node.attrs) : null
        const caption = str(node.attrs?.caption, 300).trim() || (kind === 'ai' ? AI_CAPTION : '')
        images.push({ src, alt, kind, caption, credit })
        const img = imageTag({ src, alt, width: node.attrs?.width, height: node.attrs?.height, widths: node.attrs?.widths })
        const credits = creditHtml(credit)
        const figcaption = caption || credits ? `<figcaption>${escape(caption)}${caption && credits ? ' ' : ''}${credits}</figcaption>` : ''
        return `<figure>${img}${figcaption}</figure>`
      }
      case 'cta': {
        const href = safeHref(node.attrs?.href) ?? '/daftar'
        const title = str(node.attrs?.title, 120).trim()
        const text = str(node.attrs?.text, 300).trim()
        const label = str(node.attrs?.label, 60).trim() || 'Coba Carousely gratis'
        links.push({ href, text: label, internal: href.startsWith('/') })
        return `<aside class="blog-cta">${title ? `<p class="blog-cta-title">${escape(title)}</p>` : ''}${text ? `<p>${escape(text)}</p>` : ''}<a href="${escape(href)}" class="blog-cta-button">${escape(label)}</a></aside>`
      }
      case 'doc': return inner(node)
      default:
        // An unknown block (a newer editor, a pasted document): keep its text, drop its markup.
        return inner(node)
    }
  }

  const root = typeof doc === 'object' && doc !== null ? (doc as DocNode) : (EMPTY_DOC as DocNode)
  const html = render(root)
  const text = textOf(root).replace(/\s+/g, ' ').trim()
  return { html, headings, bodyH1, words: wordCount(text), images, links, paragraphs, text }
}

export const wordCount = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0)

/** Reading time at 200 words a minute, at least one. */
export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 200))
