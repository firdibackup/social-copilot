import { demoPhotoUrl, isDemoPhoto, setPhotos, TEMPLATE_SETS, withPhotos, type DemoPhoto, type TemplateSet } from '@/content/templates'
import type { DesignDoc } from '@/lib/design-doc'
import { layerImageUrl } from '@/lib/layer-doc'
import { uploadLayerImageAction } from '@/app/(app)/buat/layer-actions'

/** Galleries show each set with its demo photos in the slots, as it opens after "Pakai template". */
const DEMO = 'demo:'
const PREVIEWS = new Map(TEMPLATE_SETS.map(set => [set.slug, withPhotos(set, photo => `${DEMO}${photo}`)]))
export const setPreview = (set: TemplateSet): DesignDoc => PREVIEWS.get(set.slug) ?? set.doc
/** Where a preview's image lives: demo photos are static files, anything else is the owner's image. */
export function previewImageUrl(id: string): string {
  const photo = id.startsWith(DEMO) ? id.slice(DEMO.length) : null
  return photo && isDemoPhoto(photo) ? demoPhotoUrl(photo) : layerImageUrl(id)
}

/**
 * Stores each demo photo a set uses as the owner's own layer image (as an upload would), so a copied set opens with
 * its photos and they stay in place after saving. Each photo is uploaded once even when several slots show it.
 */
export async function uploadSetPhotos(set: TemplateSet): Promise<{ photos: Record<DemoPhoto, string> } | { error: string }> {
  const photos = {} as Record<DemoPhoto, string>
  for (const photo of setPhotos(set)) {
    const response = await fetch(demoPhotoUrl(photo))
    if (!response.ok) throw new Error('demo_photo_unavailable')
    const blob = await response.blob()
    const bitmap = await createImageBitmap(blob)
    const form = new FormData()
    form.set('file', blob, `${photo}.jpg`)
    form.set('width', String(bitmap.width))
    form.set('height', String(bitmap.height))
    bitmap.close()
    const result = await uploadLayerImageAction(form)
    if ('error' in result) return result
    photos[photo] = result.assetId
  }
  return { photos }
}
