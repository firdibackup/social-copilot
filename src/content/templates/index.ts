import type { DesignDoc } from '@/lib/design-doc'
import type { StarterCategory } from '@/lib/starter-templates'
import ceritaFoto from './cerita-foto.json'
import tipsBernomor from './tips-bernomor.json'

/**
 * Ready-made multi-page sets for the /template gallery. Each file is one DesignDoc (1–10 pages, 1080×1350) with no
 * assets: photo slots are shapes with role 'photo'. "Use template" copies every page with fresh ids.
 */
export interface TemplateSet {
  slug: string
  name: { id: string; en: string }
  description: { id: string; en: string }
  category: StarterCategory
  doc: DesignDoc
}

export const TEMPLATE_SETS: readonly TemplateSet[] = [
  { slug: 'tips-bernomor', category: 'content', doc: tipsBernomor as DesignDoc,
    name: { id: 'Tips bernomor', en: 'Numbered tips' },
    description: { id: 'Cover judul besar, tiga poin bernomor, lalu ajakan ikuti akun.', en: 'Big-headline cover, three numbered points and a follow call to action.' } },
  { slug: 'cerita-foto', category: 'cover', doc: ceritaFoto as DesignDoc,
    name: { id: 'Cerita foto', en: 'Photo story' },
    description: { id: 'Cover foto yang memudar dengan kartu kaca, kartu tips, lalu ajakan klik link di bio.', en: 'Fading photo cover with a frosted card, a tip card and a link-in-bio close.' } },
]

export const templateSet = (slug: string) => TEMPLATE_SETS.find(set => set.slug === slug) ?? null
