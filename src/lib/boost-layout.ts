/*
 * Boost FYP pages from a news template's pages: every slide has a picture, with its labels on it. A slide whose
 * picture could not be made becomes a text card, the template's own page without its photo slot: the panel under the
 * photo grows to the top and the words move to the middle. Pure, so it is tested without the renderer.
 */
import type { Color, DesignNode, DesignPage, ShapeNode, TextNode } from './design-doc'
import { walkNodes } from './design-doc'
import { MIN_TEXT } from './design-fields'
import { clip, type ScriptSlide } from './script-options'
import type { TemplateFillPlan } from './template-fill'

/** Nodes this close to the bottom edge are footers (handle, "Geser"), which stay where they are. */
const EDGE = 140

interface Box { x: number; y: number; width: number; height: number }
const boxOf = (node: DesignNode): Box => ({ x: node.transform.x, y: node.transform.y, width: node.size.width, height: node.size.height })
const moved = <T extends DesignNode>(node: T, y: number, height = node.size.height): T =>
  ({ ...node, transform: { ...node.transform, y }, size: { ...node.size, height } })

function without(nodes: DesignNode[], ids: ReadonlySet<string>): DesignNode[] {
  return nodes.filter(node => !ids.has(node.id)).map(node => node.type === 'group' ? { ...node, children: without(node.children, ids) } : node)
}

/**
 * `page` as a text card: the photo slots `slotIds` taken out, a shape about as wide as a slot that starts inside it and
 * runs below it (the panel under the photo) grown to the slot's top, the shade that only darkened the photo for the words taken out
 * too, and every node but the page-wide ones and the footers moved as one block to the middle of the space above the
 * footers.
 */
export function textCardPage(page: DesignPage, slotIds: readonly string[]): DesignPage {
  const ids = new Set(slotIds)
  const slots = page.children.filter(node => ids.has(node.id)).map(boxOf)
  if (slots.length === 0) return page
  const inside = (box: Box) => slots.some(slot => box.y >= slot.y && box.y + box.height <= slot.y + slot.height && box.width >= slot.width)
  const shade = (node: DesignNode) => node.type === 'shape' && node.fill.type === 'gradient'
    && node.fill.stops.some(stop => stop.color.srgb.a === 0) && inside(boxOf(node))
  const grown = without(page.children, ids).filter(node => !shade(node)).map(node => {
    if (node.type !== 'shape') return node
    const box = boxOf(node)
    const slot = slots.find(rect => box.width >= rect.width * 0.8 && box.y >= rect.y && box.y < rect.y + rect.height && box.y + box.height > rect.y + rect.height)
    if (!slot) return node
    const top = Math.max(0, slot.y)
    return moved(node, top, box.y + box.height - top)
  })
  const pageWide = (box: Box) => box.width >= page.width * 0.9 && box.height >= page.height * 0.9
  const footer = (box: Box) => box.y >= page.height / 2 && box.y + box.height >= page.height - EDGE
  const block = grown.filter(node => !pageWide(boxOf(node)) && !footer(boxOf(node)))
  if (block.length === 0) return { ...page, children: grown }
  const top = Math.min(...block.map(node => node.transform.y))
  const bottom = Math.max(...block.map(node => node.transform.y + node.size.height))
  const footers = grown.filter(node => footer(boxOf(node))).map(node => node.transform.y)
  const space = Math.min(page.height, ...footers)
  const shift = Math.round(Math.max(0, (space - (bottom - top)) / 2) - top)
  const inBlock = new Set(block.map(node => node.id))
  return { ...page, children: grown.map(node => inBlock.has(node.id) ? moved(node, node.transform.y + shift) : node) }
}

const WHITE: Color = { srgb: { r: 1, g: 1, b: 1, a: 1 } }
const SHADE: Color = { srgb: { r: 0, g: 0, b: 0, a: 0.6 } }
const BADGE_FONT = MIN_TEXT
const BADGE_HEIGHT = 52
const BADGE_PAD = 16

const base = (name: string, x: number, y: number, width: number, height: number) => ({
  id: crypto.randomUUID(), name, opacity: 1,
  transform: { x, y, scaleX: 1, scaleY: 1, rotation: 0 },
  size: { width, height },
})

// Counted wide (≈0.62 em a character, as template-fill's labels are) so the words never wrap.
const badgeWidth = (text: string) => Math.ceil(Array.from(text).length * BADGE_FONT * 0.62) + BADGE_PAD * 2

/**
 * A small dark pill with white words on top of `page`, at (x, y): "Foto: <kredit>" on a news photo, in the
 * smallest type a slide may have. `fontFamily` is the page's own.
 */
export function addBadge(page: DesignPage, text: string, x: number, y: number, fontFamily = 'Inter'): DesignPage {
  const width = Math.min(page.width - x - BADGE_PAD, badgeWidth(text))
  const pill: ShapeNode = { ...base(`Latar ${text}`, x, y, width, BADGE_HEIGHT), type: 'shape', kind: 'rect',
    cornerRadius: BADGE_HEIGHT / 2, fill: { type: 'solid', color: SHADE } }
  const words: TextNode = {
    ...base(text, x, y, width, BADGE_HEIGHT), type: 'text',
    data: { carousely: { field: { kind: 'text', mode: 'static' } } },
    box: { mode: 'fixed', width, height: BADGE_HEIGHT, autoFit: { enabled: true, min: BADGE_FONT, max: BADGE_FONT }, verticalAlign: 'middle' },
    content: [{ runs: [{ text, style: { fontFamily, fontStyle: 'Regular', fontSize: BADGE_FONT, axes: { wght: 600 }, fill: { type: 'solid', color: WHITE } } }],
      style: { align: 'center', direction: 'auto', lineHeight: 1.2 } }],
  }
  return { ...page, children: [...page.children, pill, words] }
}

/**
 * The story's source on the closing slide ("Sumber: detikcom · 15 Desember 2026"), as a pill just above its footer
 * (the call-to-action pill, the handle) and in line with its words: centred where they all are, else at their left edge.
 * Nothing is added when the slide's own words already end with it (the script's closing slide does).
 */
export function addSourceLine(page: DesignPage, text: string, fontFamily?: string): DesignPage {
  const flat = (value: string) => value.toLowerCase().replace(/\s+/g, ' ')
  if (walkNodes(page.children).some(node => node.type === 'text'
    && flat(node.content.map(line => line.runs.map(run => run.text).join('')).join(' ')).includes(flat(text)))) return page
  const footers = page.children.map(boxOf).filter(box => box.y >= page.height / 2 && box.y + box.height >= page.height - EDGE)
  const above = Math.min(page.height - EDGE, ...footers.map(box => box.y))
  const words = page.children.filter(node => node.type === 'text')
  const centred = words.length > 0 && words.every(node => node.content.every(line => line.style.align === 'center'))
  const x = centred ? Math.max(BADGE_PAD, Math.round((page.width - badgeWidth(text)) / 2))
    : words.length ? Math.min(...words.map(node => node.transform.x)) : 72
  return addBadge(page, text, x, above - BADGE_HEIGHT - 24, fontFamily)
}

/**
 * A badge's place on the picture in `slot`: its top-left corner, as far as the page shows it, or right below the
 * page's words when they reach over that corner (a closing slide's heading), as long as that is its upper half.
 */
export function badgeSpot(page: DesignPage, slot: DesignNode): { x: number; y: number } {
  const x = Math.max(0, slot.transform.x) + 24
  const corner = Math.max(0, slot.transform.y) + 24
  const words = page.children.filter(node => node.type === 'text').map(boxOf).sort((a, b) => a.y - b.y)
  const y = words.reduce((top, box) => box.y < top + BADGE_HEIGHT && box.y + box.height > top ? box.y + box.height + 16 : top, corner)
  const middle = (Math.max(0, slot.transform.y) + Math.min(page.height, slot.transform.y + slot.size.height)) / 2
  return { x, y: y + BADGE_HEIGHT <= middle ? y : corner }
}

/**
 * The opinion slide's words as the AI wrote them into the template, marked as opinion: its heading starts with
 * "Menurut kami", and its short label (a keyword pill) says "Opini". `slide` counts from 1.
 */
export function markOpinion(plan: TemplateFillPlan, texts: Record<string, string>, slide: number, prefix: string, label: string): Record<string, string> {
  const next = { ...texts }
  for (const slot of plan.slots.filter(item => item.slide === slide)) {
    const text = (next[slot.key] ?? '').trim()
    if (slot.role === 'judul' && !text.toLowerCase().startsWith(prefix.toLowerCase())) {
      next[slot.key] = clip(text ? `${prefix}: ${text}` : prefix, slot.max)
    } else if (slot.role === 'lainnya' && slot.max >= Array.from(label).length && slot.max <= 24) {
      next[slot.key] = label
    }
  }
  return next
}

/** A news slide's body box holds this much: at 36 px it shrinks itself down to no less than 24 px to fit. */
export const BOOST_BODY_MAX = 300

/**
 * The script's own words in the template, not a shorter rewrite: each slide's body goes into its body box whole (up
 * to BOOST_BODY_MAX), and the cover's heading is the whole hook. A cover heading's box shrinks its words to about 55%,
 * which holds well over 1.6 times the characters it was measured for.
 */
export function boostScriptText(plan: TemplateFillPlan, texts: Record<string, string>, script: readonly ScriptSlide[]): Record<string, string> {
  const next = { ...texts }
  for (const slot of plan.slots) {
    const slide = script[slot.slide - 1]
    if (!slide) continue
    if (slot.role === 'isi' && slot.slide > 1 && slide.body.trim()) next[slot.key] = clip(slide.body.trim(), BOOST_BODY_MAX)
    if (slot.slide !== 1) continue
    if (slot.role === 'judul' && slide.title && Array.from(slide.title).length <= slot.max * 1.6) next[slot.key] = slide.title
    if (slot.role === 'subjudul' && slide.body.trim() && Array.from(slide.body.trim()).length <= slot.max) next[slot.key] = slide.body.trim()
  }
  return next
}

/** The family of the page's first text, for words added to it. */
export function pageFont(page: DesignPage): string {
  const text = walkNodes(page.children).find((node): node is TextNode => node.type === 'text')
  return text?.content[0]?.runs[0]?.style.fontFamily ?? 'Inter'
}
