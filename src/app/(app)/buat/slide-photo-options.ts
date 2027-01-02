import type { TemplateSet } from '@/content/templates'
import type { Asset } from '@/lib/assets'
import type { ScriptSlide } from '@/lib/script-options'
import { plainPages, planTemplateFill } from '@/lib/template-fill'
import { photoSpots } from '@/lib/template-photos'
import { matchScriptPhotos, type PhotoGroup } from '@/lib/slide-photos'
import { isBlankSlide } from './script-text'

/** The photos the AI chooses from, in their groups: what listProductGroups (assets.ts) gives the server. */
export function libraryGroups(library: readonly Asset[]): PhotoGroup[] {
  const groups = new Map<string, PhotoGroup>()
  for (const asset of library) {
    if (!asset.groupId || !asset.group || asset.group.category === 'logo' || asset.origin === 'ai' || !asset.isActive) continue
    const group = groups.get(asset.groupId) ?? { id: asset.groupId, title: asset.group.title, photos: [] }
    group.photos.push({ id: asset.id, tags: asset.tags })
    groups.set(asset.groupId, group)
  }
  return [...groups.values()]
}

/** What a photo is called: its group, else its first tag. Among several of one group, the tag says which one it is. */
export function photoName(asset: Asset, groups: readonly PhotoGroup[] = []): string | null {
  const title = asset.group?.title
  if (!title) return asset.tags[0] ?? null
  const several = (groups.find((group) => group.id === asset.groupId)?.photos.length ?? 0) > 1
  const tag = several ? asset.tags.find((item) => item.toLowerCase() !== title.toLowerCase()) : undefined
  return tag ? `${title}, ${tag}` : title
}

/** Every slide with its photos on it, so what the cards show is what there is to change. */
export function withShownPhotos(slides: ScriptSlide[], groups: PhotoGroup[], topic: string): ScriptSlide[] {
  if (slides.every((slide) => slide.photos)) return slides
  return matchScriptPhotos(slides, groups, topic).map((slide) => (slide.photos ? slide : { ...slide, photos: { by: 'auto', list: [] } }))
}

/**
 * The slides as they are sent to be made: exactly the photos the cards show, as the owner's choice, so nothing on the
 * way picks others. A slide without one is drawn by the AI; a photo since deleted is left out, as its card says.
 */
export function settlePhotos(slides: ScriptSlide[], exists: (id: string) => boolean): ScriptSlide[] {
  return slides.map((slide) => (slide.photos ? { ...slide, photos: { by: 'owner', list: slide.photos.list.filter((photo) => exists(photo.id)) } } : slide))
}

/** The library's photos a slide can take, by what the owner types and the kind they picked. A finished slide only as its own kind: among the photos it would be used by mistake. */
export function findPhotos(library: readonly Asset[], query: string, kind: string | null): Asset[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return library.filter((asset) => {
    if (kind === null ? asset.origin === 'ai' : photoKind(asset) !== kind) return false
    const text = [asset.group?.title ?? '', ...asset.tags].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export const photoKind = (asset: Asset) => (asset.origin === 'ai' ? 'ai' : asset.group?.category ?? 'other')

/** How many photos a template has room for on each slide, planned as its job does; a blank slide is not made. */
export function photoPlaces(slides: readonly ScriptSlide[], set: TemplateSet): (number | undefined)[] {
  const made = slides.filter((slide) => !isBlankSlide(slide))
  if (made.length === 0) return []
  const owner = { handle: '', brand: '', website: '' }
  const { pages } = planTemplateFill(set.doc, made.length, owner, made, plainPages(set.doc, set.fit), set.spare?.length ?? 0)
  return slides.map((slide) => (made.includes(slide) ? photoSpots(set.doc, pages[made.indexOf(slide)]).places.length : undefined))
}
