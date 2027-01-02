/**
 * A finished script poured into a template set: which page each slide uses, which text boxes the AI writes, and the
 * filled pages. Pure, so the server (which asks the AI) and the browser (which draws the slides) agree.
 *
 * Pages: the set's first page is the cover, its last the closing slide, and the pages between repeat for the inner
 * slides. Text: every box marked `mode: 'ai'` is written from the script; a fixed box keeps its words unless they are
 * the demo's (Kopi Senja, "Nama Brand", @brandkamu, coffee wording, "Contoh"), which is replaced by the owner's handle,
 * brand and website, or rewritten by the AI when it says more than that.
 */
import { fieldMaxChars, MIN_TEXT } from './design-fields'
import type { DesignDoc, DesignNode, DesignPage, TextNode } from './design-doc'
import { walkNodes } from './design-doc'
import type { ScriptSlide } from './script-options'

/** One text box the AI writes: `key` is "<slide>:<nodeId>", slides counted from 1. */
export interface FillSlot {
  key: string
  slide: number
  role: string
  prompt: string
  /** Characters the box holds at its designed size. */
  max: number
  /** Characters it holds at MIN_TEXT. */
  holds: number
}

export interface TemplateFillPlan {
  /** The set's page index for each slide, in order. */
  pages: number[]
  slots: FillSlot[]
  /** Fixed boxes whose demo words were swapped without the AI (handle, brand name). */
  fixed: Record<string, string>
}

export interface FillOwner {
  /** Instagram username without "@", or '' when no account is connected. */
  handle: string
  /** The brand kit's name, or ''. */
  brand: string
  /** The brand kit's website, shown as its bare host; the handle stands in for it when absent. */
  website?: string | null
}

// "@brandkamu" but not the end of "halo@brandkamu.com".
const DEMO_HANDLE = /@kopisenja\.id|(?<!\w)@brandkamu(?!\.com)/gi
const HAS_DEMO_HANDLE = new RegExp(DEMO_HANDLE.source, 'i')
const DEMO_BRAND = /kopi\s*senja|nama\s+brand/gi
const DEMO_SITE = /(?:halo@)?brandkamu\.com/gi
const DEMO_PHONE = /08xx-xxxx-xxxx/gi
/** Contact details that only exist for the demo: never published. */
const DEMO_CONTACT = /brandkamu|08xx-/i
/** Words that only fit the demo coffee shop, or mark sample data. */
const DEMO_WORDS = /kopi\s*senja|kopisenja|ngopi|kopi|nama\s+brand|\bcontoh\b/i

const textOf = (node: TextNode) => node.content.map(paragraph => paragraph.runs.map(run => run.text).join('')).join('\n')

/**
 * Pages that suit one kind of slide only (a table, a bracket, a route map), by page index: the words, as a
 * case-insensitive pattern, that a slide's label, heading or body must contain to be drawn on it.
 */
export type PageFit = Readonly<Record<number, string>>

/** Boxes and marks of one row of a list share the role "baris-<n>": the row is hidden when the AI left all its boxes empty. */
const ROW_ROLE = /^baris-\d+$/

/**
 * Which page each slide uses: cover, the middle pages in turn, closing. A set of one page repeats it; of two, the
 * second carries every slide after the cover. With `fit`, a page that suits one kind of slide takes one middle slide
 * that matches it and no other (as many such pages filled as the script allows); the other middle slides take each remaining page once, then the remaining pages
 * in turn: one without a photo slot (`photos[page]` is 0) any time, one with slots only while the set's `spare` photos
 * can fill them, so a repeat neither shows a photo twice nor strings text-only pages together. With no page left that
 * qualifies, the pages without photos repeat in turn, or all of them when every page has one.
 */
export function planPages(pageCount: number, slideCount: number, script?: readonly ScriptSlide[], fit?: PageFit, photos?: readonly number[], spare = 0): number[] {
  if (pageCount < 1 || slideCount < 1) return []
  if (pageCount === 1) return Array.from({ length: slideCount }, () => 0)
  if (slideCount === 1) return [0]
  if (pageCount === 2) return [0, ...Array.from({ length: slideCount - 1 }, () => 1)]
  const inner = Array.from({ length: pageCount - 2 }, (_, index) => index + 1)
  const open = inner.filter(page => !fit?.[page])
  if (!fit || !script || open.length === 0) {
    return [0, ...Array.from({ length: slideCount - 2 }, (_, index) => inner[index % inner.length]), pageCount - 1]
  }
  const middle = Array.from({ length: slideCount - 2 }, (_, index) => index + 1)
  // Label, title and body joined by '. ': a pattern's '\n' only meets a line break the owner wrote.
  const fits = (page: number, index: number) => Boolean(script[index]) && new RegExp(fit[page], 'i')
    .test([script[index].label, script[index].title, script[index].body].filter(Boolean).join('. '))
  // Each special page gets a slide that fits it, as many pages as possible: a slide that fits two pages goes to the
  // one no other slide fits (a matching, earliest slides first).
  const owner = new Map<number, number>()
  const claim = (page: number, tried: Set<number>): boolean => middle.some(index => {
    if (tried.has(index) || !fits(page, index)) return false
    tried.add(index)
    const held = owner.get(index)
    if (held !== undefined && !claim(held, tried)) return false
    owner.set(index, page)
    return true
  })
  for (const page of inner) if (fit[page]) claim(page, new Set())
  const claimed = owner
  // Each free page once, in order; after that the free pages in turn, a photo page only while spare photos last.
  const slotsOf = (page: number) => photos?.[page] ?? 1
  const bare = open.filter(page => slotsOf(page) === 0)
  const unused = [...open]
  // Without photo counts every page may come back.
  let left = photos ? spare : Infinity
  let turn = 0
  let fallback = 0
  const repeat = () => {
    for (let step = 0; step < open.length; step++) {
      const page = open[(turn + step) % open.length]
      if (slotsOf(page) > left) continue
      turn += step + 1
      left -= slotsOf(page)
      return page
    }
    // Spares used up and every page has a photo: they take turns anyway, the slides then repeat a photo.
    return bare.length > 0 ? bare[fallback++ % bare.length] : open[turn++ % open.length]
  }
  return [0, ...middle.map(index => claimed.get(index) ?? unused.shift() ?? repeat()), pageCount - 1]
}

/** Characters a swapped box may grow by before it is cut down to the handle: a pill sized for the demo would overflow. */
const SWAP_GROWTH = 6

export const siteHost = (url: string) => url.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/[/?#].*$/, '')

/** `text` with the demo's handle, brand, website and phone number replaced by the owner's; what the owner lacks stays. */
function swapOwner(text: string, owner: FillOwner): string {
  let next = text
  if (owner.handle) next = next.replace(DEMO_HANDLE, `@${owner.handle}`)
  if (owner.brand) next = next.replace(DEMO_BRAND, match => {
    // "Nama" over "Brand" keeps its two lines.
    const name = match.includes('\n') ? halves(owner.brand).join('\n') : owner.brand
    return match === match.toUpperCase() ? name.toUpperCase() : name
  })
  const site = siteHost(owner.website ?? '') || (owner.handle ? `@${owner.handle}` : '')
  if (site) next = next.replace(DEMO_SITE, site)
  // The brand kit has no phone number, and Instagram's own inbox always works.
  if (owner.handle) next = next.replace(DEMO_PHONE, 'Kirim DM')
  return next
}

/** The demo words of a fixed box with the owner's put in; null when nothing changed. */
function swapDemo(text: string, owner: FillOwner): string | null {
  let next = swapOwner(text, owner)
  // "Ikuti @kopisenja.id" with a long username: the handle alone still fits better than a wrapped line.
  if (owner.handle && HAS_DEMO_HANDLE.test(text) && Array.from(next).length > Array.from(text).length + SWAP_GROWTH) next = `@${owner.handle}`
  return next === text ? null : next
}

function textNodes(page: DesignPage): TextNode[] {
  return walkNodes(page.children).filter((node): node is TextNode => node.type === 'text')
}

/** Characters of bold-ish UI text that fit one line `width` wide, counted wide (≈0.62 em each) so a label never wraps. */
const labelChars = (width: number, fontSize: number) => (width > 0 && fontSize > 0 ? Math.floor(width / (fontSize * 0.62)) : 0)

/** What the AI writes and what is swapped, for `slideCount` slides of `doc` (the `script`, when known, picks fitting pages). */
export function planTemplateFill(doc: DesignDoc, slideCount: number, owner: FillOwner, script?: readonly ScriptSlide[], fit?: PageFit, spare = 0): TemplateFillPlan {
  const photos = doc.pages.map(page => walkNodes(page.children).filter(node => node.data?.carousely?.role === 'photo').length)
  const pages = planPages(doc.pages.length, slideCount, script, fit, photos, spare)
  const slots: FillSlot[] = []
  const fixed: Record<string, string> = {}
  pages.forEach((pageIndex, index) => {
    const slide = index + 1
    for (const node of textNodes(doc.pages[pageIndex])) {
      const key = `${slide}:${node.id}`
      const meta = node.data?.carousely
      const role = typeof meta?.role === 'string' && !ROW_ROLE.test(meta.role) ? meta.role : 'lainnya'
      const field = meta?.field
      const style = node.content[0]?.runs[0]?.style
      const lineHeight = node.content[0]?.style.lineHeight ?? 1.2
      const original = textOf(node)
      const holds = Math.max(fieldMaxChars(node.box.width, node.box.height, MIN_TEXT, lineHeight, 'auto'), 12)
      // A one-line label (a pill, a number) must stay one line: its box is about as wide as the demo text.
      const oneLine = style && !original.includes('\n') ? Math.max(Array.from(original).length, labelChars(node.box.width, style.fontSize)) : Infinity
      if (field?.kind === 'text' && field.mode === 'ai') {
        const max = style ? fieldMaxChars(node.box.width, node.box.height, style.fontSize, lineHeight, field.length) : 0
        slots.push({ key, slide, role, prompt: field.prompt, holds, max: field.length === 'short' ? Math.min(Math.max(12, max), oneLine) : Math.max(12, max) })
        continue
      }
      const swapped = swapDemo(original, owner)
      const text = swapped ?? original
      if (DEMO_CONTACT.test(text)) {
        fixed[key] = ''
      } else if (DEMO_WORDS.test(text) || HAS_DEMO_HANDLE.test(text)) {
        // Said more than a handle or a name: the AI writes words that do the same job for this brand.
        slots.push({ key, slide, role, prompt: `Ganti teks contoh "${original}" dengan teks yang fungsinya sama untuk brand ini.`, holds,
          max: Math.min(Math.max(12, Array.from(original).length + 8), oneLine) })
      } else if (swapped !== null) {
        fixed[key] = swapped
      }
    }
  })
  return { pages, slots, fixed }
}

/** `text` cut at the space nearest its middle, so a two-line design keeps its second line. */
function halves(text: string): string[] {
  const middle = text.length / 2
  const cut = [...text.matchAll(/\s+/g)].map(match => match.index).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0]
  return cut === undefined ? [text] : [text.slice(0, cut), text.slice(cut).trimStart()]
}

/**
 * The box's words replaced, one paragraph per line, in the styles the box was designed with: a heading whose last line
 * is set apart (another colour or face) keeps that emphasis on its last line, and a one-line answer is cut in two for it.
 */
export function setText(node: TextNode, text: string): TextNode {
  const designed = node.content.flatMap(paragraph => paragraph.runs[0] ? [{ run: paragraph.runs[0].style, style: paragraph.style }] : [])
  if (designed.length === 0) return node
  const emphasis = designed[designed.length - 1]
  const emphasised = designed.length > 1 && JSON.stringify(emphasis.run) !== JSON.stringify(designed[0].run)
  // Lines of two sizes ("Rp" over the price) are two things, not one sentence to cut.
  const lines = emphasised && !text.includes('\n') && emphasis.run.fontSize === designed[0].run.fontSize ? halves(text) : text.split('\n')
  return { ...node, content: lines.map((line, index) => {
    const { run, style } = emphasised && lines.length > 1 && index === lines.length - 1 ? emphasis : designed[0]
    return { runs: [{ text: line, style: structuredClone(run) }], style: { ...style } }
  }) }
}

/**
 * A box now holding the owner's words, allowed to shrink them: boxes sized for "@kopisenja.id" wrapped a long username
 * onto a second line. Left as designed when the words surely fit (≈0.72 em is wider than any handle's average letter).
 */
function shrinkToFit(node: TextNode): TextNode {
  const size = Math.max(0, ...node.content.flatMap(paragraph => paragraph.runs.map(run => run.style.fontSize)))
  const longest = Math.max(0, ...textOf(node).split('\n').map(line => Array.from(line).length))
  return longest * size * 0.72 <= node.box.width ? node : shrinking(node)
}

/** The box with its type free to shrink, down to MIN_TEXT; what still doesn't fit is widened or shortened when drawn (`fitWords`). */
function shrinking(node: TextNode): TextNode {
  const size = Math.max(0, ...node.content.flatMap(paragraph => paragraph.runs.map(run => run.style.fontSize)))
  const { enabled, min, max } = node.box.autoFit
  return { ...node, box: { ...node.box, autoFit: { enabled: true, min: enabled ? Math.min(min, MIN_TEXT) : MIN_TEXT, max: enabled ? max : Math.max(size, MIN_TEXT) } } }
}

/**
 * The filled pages, one per slide, each a copy of its template page with a fresh id and the written or swapped text.
 * Boxes without an answer keep their designed text, except demo words, which are emptied rather than published.
 */
export function applyTemplateFill(doc: DesignDoc, plan: TemplateFillPlan, texts: Record<string, string>): DesignDoc {
  const maxOf = new Map(plan.slots.map(slot => [slot.key, slot.max]))
  const pages = plan.pages.map((pageIndex, index): DesignPage => {
    const slide = index + 1
    const page = structuredClone(doc.pages[pageIndex])
    const fill = (nodes: DesignPage['children']): DesignPage['children'] => nodes.map(node => {
      if (node.type === 'group') return { ...node, children: fill(node.children) }
      if (node.type !== 'text') return node
      const key = `${slide}:${node.id}`
      // Longer than the box was measured for (the owner's own words, whole): the type gives way, not the words.
      if (key in texts) return texts[key].includes('\n') || Array.from(texts[key]).length > (maxOf.get(key) ?? Infinity) ? shrinking(setText(node, texts[key])) : setText(node, texts[key])
      if (key in plan.fixed) return shrinkToFit(setText(node, plan.fixed[key]))
      return maxOf.has(key) && DEMO_WORDS.test(textOf(node)) ? setText(node, '') : node
    })
    return { ...page, id: crypto.randomUUID(), repeat: null, children: hideEmptyRows(fill(page.children), slide, maxOf, texts) }
  })
  return { ...structuredClone(doc), id: crypto.randomUUID(), pages }
}

/**
 * The page's nodes with every list row (role "baris-<n>") whose AI boxes all came back empty hidden: a row of "–" or
 * an empty card reads as a fault, fewer rows do not.
 */
function hideEmptyRows(nodes: DesignPage['children'], slide: number, asks: ReadonlyMap<string, number>, texts: Readonly<Record<string, string>>): DesignPage['children'] {
  const rowOf = (node: DesignPage['children'][number]) => {
    const role = node.data?.carousely?.role
    return typeof role === 'string' && ROW_ROLE.test(role) ? role : null
  }
  const asked = new Map<string, boolean>()
  for (const node of walkNodes(nodes)) {
    const row = rowOf(node)
    const key = `${slide}:${node.id}`
    if (!row || node.type !== 'text' || !asks.has(key)) continue
    asked.set(row, (asked.get(row) ?? false) || Boolean(texts[key]?.trim()))
  }
  const empty = new Set([...asked].filter(([, written]) => !written).map(([row]) => row))
  if (empty.size === 0) return nodes
  const hide = (list: DesignPage['children']): DesignPage['children'] => list.map(node => {
    const row = rowOf(node)
    if (row && empty.has(row)) return { ...node, hidden: true }
    return node.type === 'group' ? { ...node, children: hide(node.children) } : node
  })
  return hide(nodes)
}

/**
 * The text the script itself gives a box, when the AI left it out: the slide's heading for a title, its body for body
 * text, the body's first line for a subtitle. '' otherwise.
 */
export function scriptFallback(slot: FillSlot, script: readonly ScriptSlide[]): string {
  const slide = script[slot.slide - 1]
  if (!slide) return ''
  if (slot.role === 'judul') return slide.title
  if (slot.role === 'isi') return slide.body
  if (slot.role === 'subjudul') return slide.body.split('\n')[0] ?? ''
  return ''
}

/** Fewer characters than this is a number or a mark ("70%"), not a place for a slide's heading or body. */
const WORDS_MIN = 12

/**
 * The set's `fit` for a script the owner approved: its heading and body are shown whole, so a page that breaks them up
 * (a table, a price list, three news items) takes no slide.
 */
export function plainPages(doc: DesignDoc, fit: PageFit | undefined): PageFit | undefined {
  const never = '(?!)'
  const broken = Object.fromEntries(doc.pages.flatMap((page, index) => {
    const roles = textNodes(page).map(node => node.data?.carousely?.role)
    return fit?.[index] || !roles.includes('judul') || roles.some(role => typeof role === 'string' && ROW_ROLE.test(role)) ? [[index, never]] : []
  }))
  return Object.keys(broken).length > 0 ? broken : undefined
}

/** A small label ("Tips seduh", "Langkah 2") is part of the design; anything longer is a claim. */
const LABEL_MAX = 24

/**
 * Whether the AI's words for a box the script has no text for may stay beside the owner's own: a short label, whose
 * numbers come from the script or count its slides. Not a sentence, a figure or a "[harga]" the owner never approved.
 */
function isCaptionOf(text: string, script: readonly ScriptSlide[]): boolean {
  const known = new Set(script.flatMap(slide => `${slide.title} ${slide.body}`.match(/\d+/g) ?? []))
  return Array.from(text.trim()).length <= LABEL_MAX && !text.includes('[')
    && (text.match(/\d+/g) ?? []).every(number => known.has(number) || Number(number) <= script.length)
}

/**
 * The approved script's own words instead of the AI's shorter ones: each slide's heading in its heading box and its
 * body in its body box, whole. A closing page without those roles gives its call to action; a body without a box
 * that holds it at a readable size goes under the heading. The template's other boxes (a pill, a number) keep what the AI wrote.
 */
export function approvedText(plan: TemplateFillPlan, texts: Record<string, string>, script: readonly ScriptSlide[]): Record<string, string> {
  const next = { ...texts }
  for (const slot of plan.slots) if (!next[slot.key] || !isCaptionOf(next[slot.key], script)) next[slot.key] = ''
  script.forEach((slide, index) => {
    const slots = plan.slots.filter(slot => slot.slide === index + 1 && slot.max >= WORDS_MIN)
    const widest = (role: string) => slots.filter(slot => slot.role === role).sort((a, b) => b.max - a.max)[0]
    const heading = widest('judul') ?? slots.find(slot => slot.role === 'cta') ?? widest('lainnya')
    const title = slide.title.trim()
    const words = slide.body.trim()
    const place = widest('isi') ?? widest('subjudul') ?? slots.find(slot => slot.role === 'cta' && slot !== heading)
    const count = (value: string) => Array.from(value).length
    const body = place && (!heading || count(words) <= place.holds || place.holds >= heading.holds - count(title)) ? place : undefined
    if (heading && title) next[heading.key] = title
    // The AI's own version of a body the owner did not write, or that stands under the heading, is not shown.
    if (place && place.role !== 'cta') next[place.key] = ''
    if (body && words) next[body.key] = words
    else if (heading && words) next[heading.key] = [title, words].filter(Boolean).join('\n')
  })
  return next
}

/** The filled pages without the boxes left empty, each with the plate drawn behind it alone (a pill, the "Tips" card). */
export function dropEmptyBoxes(doc: DesignDoc): DesignDoc {
  const holds = (outer: DesignNode, inner: DesignNode) => outer.transform.x <= inner.transform.x + 2 && outer.transform.y <= inner.transform.y + 2
    && outer.transform.x + outer.size.width >= inner.transform.x + inner.size.width - 2
    && outer.transform.y + outer.size.height >= inner.transform.y + inner.size.height - 2
  const area = (node: DesignNode) => node.size.width * node.size.height
  const tidy = (nodes: DesignNode[]): DesignNode[] => {
    const words = nodes.filter((node): node is TextNode => node.type === 'text')
    const empty = words.filter(node => !textOf(node).trim())
    // A photo or a shade behind the box is far larger than it, or holds other words too.
    // A button or a highlight names the words it hugs, and is narrower than their box.
    const plates = nodes.filter(node => node.type === 'shape' && (empty.some(box => box.id === node.data?.carousely?.hug?.textId)
      || (empty.some(box => holds(node, box) && area(node) <= area(box) * 3) && words.every(box => empty.includes(box) || !holds(node, box)))))
    return nodes.filter(node => !plates.includes(node) && !empty.some(box => box === node))
      .map(node => (node.type === 'group' ? { ...node, children: tidy(node.children) } : node))
  }
  return { ...doc, pages: doc.pages.map(page => ({ ...page, children: tidy(page.children) })) }
}

/** The sets' own words that stay when no writer fills them, for a post in English. */
const FIXED_WORDS_EN: Readonly<Record<string, string>> = {
  'Geser →': 'Swipe →',
  'Geser untuk detailnya →': 'Swipe for details →',
  'Geser untuk rencananya  →': 'Swipe for the plan  →',
  'Geser untuk beritanya': 'Swipe for the story',
  'Geser untuk datanya': 'Swipe for the numbers',
  INTINYA: 'THE POINT',
  'Intinya buat kamu:': 'What it means for you:',
}
export function englishFixedWords(doc: DesignDoc): DesignDoc {
  const swap = (nodes: DesignNode[]): DesignNode[] => nodes.map(node => {
    if (node.type === 'group') return { ...node, children: swap(node.children) }
    const words = node.type === 'text' ? FIXED_WORDS_EN[textOf(node).trim()] : undefined
    return words && node.type === 'text' ? shrinking(setText(node, words)) : node
  })
  return { ...doc, pages: doc.pages.map(page => ({ ...page, children: swap(page.children) })) }
}

/** The owner's handle, brand and website in place of the demo's in every text box: previews, and pages added as they are. */
export function ownerText(doc: DesignDoc, owner: FillOwner): DesignDoc {
  if (!owner.handle && !owner.brand) return doc
  const swap = (nodes: DesignPage['children']): DesignPage['children'] => nodes.map(node => {
    if (node.type === 'group') return { ...node, children: swap(node.children) }
    if (node.type !== 'text') return node
    // The brand name over two paragraphs, which no single run holds.
    if (owner.brand && /^nama\nbrand$/i.test(textOf(node))) return shrinkToFit(setText(node, swapOwner(textOf(node), owner)))
    const swapped = { ...node, content: node.content.map(paragraph => ({ ...paragraph, runs: paragraph.runs.map(run => {
      const text = swapOwner(run.text, owner)
      return text === run.text ? run : { ...run, text }
    }) })) }
    return textOf(swapped) === textOf(node) ? node : shrinkToFit(swapped)
  })
  return { ...doc, pages: doc.pages.map(page => ({ ...page, children: swap(page.children) })) }
}

/**
 * Ganti template on one slide: page `pageIndex` of `doc` as a one-page doc carrying the slide's own words. Each block
 * (biggest first, slideTextBlocks, with the role of the template box it came from when known) goes into a box of the
 * same role (heading to heading, body to body), the rest biggest into biggest; boxes left over are emptied rather
 * than keep the demo's words, and the owner's handle and brand replace the demo's.
 */
export function swapTemplatePage(doc: DesignDoc, pageIndex: number, blocks: readonly { text: string; role?: string | null }[], owner: FillOwner): DesignDoc {
  const single: DesignDoc = { ...doc, pages: [doc.pages[pageIndex]] }
  const plan = planTemplateFill(single, 1, owner)
  const sizes = new Map(textNodes(single.pages[0]).map(node => [`1:${node.id}`, node.content[0]?.runs[0]?.style.fontSize ?? 0]))
  const slots = [...plan.slots].sort((a, b) => (sizes.get(b.key) ?? 0) - (sizes.get(a.key) ?? 0))
  const left = [...blocks]
  const texts: Record<string, string> = {}
  for (const slot of slots) {
    const index = left.findIndex(block => block.role === slot.role)
    if (index >= 0) texts[slot.key] = left.splice(index, 1)[0].text
  }
  for (const slot of slots) if (!(slot.key in texts)) texts[slot.key] = left.shift()?.text ?? ''
  return applyTemplateFill(single, plan, texts)
}

const CREDIT_ROLES = ['isi', 'subjudul', 'judul'] as const

/** "@name" as Instagram writes it, with the space before it: not the middle of an e-mail address or a word. */
const HANDLE = /( ?)(?<![\w.@])@([A-Za-z0-9._]{1,30})/g

/**
 * `text` with every @handle that is neither the owner's nor in `known` (the script and the brand's own text) replaced
 * by the owner's, or left out when the owner has none: the fill AI sent readers to "DM @klubbara", an account named
 * after the set.
 */
export function ownHandles(text: string, known: string, handle: string): string {
  const seen = known.toLowerCase()
  let dropped = false
  const next = text.replace(HANDLE, (match, space: string, raw: string) => {
    const name = raw.replace(/\.+$/, '')
    const dots = raw.slice(name.length)
    if (!name || name.toLowerCase() === handle.toLowerCase() || seen.includes(`@${name.toLowerCase()}`)) return match
    if (handle) return `${space}@${handle}${dots}`
    dropped = true
    return dots
  })
  return dropped ? next.trim() : next
}

/**
 * A news carousel credits its outlet at its end: "Sumber: <outlet>" is added under the body box (else the subtitle,
 * else the heading) of the last slide that has one, unless the AI already named the outlet there or on the last slide. Returns the texts with the credit in.
 */
export function creditSource(plan: TemplateFillPlan, texts: Record<string, string>, source: string, label = 'Sumber'): Record<string, string> {
  const credit = `${label}: ${source}`
  // The last slide that has a text block for it: a closing slide may hold only a short label.
  const slot = [...new Set(plan.slots.map(item => item.slide))].sort((a, b) => b - a)
    .map(slide => CREDIT_ROLES.map(role => plan.slots.find(item => item.slide === slide && item.role === role)).find(Boolean))
    .find(Boolean)
  if (!slot) return texts
  const named = (key: string) => (texts[key] ?? '').toLowerCase().includes(source.toLowerCase())
  if (plan.slots.some(item => (item.slide === slot.slide || item.slide === plan.pages.length) && named(item.key))) return texts
  const text = (texts[slot.key] ?? '').trim()
  return { ...texts, [slot.key]: text ? `${text}\n${credit}` : credit }
}
