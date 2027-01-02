import { designAssetIds, walkNodes, type DesignDoc, type DesignNode, type DesignPage, type ShapeNode } from './design-doc'
import type { ScriptPhotos } from './slide-photos'

/** One of the owner's photos a template slot may take: its tags and its product's name say what it shows. */
export interface SlotPhoto {
  id: string
  tags: readonly string[]
  product: string | null
}

/**
 * A slot for a picture without a background, shown whole. No set has one any more; designs saved from the sets that did
 * still do. It is not a photo slot, so the owner's photos and AI photos never land in it.
 */
export const isCutout = (node: DesignNode) => node.type === 'shape' && node.data?.carousely?.role === 'cutout'

/** A slot's picture: a photo fills it, a cutout is shown whole. */
export const slotFill = (node: ShapeNode, assetId: string): ShapeNode['fill'] =>
  ({ type: 'image', assetId, fit: isCutout(node) ? 'contain' : 'cover' })

const LINE_KINDS = new Set(['line', 'arrow'])
const words = (text: string) => new Set(text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [])

/** Where a page shows photos: `places`, the main one first, each take their own; `echoes` lie behind and repeat the main one. */
export interface PhotoSpots { places: string[]; echoes: string[] }

/** The photo slots of a page by what they are for. A blurred slot, or one behind the whole page, is an echo beside another slot. */
export function photoSpots(doc: Pick<DesignDoc, 'pages'>, pageIndex = 0): PhotoSpots {
  const page = doc.pages[pageIndex]
  const slots = page ? photoSlots(page) : []
  const behind = (node: DesignNode) => !!node.effects?.some((effect) => effect.kind === 'blur')
    || (node.size.width >= page.width && node.size.height >= page.height)
  const front = slots.filter((node) => !behind(node))
  const places = front.length > 0 ? front : slots.slice(0, 1)
  return { places: places.map((node) => node.id), echoes: slots.filter((node) => !places.includes(node)).map((node) => node.id) }
}

/** `found` (photos by place) on every spot of the page: a place left over repeats the page's photos, so none stays empty beside a filled one. */
export function spreadPhotos({ places, echoes }: PhotoSpots, found: Readonly<Record<string, string>>): Record<string, string> {
  const photos = places.flatMap((id) => found[id] ?? [])
  if (photos.length === 0) return {}
  const placed = places.map((id, index) => [id, found[id] ?? photos[index % photos.length]])
  return Object.fromEntries([...placed, ...echoes.map((id) => [id, placed[0][1]])])
}

/** A slide's photos in their order, the first on the main place. */
export const fillSpots = (spots: PhotoSpots, photos: readonly string[]) =>
  spreadPhotos(spots, Object.fromEntries(spots.places.flatMap((id, index) => (photos[index] ? [[id, photos[index]]] : []))))

/**
 * The owner's photos for a filled template's photo slots, one map per page by node id (a repeated page keeps its
 * template's node ids, so each page has its own photos). Each slot takes the unused photo whose tags
 * (and product name) share the most words with its page's text, then with the whole script; ties keep the library's
 * order (newest first). Only a photo that shares a word is used, on one page; a page nothing fits stays empty. A page whose picture the owner described (`visuals`) takes only a
 * photo that shows two thirds of that description: for "kucing putih menatap cangkir kopi", a photo of iced coffee is wrong.
 */
export function pickSlotPhotos(doc: DesignDoc, photos: readonly SlotPhoto[], script: string, visuals: readonly (string | undefined)[] = []): Record<string, string>[] {
  const scriptWords = words(script)
  const photoWords = photos.map((photo) => words([...photo.tags, photo.product ?? ''].join(' ')))
  const used = new Set<number>()
  return doc.pages.map((page, at) => {
    const asked = visuals[at] ? new Set([...words(visuals[at])].filter((word) => word.length >= 3)) : null
    const chosen: Record<string, string> = {}
    const nodes = walkNodes(page.children)
    const pageWords = asked ?? words(nodes.flatMap((node) => node.type === 'text' ? node.content.flatMap((line) => line.runs.map((run) => run.text)) : []).join(' '))
    const spots = photoSpots(doc, at)
    for (const id of spots.places) {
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
        if (asked && (onPage === 0 || onPage < asked.size * 2 / 3)) return
        const score = onPage * 100 + inScript
        if (score > bestScore) {
          best = index
          bestScore = score
        }
      })
      // An unrelated photo (es kopi on a WhatsApp outage story) is worse than an empty slot the owner fills.
      if (best < 0 || bestScore < 1) continue
      used.add(best)
      chosen[id] = photos[best].id
    }
    return spreadPhotos(spots, chosen)
  })
}

/** The photos settled on a script's slide; null for a page that may still take any photo. */
export const settledPhotos = ({ photos }: { photos?: ScriptPhotos }): string[] | null =>
  !photos || (photos.by === 'auto' && photos.list.length === 0) ? null : photos.list.map((photo) => photo.id)

/** `doc` with each page's own photos (`pages[i]`, asset ids by slot) drawn in its slots. */
export function placePagePhotos(doc: DesignDoc, pages: readonly Readonly<Record<string, string>>[]): DesignDoc {
  return { ...doc, pages: doc.pages.map((page, index) => placeOwnPhotos({ ...doc, pages: [page] }, pages[index] ?? {}).pages[0]) }
}

const photoSlots = (page: DesignPage) =>
  walkNodes(page.children).filter((node) => node.type === 'shape' && node.data?.carousely?.role === 'photo' && !LINE_KINDS.has(node.kind))

/** The photo slots of a page, in drawing order; photoSpots says which photo each takes. */
export const photoSlotIds = (doc: DesignDoc, pageIndex = 0): string[] => {
  const page = doc.pages[pageIndex]
  return page ? photoSlots(page).map((node) => node.id) : []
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
