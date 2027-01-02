import { demoPhotoUrl, isDemoPhoto, setPhotos, TEMPLATE_SETS, withPhotos, type DemoPhoto, type TemplateSet } from '@/content/templates'
import { hugShapes, textPieces } from '@/lib/design-canvas'
import { loadPageFonts, renderDesignCanvas } from '@/lib/design-browser'
import type { DesignDoc } from '@/lib/design-doc'
import { toInstagramJpeg, type PreparedImage } from '@/lib/image'
import { layerImageUrl, type LayerDoc } from '@/lib/layer-doc'
import { fitWords } from '@/lib/template-fit'
import { pageBackground, templatePageLayers } from '@/lib/template-slides'
import { uploadLayerImageAction } from './layer-actions'
import { familyOf } from './layer-editor-canvas'

const family = familyOf as (name: string) => string

/** Thumbnails show each set with its demo photos in the slots, as its slides open. */
const DEMO = 'demo:'
const PREVIEWS = new Map(TEMPLATE_SETS.map(set => [set.slug, withPhotos(set, photo => `${DEMO}${photo}`)]))
export const setPreview = (set: TemplateSet): DesignDoc =>
  PREVIEWS.get(set.slug) ?? (Object.keys(set.photos).length ? withPhotos(set, photo => `${DEMO}${photo}`) : set.doc)
/** Where a preview's image lives: demo photos are static files, anything else is the owner's image. */
export function previewImageUrl(id: string): string {
  const photo = id.startsWith(DEMO) ? id.slice(DEMO.length) : null
  return photo && isDemoPhoto(photo) ? demoPhotoUrl(photo) : layerImageUrl(id)
}

/**
 * Stores each demo photo the pages use as the owner's own layer image (as an upload would), so the slides open with
 * their photos and keep them after saving. Each photo is uploaded once even when several slots show it.
 */
async function uploadPhotos(set: TemplateSet, pages: number[]): Promise<{ photos: Partial<Record<DemoPhoto, string>> } | { error: string }> {
  const ids = new Set(pages.flatMap(index => set.doc.pages[index]?.children.map(node => node.id) ?? []))
  const needed = setPhotos(set).filter(photo => Object.entries(set.photos).some(([nodeId, name]) => name === photo && ids.has(nodeId)))
  const photos: Partial<Record<DemoPhoto, string>> = {}
  for (const photo of needed) {
    const response = await fetch(demoPhotoUrl(photo))
    if (!response.ok) throw new Error('demo_photo_unavailable')
    const blob = await response.blob()
    const bitmap = await createImageBitmap(blob)
    const form = new FormData()
    form.set('file', blob, demoPhotoUrl(photo).split('/').at(-1))
    form.set('width', String(bitmap.width))
    form.set('height', String(bitmap.height))
    bitmap.close()
    const result = await uploadLayerImageAction(form)
    if ('error' in result) return result
    photos[photo] = result.assetId
  }
  return { photos }
}

/** "Mulai kosong": one white page of the slide's size, as a set with no photos. */
export function blankSet(width: number, height: number): TemplateSet {
  const id = crypto.randomUUID()
  return { slug: 'kosong', name: { id: 'Kosong', en: 'Blank' }, description: { id: '', en: '' }, kinds: [], photos: {},
    doc: { format: 'carousely.design', schemaVersion: 1, id, title: '', unit: 'px', dpi: 96, assets: [], fonts: [], meta: {},
      pages: [{ id: crypto.randomUUID(), name: '', width, height, background: { type: 'solid', color: { srgb: { r: 1, g: 1, b: 1, a: 1 } } }, children: [] }] } }
}

async function jpeg(canvas: HTMLCanvasElement): Promise<PreparedImage> {
  const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!png) throw new Error('canvas_export_failed')
  return toInstagramJpeg(new File([png], 'slide.png', { type: 'image/png' }))
}

/** One template page ready to become a slide: its layers, the image of its own fill, and the whole page drawn. */
export interface TemplateSlide { doc: LayerDoc; background: PreparedImage; full: PreparedImage }

/**
 * The chosen pages of `set` as slides, their photo slots filled with the demo photos (uploaded as the owner's layer
 * images first), or with the owner's own photos `own` names by slot (already in the doc's fills). Text is measured
 * with the editor's fonts, so the layers line up with the page as designed.
 */
export async function templateSlides(set: TemplateSet, pages: number[], own: Readonly<Record<string, string>> = {}): Promise<{ slides: TemplateSlide[] } | { error: string }> {
  const uploaded = await uploadPhotos(set, pages)
  if ('error' in uploaded) return uploaded
  const preview = setPreview(set)
  const slides: TemplateSlide[] = []
  for (const index of pages) {
    const designed = set.doc.pages[index]
    if (!designed) throw new Error('page_not_found')
    await loadPageFonts(designed, family)
    const context = document.createElement('canvas').getContext('2d')
    if (!context) throw new Error('canvas_unavailable')
    // "Ganti slide ini" puts the slide's own words in the page, so its highlights are sized to them, as in the worker.
    const page = hugShapes(context, fitWords(context, designed, family), family)
    const shown = hugShapes(context, fitWords(context, preview.pages[index], family), family)
    const full = await renderDesignCanvas({ ...preview, pages: [shown] }, 0, family, 1, previewImageUrl)
    const background = await renderDesignCanvas({ ...preview, pages: [pageBackground(shown)] }, 0, family, 1, previewImageUrl)
    const doc = templatePageLayers(page, node => textPieces(context, node, family), nodeId => {
      const photo = set.photos[nodeId]
      return own[nodeId] ?? (photo ? uploaded.photos[photo] : undefined)
    })
    slides.push({ doc, background: await jpeg(background), full: await jpeg(full) })
  }
  return { slides }
}
