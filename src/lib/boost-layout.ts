/*
 * Boost FYP pages from a news template's pages (CEO decision of 15 Dec 2026, Shared/carousely/fitur-ide): the cover
 * shows the outlet's photo as a 16:9 band, and the inner slides alternate between text cards and neutral pictures.
 * A text card is the template's own page without its photo slot: the panel under the photo grows to the top and the
 * words move to the middle. Pure, so it is tested without the renderer.
 */
import type { Color, DesignNode, DesignPage, ShapeNode, TextNode } from './design-doc'
import { walkNodes } from './design-doc'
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
 * `page` as a text card: the photo slots `slotIds` taken out, a shape that starts inside a slot and runs below it
 * (the panel under the photo) grown to the slot's top, and every node but the page-wide ones and the footers moved
 * as one block to the middle of the space above the footers.
 */
export function textCardPage(page: DesignPage, slotIds: readonly string[]): DesignPage {
  const ids = new Set(slotIds)
  const slots = page.children.filter(node => ids.has(node.id)).map(boxOf)
  if (slots.length === 0) return page
  const grown = without(page.children, ids).map(node => {
    if (node.type !== 'shape') return node
    const box = boxOf(node)
    const slot = slots.find(rect => box.y >= rect.y && box.y < rect.y + rect.height && box.y + box.height > rect.y + rect.height)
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
const BADGE_FONT = 24
const BADGE_HEIGHT = 40
const BADGE_PAD = 16

const base = (name: string, x: number, y: number, width: number, height: number) => ({
  id: crypto.randomUUID(), name, opacity: 1,
  transform: { x, y, scaleX: 1, scaleY: 1, rotation: 0 },
  size: { width, height },
})

/**
 * A small dark pill with white words on top of `page`, at (x, y): "Foto: <kredit>" under a news photo, "Ilustrasi AI"
 * on a drawn picture. 24 px, the smallest text Carousely puts on a slide. `fontFamily` is the page's own.
 */
export function addBadge(page: DesignPage, text: string, x: number, y: number, fontFamily = 'Inter'): DesignPage {
  // Counted wide (≈0.62 em a character, as template-fill's labels are) so the words never wrap.
  const width = Math.min(page.width - x - BADGE_PAD, Math.ceil(Array.from(text).length * BADGE_FONT * 0.62) + BADGE_PAD * 2)
  const pill: ShapeNode = { ...base(`Latar ${text}`, x, y, width, BADGE_HEIGHT), type: 'shape', kind: 'rect',
    cornerRadius: BADGE_HEIGHT / 2, fill: { type: 'solid', color: SHADE } }
  const words: TextNode = {
    ...base(text, x, y, width, BADGE_HEIGHT), type: 'text',
    data: { carousely: { field: { kind: 'text', mode: 'static' } } },
    box: { mode: 'fixed', width, height: BADGE_HEIGHT, autoFit: { enabled: false, min: BADGE_FONT, max: BADGE_FONT }, verticalAlign: 'middle' },
    content: [{ runs: [{ text, style: { fontFamily, fontStyle: 'Regular', fontSize: BADGE_FONT, axes: { wght: 600 }, fill: { type: 'solid', color: WHITE } } }],
      style: { align: 'center', direction: 'auto', lineHeight: 1.2 } }],
  }
  return { ...page, children: [...page.children, pill, words] }
}

/**
 * The story's source on the closing slide ("Sumber: detikcom · 15 Desember 2026"), as a pill just above its footer
 * (the call-to-action pill, the handle) and in line with its words.
 */
export function addSourceLine(page: DesignPage, text: string, fontFamily?: string): DesignPage {
  const footers = page.children.map(boxOf).filter(box => box.y >= page.height / 2 && box.y + box.height >= page.height - EDGE)
  const above = Math.min(page.height - EDGE, ...footers.map(box => box.y))
  const words = page.children.filter(node => node.type === 'text')
  const x = words.length ? Math.min(...words.map(node => node.transform.x)) : 72
  return addBadge(page, text, x, above - BADGE_HEIGHT - 24, fontFamily)
}

/** The band a news photo takes in a photo slot (boost-photo's newsCover): the slot's top 16:9, or all of a wide slot. */
export function newsBand(slot: Box, pageHeight: number): Box {
  const top = Math.max(0, slot.y)
  const height = slot.width / Math.max(1, slot.height) >= 1.5 ? slot.y + slot.height - top : Math.round(slot.width * 9 / 16)
  return { x: slot.x, y: top, width: slot.width, height: Math.min(height, pageHeight - top) }
}

/** Badge position inside the bottom-left corner of `box`, or its top-left with `top`. */
export function badgeSpot(box: Box, top = false): { x: number; y: number } {
  return { x: Math.max(0, box.x) + 24, y: top ? Math.max(0, box.y) + 24 : box.y + box.height - BADGE_HEIGHT - 20 }
}

/**
 * What each slide of a Boost carousel shows, by position: the cover takes the news photo (or is a text card); inner
 * slides alternate text, picture, text, picture…; the opinion slide and the closing slide are text.
 */
export type BoostSlideKind = 'cover' | 'text' | 'picture'
export function boostPattern(slides: number, opinion: number): BoostSlideKind[] {
  return Array.from({ length: slides }, (_, index): BoostSlideKind => {
    if (index === 0) return 'cover'
    if (index === slides - 1 || index === opinion) return 'text'
    return index % 2 === 0 ? 'picture' : 'text'
  })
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
 * to BOOST_BODY_MAX), and the cover's heading is the hook when it fits there.
 */
export function boostScriptText(plan: TemplateFillPlan, texts: Record<string, string>, script: readonly ScriptSlide[]): Record<string, string> {
  const next = { ...texts }
  for (const slot of plan.slots) {
    const slide = script[slot.slide - 1]
    if (!slide) continue
    if (slot.role === 'isi' && slot.slide > 1 && slide.body.trim()) next[slot.key] = clip(slide.body.trim(), BOOST_BODY_MAX)
    if (slot.role === 'judul' && slot.slide === 1 && slide.title && Array.from(slide.title).length <= slot.max) next[slot.key] = slide.title
  }
  return next
}

/** The family of the page's first text, for words added to it. */
export function pageFont(page: DesignPage): string {
  const text = walkNodes(page.children).find((node): node is TextNode => node.type === 'text')
  return text?.content[0]?.runs[0]?.style.fontFamily ?? 'Inter'
}
