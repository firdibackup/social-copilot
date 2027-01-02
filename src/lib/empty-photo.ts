/*
 * A template page that got no photo at all ("Tanpa foto", an empty library, a picture the AI could not make): never the
 * grey box of an empty slot. Where the words hold the page by themselves it becomes a text card; else the slot takes a
 * colour of the page, which is the brand's once the template was tinted, and stays a place for a photo in the editor.
 */
import { textCardPage } from './boost-layout'
import { walkNodes, type Color, type DesignNode, type DesignPage, type Paint } from './design-doc'
import { photoSpots } from './template-photos'

/** Part of the page's height: a gap between the words above this says "something is missing here". */
const HOLE = 0.36
const TOP_HOLE = 0.5

const within = (node: DesignNode, other: DesignNode) => node.transform.x >= other.transform.x && node.transform.y >= other.transform.y
  && node.transform.x + node.size.width <= other.transform.x + other.size.width && node.transform.y + node.size.height <= other.transform.y + other.size.height
const covers = (node: DesignNode, page: DesignPage) => node.size.width >= page.width && node.size.height >= page.height

function hasHole(page: DesignPage): boolean {
  const texts = walkNodes(page.children).filter(node => node.type === 'text').sort((one, other) => one.transform.y - other.transform.y)
  let end = -Infinity
  return texts.some(node => {
    const { y } = node.transform
    const hole = end === -Infinity ? y > page.height * TOP_HOLE : y - end > page.height * HOLE
    end = Math.max(end, y + node.size.height)
    return hole
  })
}

const chroma = ({ srgb: { r, g, b } }: Color) => Math.max(r, g, b) - Math.min(r, g, b)
const apart = (one: Color, other: Color) => Math.max(...(['r', 'g', 'b'] as const).map(part => Math.abs(one.srgb[part] - other.srgb[part])))
const opaque = (color: Color): Color => ({ srgb: { ...color.srgb, a: 1 } })
const colorsOf = (paint: Paint): Color[] => paint.type === 'solid' ? [paint.color] : paint.type === 'gradient' ? paint.stops.map(stop => stop.color) : []

/** Behind the whole page: the shade that lay over the photo, made solid, since the words were set for it. */
function behindColor(page: DesignPage): Color | null {
  const shades = page.children.flatMap(node => node.type === 'shape' && node.fill.type === 'gradient' && node.size.width >= page.width * 0.5
    && node.fill.stops.some(stop => stop.color.srgb.a < 1) ? node.fill.stops.map(stop => stop.color) : [])
  const strongest = shades.reduce<Color | null>((best, color) => !best || color.srgb.a > best.srgb.a ? color : best, null)
  return strongest && strongest.srgb.a >= 0.5 ? opaque(strongest) : colorsOf(page.background)[0] ?? null
}

/** Whether a see-through shade lies on the slot: it fades into the colour behind the words, so another colour here is a bright patch. */
const shaded = (slot: DesignNode, page: DesignPage) => page.children.some(node => node.type === 'shape' && node.fill.type === 'gradient'
  && node.fill.stops.some(stop => stop.color.srgb.a < 1) && node.transform.y < slot.transform.y + slot.size.height && node.transform.y + node.size.height > slot.transform.y)

/** In a frame on the page: the most colourful one the page uses that stands out from what is behind it. Paler than that, it would look like a slot still waiting. */
function frameColor(page: DesignPage, slots: ReadonlySet<string>, behind: Color): Color {
  const used = walkNodes(page.children).filter(node => !slots.has(node.id)).flatMap(node =>
    node.type === 'shape' ? colorsOf(node.fill) : node.type === 'text' ? node.content.flatMap(line => line.runs.flatMap(run => colorsOf(run.style.fill))) : [])
  return used.filter(color => color.srgb.a >= 0.9 && apart(color, behind) >= 0.25 && chroma(color) >= chroma(behind))
    .reduce<Color | null>((best, color) => !best || chroma(color) > chroma(best) ? color : best, null) ?? behind
}

/** Words set straight on the photo, without a label or panel of their own under them. */
function wordsOn(slot: DesignNode, page: DesignPage, slots: ReadonlySet<string>): boolean {
  const nodes = walkNodes(page.children)
  return nodes.some(text => text.type === 'text' && within(text, slot)
    && !nodes.some(node => node.type === 'shape' && !slots.has(node.id) && node.fill.type === 'solid' && node.fill.color.srgb.a >= 0.7 && within(text, node)))
}

/** Frosted glass without a picture behind it is only a grey box: the panel takes its own colour in full. */
function solidPanels(page: DesignPage): DesignPage {
  for (const node of walkNodes(page.children)) {
    if (node.type === 'shape' && node.fill.type === 'solid' && node.fill.color.srgb.a >= 0.7) node.fill.color = opaque(node.fill.color)
  }
  return page
}

/** `page` without any photo on it. */
export function withoutPhotos(page: DesignPage): DesignPage {
  const { places, echoes } = photoSpots({ pages: [page] })
  if (places.length === 0) return page
  const slots = new Set([...places, ...echoes])
  const nodes = page.children.filter(node => places.includes(node.id))
  if (nodes.length === places.length && nodes.every(node => !covers(node, page) && node.size.width >= page.width / 2)) {
    const card = solidPanels(structuredClone(textCardPage(page, [...slots])))
    if (!hasHole(card)) return card
  }
  const behind = behindColor(page) ?? { srgb: { r: 1, g: 1, b: 1, a: 1 } }
  const frame = frameColor(page, slots, behind)
  const filled = solidPanels(structuredClone(page))
  for (const node of walkNodes(filled.children)) {
    if (node.type === 'shape' && slots.has(node.id)) node.fill = { type: 'solid', color: echoes.includes(node.id) || covers(node, page) || shaded(node, page) || wordsOn(node, page, slots) ? behind : frame }
  }
  return filled
}
