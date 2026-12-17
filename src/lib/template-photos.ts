import { designAssetIds, walkNodes, type DesignDoc, type DesignNode, type ShapeNode } from './design-doc'

/** One of the owner's photos a template slot may take: its tags and its product's name say what it shows. */
export interface SlotPhoto {
  id: string
  tags: readonly string[]
  product: string | null
}

/**
 * A slot for a picture without a background (a person, a house, a 3D object) that belongs to the template's look: shown
 * whole and see-through around it. It is not a photo slot, so the owner's photos and AI photos never land in it; what
 * it shows is decided in template-elements.
 */
export const isCutout = (node: DesignNode) => node.type === 'shape' && node.data?.carousely?.role === 'cutout'

/** Starts the name of an element made for its slide ("Elemen: credit card"); a demo element's starts with "Objek:". */
export const MADE_ELEMENT = 'Elemen: '

export interface Box { x: number; y: number; width: number; height: number }

/** `ratio` (width ÷ height) as large as fits in `room`, standing on its floor (`stand`) or in its middle. */
export function fitIn(room: Box, ratio: number, stand: boolean): Box {
  const width = Math.max(0, Math.min(room.width, room.height * ratio))
  const height = width / ratio
  return { x: room.x + (room.width - width) / 2, y: room.y + (room.height - height) * (stand ? 1 : 0.5), width, height }
}

/** A slot's picture: a photo fills it, a cutout is shown whole. */
export const slotFill = (node: ShapeNode, assetId: string): ShapeNode['fill'] =>
  ({ type: 'image', assetId, fit: isCutout(node) ? 'contain' : 'cover' })

const LINE_KINDS = new Set(['line', 'arrow'])
const words = (text: string) => new Set(text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [])

/**
 * The owner's photos for a filled template's photo slots, one map per page by node id (a repeated page keeps its
 * template's node ids, so each page has its own photos). Each slot takes the unused photo whose tags
 * (and product name) share the most words with its page's text, then with the whole script; ties keep the library's
 * order (newest first). Only a photo that shares a word is used, and each fills one slot: the other slots stay empty
 * for the owner (the editor marks them "Tambah foto").
 */
export function pickSlotPhotos(doc: DesignDoc, photos: readonly SlotPhoto[], script: string): Record<string, string>[] {
  const scriptWords = words(script)
  const photoWords = photos.map((photo) => words([...photo.tags, photo.product ?? ''].join(' ')))
  const used = new Set<number>()
  return doc.pages.map((page) => {
    const chosen: Record<string, string> = {}
    const nodes = walkNodes(page.children)
    const pageWords = words(nodes.flatMap((node) => node.type === 'text' ? node.content.flatMap((line) => line.runs.map((run) => run.text)) : []).join(' '))
    for (const node of nodes) {
      if (node.type !== 'shape' || node.data?.carousely?.role !== 'photo' || LINE_KINDS.has(node.kind)) continue
      let best = -1
      let bestScore = -1
      photoWords.forEach((tags, index) => {
        if (used.has(index)) return
        let onPage = 0
        let inScript = 0
        for (const word of tags) {
          if (word.length < 3) continue
          if (pageWords.has(word)) onPage++
          if (scriptWords.has(word)) inScript++
        }
        const score = onPage * 100 + inScript
        if (score > bestScore) {
          best = index
          bestScore = score
        }
      })
      // An unrelated photo (es kopi on a WhatsApp outage story) is worse than an empty slot the owner fills.
      if (best < 0 || bestScore < 1) continue
      used.add(best)
      chosen[node.id] = photos[best].id
    }
    return chosen
  })
}

/** `doc` with each page's own photos (`pages[i]`, asset ids by slot) drawn in its slots. */
export function placePagePhotos(doc: DesignDoc, pages: readonly Readonly<Record<string, string>>[]): DesignDoc {
  return { ...doc, pages: doc.pages.map((page, index) => placeOwnPhotos({ ...doc, pages: [page] }, pages[index] ?? {}).pages[0]) }
}

/** The photo slots of a page, in drawing order: where Ganti template puts the slide's own photos back. */
export function photoSlotIds(doc: DesignDoc, pageIndex = 0): string[] {
  return walkNodes(doc.pages[pageIndex]?.children ?? [])
    .filter((node) => node.type === 'shape' && node.data?.carousely?.role === 'photo' && !LINE_KINDS.has(node.kind))
    .map((node) => node.id)
}

/** Whether the cover has a real photo area (not just a small portrait): where an image attached in Buat goes. */
export function coverTakesPhoto(doc: DesignDoc): boolean {
  const slots = new Set(photoSlotIds(doc))
  return walkNodes(doc.pages[0]?.children ?? []).some((node) => slots.has(node.id) && node.size.width >= doc.pages[0].width / 2)
}

/** `doc` with the owner's photos (asset ids by slot) drawn in their slots, for the preview and the slide image. */
export function placeOwnPhotos(doc: DesignDoc, own: Readonly<Record<string, string>>): DesignDoc {
  if (!Object.keys(own).length) return doc
  const placed = structuredClone(doc)
  for (const node of placed.pages.flatMap((page) => walkNodes(page.children))) {
    const assetId = own[node.id]
    if (assetId && node.type === 'shape') node.fill = slotFill(node, assetId)
  }
  placed.assets = designAssetIds(placed).map((id) => ({ id, kind: 'image' as const }))
  return placed
}

/**
 * A page's cutouts (`doc`'s first page) taken by the elements another slide already has, the biggest in the biggest
 * and each in its own shape: which picture each takes, by node id. Cutouts left over stay without one.
 */
export function carryElements(doc: DesignDoc, elements: readonly { assetId: string; w: number; h: number }[]): { doc: DesignDoc; pictures: Record<string, string> } {
  const area = (node: DesignNode) => node.size.width * node.size.height
  const placed = structuredClone(doc)
  const nodes = walkNodes(placed.pages[0].children).filter(isCutout).sort((a, b) => area(b) - area(a))
  const pictures: Record<string, string> = {}
  for (const [index, element] of [...elements].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, nodes.length).entries()) {
    const node = nodes[index]
    const box = fitIn({ x: node.transform.x, y: node.transform.y, ...node.size }, element.w / element.h, true)
    node.transform = { ...node.transform, x: box.x, y: box.y }
    node.size = { width: box.width, height: box.height }
    node.name = MADE_ELEMENT.trim()
    pictures[node.id] = element.assetId
  }
  return { doc: placed, pictures }
}
