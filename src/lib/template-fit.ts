import { layoutDesignText } from './design-canvas'
import type { DesignNode, DesignPage, TextNode } from './design-doc'
import { clipClause } from './script-options'
import { setText } from './template-fill'

/** Room kept to the page's edge and to whatever stands beside a box made wider. */
const EDGE = 40
const GAP = 16

const words = (node: TextNode) => node.content.map(paragraph => paragraph.runs.map(run => run.text).join('')).join('\n')

const rect = (node: DesignNode) => ({ left: node.transform.x, top: node.transform.y,
  right: node.transform.x + node.size.width * node.transform.scaleX, bottom: node.transform.y + node.size.height * node.transform.scaleY })

/**
 * The page with every text that may shrink, and still doesn't fit its box at its smallest size, made to fit: one line
 * that is only too wide (a long username) gets a wider box where the page is empty beside it, anything else ends at
 * its last sentence or clause that fits. Type is never drawn smaller than a phone can show. Call before `hugShapes`.
 */
export function fitWords(ctx: CanvasRenderingContext2D, page: DesignPage, familyOf: (name: string) => string): DesignPage {
  const smallest = (node: TextNode) => layoutDesignText(ctx, node, familyOf, 0)
  const fits = (node: TextNode) => {
    const lines = smallest(node)
    return (lines.length === 1 || lines.reduce((sum, line) => sum + line.height, 0) <= node.box.height + 1) && lines.every(line => line.width <= node.box.width && !line.broken)
  }
  const fit = (node: DesignNode): DesignNode => {
    if (node.type === 'group') return { ...node, children: node.children.map(fit) }
    if (node.type !== 'text' || node.hidden || !node.box.autoFit.enabled || !words(node).trim() || fits(node)) return node
    const oneLine = !words(node).includes('\n') && smallest(node)[0].height * 2 > node.box.height
    const wide = oneLine && page.children.includes(node) ? widened(node) : node
    if (fits(wide)) return wide
    const text = words(node)
    // A name or handle stays whole, on a second line if need be: half a handle is someone else's.
    if (!/\s/.test(text.trim())) return wide
    for (const end of [...text.matchAll(/[.!?](?=\s)|\n/g)].map(match => match.index + 1).reverse()) {
      const shorter = setText(wide, text.slice(0, end).trimEnd())
      if (fits(shorter)) return shorter
    }
    for (let length = Array.from(text).length - 1; length > 0; length--) {
      const shorter = setText(wide, clipClause(text, length))
      if (fits(shorter)) return shorter
    }
    return wide
  }
  const widened = (node: TextNode): TextNode => {
    const { align } = node.content[0].style
    const own = rect(node)
    const free = { left: EDGE, right: page.width - EDGE }
    for (const other of page.children) {
      if (other === node || other.hidden || (other.type === 'shape' && other.data?.carousely?.hug?.textId === node.id)) continue
      const box = rect(other)
      if (box.bottom <= own.top || box.top >= own.bottom) continue
      // What the box stands on holds it: a card or a pill, not the page's own picture.
      if (box.left <= own.left && box.right >= own.right) {
        free.left = Math.max(free.left, box.left + GAP)
        free.right = Math.min(free.right, box.right - GAP)
      } else if (box.left >= own.right) free.right = Math.min(free.right, box.left - GAP)
      else if (box.right <= own.left) free.left = Math.max(free.left, box.right + GAP)
    }
    const line = Math.max(...layoutDesignText(ctx, { ...node, box: { ...node.box, width: page.width } }, familyOf, 0).map(item => item.width)) + 2
    const center = (own.left + own.right) / 2
    const room = align === 'left' ? free.right - own.left : align === 'right' ? own.right - free.left : 2 * Math.min(center - free.left, free.right - center)
    const width = Math.max(node.box.width, Math.min(line, room))
    const x = align === 'left' ? own.left : align === 'right' ? own.right - width : center - width / 2
    return { ...node, transform: { ...node.transform, x }, size: { ...node.size, width }, box: { ...node.box, width } }
  }
  return { ...page, children: page.children.map(fit) }
}
