import { isUnderline, marksLastLine } from '@/lib/design-canvas'
import { designAssetIds, walkNodes, type DesignDoc } from '@/lib/design-doc'
import type { PageFit } from '@/lib/template-fill'
import type { TemplateKind } from '@/lib/template-pick'
import { slotFill } from '@/lib/template-photos'
import kabarTerkini from './kabar-terkini.json'
import sorotMalam from './sorot-malam.json'
import labelTegas from './label-tegas.json'
import editorialSerif from './editorial-serif.json'
import kartuKaca from './kartu-kaca.json'
import kutipanTokoh from './kutipan-tokoh.json'
import angkaBicara from './angka-bicara.json'
import fotoBelah from './foto-belah.json'
import daftarRapi from './daftar-rapi.json'
import etalaseProduk from './etalase-produk.json'
import { SET_3, SET_3_PHOTOS } from './set-3'
import { SET_4, SET_4_PHOTOS } from './set-4'

/** AI-made demo photos (no real people or logos) in public/templates/demo, JPEG of at most 1080×1350. */
export const DEMO_PHOTOS = ['foto-aren', 'foto-biji', 'foto-botol', 'foto-cheers', 'foto-eskopi', 'foto-interior', 'foto-jendela', 'foto-kerja', 'foto-loyang', 'foto-oat', 'foto-pagi', 'foto-pemilik', 'foto-sangrai', 'foto-sarapan', 'foto-v60', ...SET_3_PHOTOS, ...SET_4_PHOTOS] as const
export type DemoPhoto = (typeof DEMO_PHOTOS)[number]
export const demoPhotoUrl = (photo: DemoPhoto) => `/templates/demo/${photo}.jpg`
export const isDemoPhoto = (value: unknown): value is DemoPhoto => (DEMO_PHOTOS as readonly unknown[]).includes(value)

/**
 * Ready-made multi-page sets for the /template gallery. Each file is one DesignDoc (1–10 pages, 1080×1350) with no
 * assets: photo slots are shapes with role 'photo'. `photos` names the demo photo for each slot (by node id); the
 * gallery shows it and "Pakai template" stores it as the owner's image, so a set opens complete. Every page is copied
 * with fresh ids. Layouts follow common patterns (news card, glass card, quote, split photo); none copies a competitor.
 */
export interface TemplateSet {
  slug: string
  name: { id: string; en: string }
  description: { id: string; en: string }
  /** What the set is for, its best use first; the pickers filter by it. */
  kinds: readonly TemplateKind[]
  /** The line of business it is drawn for (Olahraga, Berita…), shown before its kinds; absent for sets any business can use. */
  field?: { id: string; en: string }
  doc: DesignDoc
  photos: Readonly<Record<string, DemoPhoto>>
  /** Pages drawn for one kind of slide only (a table, a bracket, a map) and the words a slide needs to use them. */
  fit?: PageFit
  /** Demo photos in no slot: a page drawn twice in one carousel shows one of these the second time. */
  spare?: readonly DemoPhoto[]
}

export const TEMPLATE_SETS: readonly TemplateSet[] = [
  { slug: 'kabar-terkini', kinds: ['berita'], doc: kabarTerkini as DesignDoc,
    photos: { '89dfb89a-d2d5-4da0-a1c0-ac7e24a2c886': 'foto-jendela', '0a21001d-8e77-4fa1-82a1-6f46e9b04f32': 'foto-aren', 'def6c040-7cb2-4d31-845f-6b016bb8458b': 'foto-pagi' },
    name: { id: 'Kabar terkini', en: 'Latest news' },
    description: { id: 'Foto memudar ke latar, label kategori dan kartu judul putih. Cocok untuk info dan pengumuman.', en: 'Photo fading into the background with a tag and a white headline card. For news and announcements.' } },
  { slug: 'sorot-malam', kinds: ['berita', 'cerita'], doc: sorotMalam as DesignDoc,
    photos: { '5810692e-87a8-4e6e-b9df-e8b209ca1a13': 'foto-biji', '31d79ecf-8150-4d0e-9120-cc7f31e51a49': 'foto-sangrai', 'b1d53a0e-6c1f-4d0b-9f0c-5a7c2f6e8d14': 'foto-v60' },
    name: { id: 'Sorot malam', en: 'Night spotlight' },
    description: { id: 'Foto penuh bernuansa gelap dengan aksen amber dan judul serif. Kesan sinematik untuk cerita.', en: 'Full dark photo with amber accents and a serif headline. Cinematic, for stories.' } },
  { slug: 'label-tegas', kinds: ['promo'], doc: labelTegas as DesignDoc,
    photos: { 'fff6e836-1006-4226-b294-86711edc76fc': 'foto-eskopi', '0cfb68d5-ea1e-40b8-a423-4e96e3ac986f': 'foto-loyang', '7756c106-938b-44e9-8084-f2cf05ad0594': 'foto-cheers' },
    name: { id: 'Label tegas', en: 'Bold label' },
    description: { id: 'Foto penuh dengan label oranye yang tegas. Cocok untuk promo dan pengumuman cepat.', en: 'Full photo with bold orange labels. Made for promos and quick announcements.' } },
  { slug: 'editorial-serif', kinds: ['cerita', 'kutipan'], doc: editorialSerif as DesignDoc,
    photos: { 'acc079ff-9e28-4992-836c-28e8774b92c2': 'foto-sarapan' },
    name: { id: 'Editorial serif', en: 'Editorial serif' },
    description: { id: 'Gaya majalah: serif elegan, banyak ruang putih, satu foto yang memudar.', en: 'Magazine style: elegant serif, generous white space and one fading photo.' } },
  { slug: 'kartu-kaca', kinds: ['tips', 'data'], doc: kartuKaca as DesignDoc,
    photos: { '7dbd6ca1-5e5d-4e63-a465-d8717c17b99c': 'foto-interior', 'e5b75547-c3d6-4326-96ed-a10a4e2c7d16': 'foto-kerja', '95bdb2de-f85c-4c83-93f6-f94cee63b893': 'foto-interior', '73ae4c94-e855-499b-b064-0888157a114a': 'foto-pagi', '57cafa07-8aae-48e4-803c-9f529852e9eb': 'foto-interior' },
    name: { id: 'Kartu kaca', en: 'Glass card' },
    description: { id: 'Latar foto yang di-blur dengan kartu kaca buram di atasnya. Lembut dan modern.', en: 'Blurred photo background with a frosted glass card on top. Soft and modern.' } },
  { slug: 'kutipan-tokoh', kinds: ['kutipan'], doc: kutipanTokoh as DesignDoc,
    photos: { 'e73bc4ac-fcac-429b-8169-a416de326d94': 'foto-pemilik' },
    name: { id: 'Kutipan tokoh', en: 'Featured quote' },
    description: { id: 'Kutipan besar bernuansa terakota, nama dan foto kecil. Untuk testimoni asli atau kata pemilik.', en: 'Large terracotta quote with a name and small photo. For real testimonials or owner words.' } },
  { slug: 'angka-bicara', kinds: ['data'], doc: angkaBicara as DesignDoc,
    photos: {},
    name: { id: 'Angka bicara', en: 'Numbers talk' },
    description: { id: 'Angka besar sebagai pusat perhatian, tanpa foto. Untuk data, hasil, dan pencapaian.', en: 'One big number as the focal point, no photo. For data, results and milestones.' } },
  { slug: 'foto-belah', kinds: ['tips', 'cerita'], doc: fotoBelah as DesignDoc,
    photos: { 'ef6d0dec-738c-444f-8a96-b595017c5bf1': 'foto-jendela', 'eff54d52-4322-4600-ae9e-8a1e464803a2': 'foto-oat', 'e0f3aa7b-34f4-4d5e-a67f-1a5ce0e37e71': 'foto-pemilik' },
    name: { id: 'Foto belah', en: 'Split photo' },
    description: { id: 'Halaman dibelah foto dan teks, krem dan hijau zaitun. Rapi untuk panduan langkah demi langkah.', en: 'Page split between photo and text in cream and olive. Tidy for step-by-step guides.' } },
  { slug: 'daftar-rapi', kinds: ['tips'], doc: daftarRapi as DesignDoc,
    photos: { 'a6de35ae-42a4-4d1a-9c2c-22e1870c9d45': 'foto-v60' },
    name: { id: 'Daftar rapi', en: 'Neat list' },
    description: { id: 'Hitam-putih dengan satu aksen biru, nomor langkah besar. Cepat dipakai untuk tips dan checklist.', en: 'Black and white with one blue accent and big step numbers. Quick for tips and checklists.' } },
  { slug: 'etalase-produk', kinds: ['promo'], doc: etalaseProduk as DesignDoc,
    photos: { '745f1b34-e84c-43f3-a7e4-3b7daf99c3ac': 'foto-botol', '017fe698-6045-417c-91b9-0a61aa45c285': 'foto-aren' },
    name: { id: 'Etalase produk', en: 'Product showcase' },
    description: { id: 'Foto produk memudar ke kuning hangat, lencana harga oranye, penutup ajakan pesan.', en: 'Product photo fading into warm yellow, an orange price badge and an order close.' } },
  ...SET_3,
  ...SET_4,
]

/** Sets waiting for a redesign: not in the galleries nor picked by AI, but drafts already made with them keep working. */
const HELD: ReadonlySet<string> = new Set(['arena-lime', 'sorot-navy', 'data-bicara', 'pasar-hari-ini'])
/** The sets the owner can choose. */
export const OFFERED_SETS = TEMPLATE_SETS.filter(set => !HELD.has(set.slug))

export const templateSet = (slug: string) => TEMPLATE_SETS.find(set => set.slug === slug) ?? null

let textRoles: Map<string, string> | null = null
/** The role (judul, isi, subjudul, lainnya…) of a text box of any set by its id, which its slide layers keep; null for others. */
export function templateTextRole(id: string): string | null {
  textRoles ??= new Map(TEMPLATE_SETS.flatMap(set => set.doc.pages.flatMap(page => walkNodes(page.children)))
    .flatMap(node => node.type === 'text' && typeof node.data?.carousely?.role === 'string' ? [[node.id, node.data.carousely.role] as const] : []))
  return textRoles.get(id) ?? null
}

/** A shape sized to a text box's words: a label's or button's box, or a highlight or underline on its last line. */
export interface TemplateHug { shapeId: string; fits: 'box' | 'highlight' | 'underline' }

let hugs: Map<string, TemplateHug> | null = null
/** The shape that hugs a text box of any set, by the box's id; both ids are kept by the slide's layers. */
export function templateHug(textId: string): TemplateHug | null {
  hugs ??= new Map(TEMPLATE_SETS.flatMap(set => set.doc.pages).flatMap(page => page.children.flatMap(shape => {
    const id = shape.type === 'shape' ? shape.data?.carousely?.hug?.textId : undefined
    const text = page.children.find(node => node.id === id)
    if (shape.type !== 'shape' || text?.type !== 'text') return []
    return [[text.id, { shapeId: shape.id, fits: !marksLastLine(shape, text) ? 'box' : isUnderline(shape, text) ? 'underline' : 'highlight' }] as const]
  })))
  return hugs.get(textId) ?? null
}

/**
 * The demo photo of each slot, slide by slide, for the set's `pages` in a carousel: a page drawn again takes a photo
 * this carousel has not shown yet (a spare, or one of the set's photos on no other slide) rather than repeat one.
 */
export function slidePhotos(set: TemplateSet, pages: readonly number[]): Record<string, DemoPhoto>[] {
  const slots = (page: number) => walkNodes(set.doc.pages[page]?.children ?? []).flatMap(node => set.photos[node.id] ? [node.id] : [])
  const shown = new Set(pages.flatMap(page => slots(page).map(id => set.photos[id])))
  const fresh = [...(set.spare ?? []), ...setPhotos(set)].filter(photo => !shown.has(photo))
  const seen = new Set<number>()
  return pages.map(page => {
    const again = seen.has(page)
    seen.add(page)
    return Object.fromEntries(slots(page).map(id => {
      const photo = again ? fresh.shift() : undefined
      if (photo) shown.add(photo)
      return [id, photo ?? set.photos[id]]
    }))
  })
}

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
    if (photo && node.type === 'shape') node.fill = slotFill(node, assetOf(photo))
  }
  doc.assets = designAssetIds(doc).map(id => ({ id, kind: 'image' }))
  return doc
}
