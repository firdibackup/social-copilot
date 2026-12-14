import { walkNodes, type DesignDoc } from './design-doc'

/** One of the owner's photos a template slot may take: its tags and its product's name say what it shows. */
export interface SlotPhoto {
  id: string
  tags: readonly string[]
  product: string | null
}

const LINE_KINDS = new Set(['line', 'arrow'])
const words = (text: string) => new Set(text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [])

/**
 * The owner's photos for a filled template's photo slots, by node id. Each slot takes the unused photo whose tags
 * (and product name) share the most words with its page's text, then with the whole script; ties keep the library's
 * order (newest first). A photo fills one slot only, so with fewer photos than slots the rest stay empty for the
 * owner (the editor marks them "Tambah foto").
 */
export function pickSlotPhotos(doc: DesignDoc, photos: readonly SlotPhoto[], script: string): Record<string, string> {
  const scriptWords = words(script)
  const photoWords = photos.map((photo) => words([...photo.tags, photo.product ?? ''].join(' ')))
  const used = new Set<number>()
  const chosen: Record<string, string> = {}
  for (const page of doc.pages) {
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
      if (best < 0) return chosen
      used.add(best)
      chosen[node.id] = photos[best].id
    }
  }
  return chosen
}
