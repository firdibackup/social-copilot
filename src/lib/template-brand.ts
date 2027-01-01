import type { BrandColor } from './brand-options'
import { marksLastLine } from './design-canvas'
import type { DesignDoc, Paint, TextNode } from './design-doc'
import { SET_3_COLORS } from './template-set-3'
import { SET_4_COLORS } from './template-set-4'

/*
 * A template in the owner's brand colours (Design's rule, 14 Dec 2026, Shared/carousely/desain/ide-konten/warna-peran.json):
 * each set has a main colour family (its signature colour and the lighter and darker tones made from it) and maybe an
 * accent family. The main family takes the brand's main colour, the accent family its accent; black, greys, white,
 * cream and photo slots stay. A tone keeps its place: as much lighter or darker than the brand colour as it was than
 * the template's. Text that then reads badly is switched to ink or white.
 */

/** Each set's colour families, the signature colour first (curated by Design). Sets not listed keep their colours. */
export const TEMPLATE_COLOR_ROLES: Readonly<Record<string, { utama: readonly string[]; aksen: readonly string[] }>> = {
  'angka-bicara': { utama: ['#6558F5', '#A59BFA', '#EEEBFE', '#FBFAFF'], aksen: ['#63CFE6', '#F2A7E6'] },
  'daftar-rapi': { utama: ['#2D5BFF', '#F2F4FF'], aksen: [] },
  'editorial-serif': { utama: ['#F05A28'], aksen: [] },
  'etalase-produk': { utama: ['#F05A28', '#D9481C', '#B23A12'], aksen: ['#F6BE56', '#FFD56A', '#FFF6E0'] },
  'foto-belah': { utama: ['#3E4A22', '#5E6F37', '#E4E8D2'], aksen: [] },
  'kabar-terkini': { utama: ['#6558F5', '#4F43D9', '#EEEBFE', '#F7F5FF', '#FBFAFF'], aksen: [] },
  'kartu-kaca': { utama: ['#6558F5', '#4F43D9', '#EEEBFE'], aksen: [] },
  'kutipan-tokoh': { utama: ['#C4553A', '#9E3F29', '#F6E3DA'], aksen: [] },
  'label-tegas': { utama: ['#F05A28'], aksen: [] },
  'sorot-malam': { utama: [], aksen: ['#F2C46D'] },
  ...SET_3_COLORS, ...SET_4_COLORS,
}

/** The two brand colours a template takes. */
export interface BrandTint { utama: string; aksen: string }

const HEX = /^#[0-9a-f]{6}$/i
const INK = '#171827'
const WHITE = '#FFFFFF'
/** The dark veil the sets lay over photos; text on a photo is read against it. */
const SCRIM = '#26262C'
/** Below this contrast in the template itself, text is decoration. */
const FAINT = 2

/** The brand kit's main and accent colours (accent: else secondary, else main), or null without a usable main one. */
export function brandTint(colors: readonly BrandColor[]): BrandTint | null {
  const valid = colors.filter((color) => HEX.test(color.hex))
  const pick = (...roles: BrandColor['role'][]) => roles.map((role) => valid.find((color) => color.role === role)?.hex).find(Boolean)
  const utama = pick('utama') ?? valid[0]?.hex
  if (!utama) return null
  return { utama: utama.toUpperCase(), aksen: (pick('aksen', 'sekunder') ?? utama).toUpperCase() }
}

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb
const toHex = (channels: Rgb) => `#${channels.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase()

// The HLS model of Python's colorsys, which Design's reference used.
function toHls([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, l, 0]
  const d = max - min
  const s = l <= 0.5 ? d / (max + min) : d / (2 - max - min)
  const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return [((h / 6) % 1 + 1) % 1, l, s]
}
function fromHls([h, l, s]: Rgb): Rgb {
  if (s === 0) return [l, l, l]
  const m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s
  const m1 = 2 * l - m2
  const v = (hue: number) => {
    hue = ((hue % 1) + 1) % 1
    if (hue < 1 / 6) return m1 + (m2 - m1) * hue * 6
    if (hue < 0.5) return m2
    if (hue < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - hue) * 6
    return m1
  }
  return [v(h + 1 / 3), v(h), v(h - 1 / 3)]
}

/** A tone of `family` in the brand colour: the brand's hue and saturation, as much lighter or darker as it was. */
function mapTone(tone: string, base: string, target: string): string {
  if (tone === base) return target
  const [, lb] = toHls(rgb(base))
  const [, lo] = toHls(rgb(tone))
  const [ht, lt, st] = toHls(rgb(target))
  const l = lo > lb ? lt + (1 - lt) * ((lo - lb) / (1 - lb + 1e-9)) : lt * (1 - (lb - lo) / (lb + 1e-9))
  return toHex(fromHls([ht, Math.max(0, Math.min(1, l)), st * (lo > 0.85 ? 0.6 : 1)]))
}

/** The colour swaps for one set: template hex → brand hex. Empty for a set without roles. */
export function brandSwaps(slug: string, tint: BrandTint): Map<string, string> {
  const roles = TEMPLATE_COLOR_ROLES[slug]
  const swaps = new Map<string, string>()
  if (!roles) return swaps
  for (const [family, target] of [[roles.utama, tint.utama], [roles.aksen, tint.aksen]] as const) {
    for (const tone of family) swaps.set(tone, mapTone(tone, family[0], target))
  }
  return swaps
}

function luminance(hex: string): number {
  const linear = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const [r, g, b] = rgb(hex).map(linear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

type Srgb = { r: number; g: number; b: number; a: number }
const srgbHex = (c: Srgb) => toHex([c.r, c.g, c.b])
const setSrgb = (c: Srgb, hex: string) => {
  const [r, g, b] = rgb(hex)
  Object.assign(c, { r: Math.round(r * 1e4) / 1e4, g: Math.round(g * 1e4) / 1e4, b: Math.round(b * 1e4) / 1e4 })
}

/** Every colour in the document (fills, strokes, gradient stops, text, effects) that has a swap takes it. */
function swapColors(value: unknown, swaps: Map<string, string>): void {
  if (Array.isArray(value)) { for (const item of value) swapColors(item, swaps); return }
  if (!value || typeof value !== 'object') return
  const object = value as Record<string, unknown>
  const srgb = object.srgb as Srgb | undefined
  if (srgb && typeof srgb === 'object' && typeof srgb.r === 'number') {
    const swap = swaps.get(srgbHex(srgb))
    if (swap) setSrgb(srgb, swap)
    return
  }
  for (const item of Object.values(object)) swapColors(item, swaps)
}

type Page = DesignDoc['pages'][number]
type Under = { hex: string; photo: boolean }

/** A paint's colour at (u, v), 0–1 across its box: a gradient is read where the text stands. */
function paintAt(paint: Paint, u: number, v: number): { hex: string; alpha: number } | null {
  if (paint.type === 'solid') return { hex: srgbHex(paint.color.srgb), alpha: paint.color.srgb.a }
  if (paint.type !== 'gradient') return null
  const angle = (paint.angle ?? 0) * Math.PI / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const at = paint.kind === 'radial' ? Math.hypot(u - 0.5, v - 0.5) * 2
    : 0.5 + ((u - 0.5) * cos + (v - 0.5) * sin) / (Math.abs(cos) + Math.abs(sin))
  const next = paint.stops.findIndex((stop) => stop.offset >= at)
  const to = paint.stops.at(next)!
  const from = paint.stops[Math.max(0, (next < 0 ? paint.stops.length : next) - 1)]
  const share = to.offset > from.offset ? Math.min(1, (at - from.offset) / (to.offset - from.offset)) : 1
  const mix = (key: keyof Srgb) => from.color.srgb[key] + (to.color.srgb[key] - from.color.srgb[key]) * share
  return { hex: toHex([mix('r'), mix('g'), mix('b')]), alpha: mix('a') }
}

/** The middle of the words themselves, as a distance from the box's left edge: a short label sits at one end of a wide box. */
function wordsCentre(node: TextNode): number {
  const widest = Math.max(...node.content.map(({ runs }) => runs.reduce((sum, run) => sum + Array.from(run.text).length * run.style.fontSize * 0.55, 0)))
  const half = Math.min(node.size.width, widest) / 2
  const align = node.content[0]?.style.align
  return align === 'left' ? half : align === 'right' ? node.size.width - half : node.size.width / 2
}

/** The highlight behind the last paragraph of `text`, if the page has one. */
const highlightOf = (page: Page, text: TextNode) => page.children.find((node) =>
  node.type === 'shape' && node.data?.carousely?.hug?.textId === text.id && marksLastLine(node, text))

/** What lies under the middle of the text at `index`: the last shape over 60 % opaque, else the page, or a photo slot. Its own highlight is left out. */
function underText(page: Page, node: TextNode, index: number): Under {
  const cx = node.transform.x + wordsCentre(node)
  const cy = node.transform.y + node.size.height / 2
  let under: Under = { hex: paintAt(page.background, cx / page.width, cy / page.height)?.hex ?? WHITE, photo: false }
  const highlight = highlightOf(page, node)
  for (const below of page.children.slice(0, index)) {
    if (below === highlight) continue
    const u = (cx - below.transform.x) / below.size.width
    const v = (cy - below.transform.y) / below.size.height
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1) || below.type !== 'shape') continue
    if (below.data?.carousely?.role === 'photo') { under = { ...under, photo: true }; continue }
    const paint = paintAt(below.fill, u, v)
    if (paint && paint.alpha > 0.6) under = { hex: paint.hex, photo: false }
  }
  return under
}

/**
 * Text against what lies under its middle: at least 4.5:1, 3:1 from 48 px; failing that, ink or white, whichever reads
 * better. Text that was just as faint in the template is meant to be (a watermark) and stays. Text over a photo slot is
 * read against the scrim, and only colours the swap made are touched: failing, the brand accent, else white. Returns how
 * many runs changed.
 */
function fixContrast(doc: DesignDoc, original: DesignDoc, changed: ReadonlySet<string>, tint: BrandTint): number {
  let fixes = 0
  doc.pages.forEach((page, pageIndex) => page.children.forEach((node, index) => {
    if (node.type !== 'text') return
    const before = original.pages[pageIndex].children[index] as TextNode
    const box = underText(page, node, index)
    const boxWas = underText(original.pages[pageIndex], before, index).hex
    const highlight = highlightOf(page, node)
    const highlightWas = highlightOf(original.pages[pageIndex], before)
    // An underline leaves the last line on the page's own colour.
    const filled = highlight && highlight.size.height > node.content[0].runs[0].style.fontSize * 0.6
    node.content.forEach((paragraph, p) => paragraph.runs.forEach((run, r) => {
      const marked = filled && p > 0 && p === node.content.length - 1 && highlight.type === 'shape' && highlightWas?.type === 'shape'
      const { hex: under, photo } = marked ? { hex: paintAt(highlight.fill, 0.5, 0.5)?.hex ?? box.hex, photo: false } : box
      const wasUnder = marked ? paintAt(highlightWas.fill, 0.5, 0.5)?.hex ?? boxWas : boxWas
      const was = before.content[p].runs[r].style.fill
      if (run.style.fill.type !== 'solid' || was.type !== 'solid') return
      const color = run.style.fill.color.srgb
      const hex = srgbHex(color)
      const need = run.style.fontSize >= 48 ? 3 : 4.5
      if (photo) {
        if (!changed.has(hex) || contrastRatio(hex, SCRIM) >= need) return
        setSrgb(color, contrastRatio(tint.aksen, SCRIM) >= need ? tint.aksen : WHITE)
      } else {
        if (contrastRatio(hex, under) >= need || contrastRatio(srgbHex(was.color.srgb), wasUnder) < FAINT) return
        setSrgb(color, contrastRatio(INK, under) >= contrastRatio(WHITE, under) ? INK : WHITE)
      }
      fixes++
    }))
    // The last line stands half on its underline: a brand tone close to the text's own is lightened or darkened until it reads.
    const last = node.content[node.content.length - 1].runs[0]?.style.fill
    if (!highlight || filled || highlight.type !== 'shape' || highlight.fill.type !== 'solid' || last?.type !== 'solid') return
    const line = highlight.fill.color.srgb
    const ink = srgbHex(last.color.srgb)
    if (!changed.has(srgbHex(line)) || contrastRatio(ink, srgbHex(line)) >= 3) return
    const away = luminance(ink) < 0.18 ? 1 : 0
    const [h, l, s] = toHls(rgb(srgbHex(line)))
    for (let step = 1; step <= 20 && contrastRatio(ink, srgbHex(line)) < 3; step++) setSrgb(line, toHex(fromHls([h, l + (away - l) * step / 20, s])))
    fixes++
  }))
  return fixes
}

/** `doc` of set `slug` in the brand's colours, text made readable again; a copy, the original is untouched. */
export function applyBrandColors(doc: DesignDoc, slug: string, tint: BrandTint): { doc: DesignDoc; fixes: number } {
  const swaps = brandSwaps(slug, tint)
  if (swaps.size === 0) return { doc, fixes: 0 }
  const copy = structuredClone(doc)
  swapColors(copy.pages, swaps)
  return { doc: copy, fixes: fixContrast(copy, doc, new Set(swaps.values()), tint) }
}
