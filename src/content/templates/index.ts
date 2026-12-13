import { designAssetIds, walkNodes, type DesignDoc } from '@/lib/design-doc'
import type { StarterCategory } from '@/lib/starter-templates'
import ceritaFoto from './cerita-foto.json'
import tipsBernomor from './tips-bernomor.json'

/** AI-made demo photos (no real people or logos) in public/templates/demo, 1080×1350 JPEG. */
export const DEMO_PHOTOS = ['foto-barista', 'foto-biji', 'foto-eskopi', 'foto-hp', 'foto-interior', 'foto-jendela',
  'foto-pemilik', 'foto-sarapan'] as const
export type DemoPhoto = (typeof DEMO_PHOTOS)[number]
export const demoPhotoUrl = (photo: DemoPhoto) => `/templates/demo/${photo}.jpg`
export const isDemoPhoto = (value: unknown): value is DemoPhoto => (DEMO_PHOTOS as readonly unknown[]).includes(value)

/**
 * Ready-made multi-page sets for the /template gallery. Each file is one DesignDoc (1–10 pages, 1080×1350) with no
 * assets: photo slots are shapes with role 'photo'. `photos` names the demo photo for each slot (by node id); the
 * gallery shows it and "Pakai template" stores it as the owner's image, so a set opens complete. Every page is copied
 * with fresh ids.
 */
export interface TemplateSet {
  slug: string
  name: { id: string; en: string }
  description: { id: string; en: string }
  category: StarterCategory
  doc: DesignDoc
  photos: Readonly<Record<string, DemoPhoto>>
}

export const TEMPLATE_SETS: readonly TemplateSet[] = [
  { slug: 'tips-bernomor', category: 'content', doc: tipsBernomor as DesignDoc, photos: {},
    name: { id: 'Tips bernomor', en: 'Numbered tips' },
    description: { id: 'Cover judul besar, tiga poin bernomor, lalu ajakan ikuti akun.', en: 'Big-headline cover, three numbered points and a follow call to action.' } },
  { slug: 'cerita-foto', category: 'cover', doc: ceritaFoto as DesignDoc,
    photos: { '7e3a0000-0000-4000-8002-000000000003': 'foto-interior' },
    name: { id: 'Cerita foto', en: 'Photo story' },
    description: { id: 'Cover foto yang memudar dengan kartu kaca, kartu tips, lalu ajakan klik link di bio.', en: 'Fading photo cover with a frosted card, a tip card and a link-in-bio close.' } },
]

export const templateSet = (slug: string) => TEMPLATE_SETS.find(set => set.slug === slug) ?? null

/** The demo photos a set uses, each once. */
export const setPhotos = (set: TemplateSet): DemoPhoto[] => [...new Set(Object.values(set.photos))]

/**
 * A copy of the set's document with each mapped photo slot filled by `assetOf(photo)`. Only the fill changes, so the
 * slot keeps its role, size and effects (a fade stays a fade), exactly as when the owner drops an image on it.
 */
export function withPhotos(set: TemplateSet, assetOf: (photo: DemoPhoto) => string): DesignDoc {
  const doc = structuredClone(set.doc)
  for (const node of doc.pages.flatMap(page => walkNodes(page.children))) {
    const photo = set.photos[node.id]
    if (photo && node.type === 'shape') node.fill = { type: 'image', assetId: assetOf(photo), fit: 'cover' }
  }
  doc.assets = designAssetIds(doc).map(id => ({ id, kind: 'image' }))
  return doc
}
