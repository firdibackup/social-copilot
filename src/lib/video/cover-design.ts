/**
 * The cover of a Reel, laid out from the first page of a carousel template set, so a profile's Reels and carousels look
 * like one family: same letters, colours, frames and effects, only placed anew on 1080×1920. Pure: the browser draws the
 * preview and the file with it, the worker the covers of new Reels.
 *
 * Instagram shows one cover in four crops, each from the middle: whole (Reels tab), 3:4 in the profile grid, 4:5 and
 * 1:1 in the feed ("we crop the image and use the middle most 1:1 square", IG User Media reference). So every word stays
 * inside that square with a margin, and only pictures, shades and shapes run on to the edges.
 */
import { templateSet, TEMPLATE_SETS } from '@/content/templates'
import { fitText } from '../design-canvas'
import { designAssetIds, type DesignDoc, type DesignNode, type ShapeNode, type TextNode } from '../design-doc'
import { applyBrandColors, type BrandTint } from '../template-brand'
import { setText } from '../template-fill'

export const COVER_SIZE = { width: 1080, height: 1920 } as const
/** The share of the height each crop keeps, from the middle. */
export const COVER_CROPS = { '3:4': 1440, '4:5': 1350, '1:1': 1080 } as const
/** Where words may be: the middle square with a margin. */
export const COVER_SAFE = { left: 72, right: 1008, top: 480, bottom: 1440 } as const

export interface CoverWords { title: string; label: string; support: string; number: string }
export const COVER_WORDS_MAX: Readonly<Record<keyof CoverWords, number>> = { title: 90, label: 24, support: 110, number: 8 }
/** Whose cover it is: the connected username and the brand kit's name, '' when there is none. */
export interface CoverOwner { handle: string; brand: string }

/** The picture behind the words. `focus`: the point that stays in sight where a frame shows only part of it. */
export interface CoverPhoto { id: string; width: number; height: number; focus: { x: number; y: number } }
export interface CoverLook { slug: string; words: CoverWords; owner: CoverOwner; tint: BrandTint | null; photo: CoverPhoto | null }

const WIDTH = COVER_SAFE.right - COVER_SAFE.left
const { left: LEFT, right: RIGHT, top: TOP, bottom: BOTTOM } = COVER_SAFE
const FULL = [0, 0, COVER_SIZE.width, COVER_SIZE.height] as const
/** Height of the line with the owner's name at the bottom. */
const SIGN = 44

type Family = (name: string) => string
type Box = readonly [x: number, y: number, w: number, h: number]
type Letters = { size?: number; min?: number; align?: 'left' | 'center' | 'right'; middle?: true }

/** Places the parts of a template's first page by name; what is never placed is left out. */
class Sheet {
  private readonly parts: Map<string, DesignNode>
  private readonly placed = new Map<string, DesignNode>()

  constructor(nodes: readonly DesignNode[], private readonly ctx: CanvasRenderingContext2D, private readonly family: Family) {
    this.parts = new Map(nodes.map((node) => [node.name, node]))
  }

  shape(name: string, [x, y, width, height]: Box, change: Partial<ShapeNode> = {}): void {
    const node = this.part(name) as ShapeNode
    this.placed.set(name, { ...node, ...change, transform: { ...node.transform, x, y }, size: { width, height } })
  }

  /** `text` in the part's letters, as large as fits `box`; nothing for an empty one. Answers how much of the box it takes. */
  text(name: string, text: string, [x, y, width, height]: Box, { size, min, align, middle }: Letters = {}): { width: number; height: number } {
    if (!text) return { width: 0, height: 0 }
    const part = this.part(name) as TextNode
    const designed = Math.max(...part.content.flatMap((line) => line.runs.map((run) => run.style.fontSize)))
    const largest = size ?? designed
    const node: TextNode = {
      ...part, transform: { ...part.transform, x, y }, size: { width, height },
      box: { ...part.box, mode: 'fixed', width, height, verticalAlign: middle ? 'middle' : 'top', autoFit: { enabled: true, min: min ?? Math.min(part.box.autoFit.min, 24), max: largest } },
      content: part.content.map((line) => ({
        style: { ...line.style, ...(align && { align }) },
        runs: line.runs.map((run) => ({ ...run, style: { ...run.style, fontSize: run.style.fontSize * largest / designed } })),
      })),
    }
    // Words that don't fit at the smallest size are cut, never drawn past the box: past it another crop would cut them.
    for (let words = text.split(' '); ; words = words.slice(0, -1)) {
      const filled = setText(node, words.length === text.split(' ').length ? text : `${words.join(' ')}…`)
      const { lines } = fitText(this.ctx, filled, this.family)
      const used = { width: Math.max(...lines.map((line) => line.width)), height: lines.reduce((sum, line) => sum + line.height, 0) }
      if ((used.height > height || used.width > width || lines.some((line) => line.broken)) && words.length > 1) continue
      this.placed.set(name, filled)
      return used
    }
  }

  /** How tall `text` gets in a box of this size, without placing it. */
  height(name: string, text: string, width: number, height: number, letters?: Letters): number {
    const used = this.text(name, text, [0, 0, width, height], letters)
    this.placed.delete(name)
    return Math.ceil(used.height)
  }

  /** A label on its own patch, as wide as its words. Answers its width. */
  pill(name: string, back: string, text: string, [x, y, most, height]: Box, fromRight = false): number {
    if (!text) return 0
    const used = this.text(name, text, [x, y, most - 64, height], { middle: true, align: 'center' })
    const width = Math.ceil(used.width) + 64
    const at = fromRight ? x + most - width : x
    this.text(name, text, [at + 28, y, width - 56, height], { middle: true, align: 'center' })
    this.shape(back, [at, y, width, height])
    return width
  }

  /** The parts in the order the template draws them. */
  nodes(): DesignNode[] {
    return [...this.parts.keys()].flatMap((name) => this.placed.get(name) ?? [])
  }

  private part(name: string): DesignNode {
    const node = this.parts.get(name)
    if (!node) throw new Error(`cover_part_missing: ${name}`)
    return node
  }
}

/** A few words may stand larger than the template's title: a cover is read at the size of a stamp. */
const titleSize = (title: string, size: number) => title.length <= 26 ? Math.round(size * 1.4) : size

type Page = { sheet: Sheet; words: CoverWords; sign: string; brand: string }

/** Title and support at the foot of the safe area, above the owner's line; answers where they begin. */
function foot({ sheet, words, sign }: Page, names: { title: string; support?: string; sign: string }, size: number, room: number, bottom: number = BOTTOM): number {
  sheet.text(names.sign, sign, [LEFT, bottom - SIGN, WIDTH, SIGN])
  let y = sign ? bottom - SIGN - 36 : bottom
  if (names.support && words.support) {
    const height = sheet.height(names.support, words.support, WIDTH, 140, { size: 38 })
    sheet.text(names.support, words.support, [LEFT, y - height, WIDTH, height + 1], { size: 38, align: 'left' })
    y -= height + 24
  }
  const large = titleSize(words.title, size)
  const height = sheet.height(names.title, words.title, WIDTH, room, { size: large })
  sheet.text(names.title, words.title, [LEFT, y - height, WIDTH, height + 1], { size: large })
  return y - height
}

/** One layout per set: what the carousel's first page looks like when the middle square must tell it all. */
const LAYOUTS: Readonly<Record<string, (page: Page) => void>> = {
  'kabar-terkini': ({ sheet, words, sign }) => {
    sheet.shape('Foto utama', [0, 0, 1080, 1640])
    sheet.text('Akun', sign, [LEFT, BOTTOM - SIGN, WIDTH, SIGN])
    const inner = WIDTH - 96
    const support = words.support ? sheet.height('Keterangan', words.support, inner, 130, { size: 34 }) + 24 : 0
    const size = titleSize(words.title, 84)
    const title = sheet.height('Judul', words.title, inner, 400, { size })
    const height = title + support + 96
    const y = (sign ? BOTTOM - SIGN - 32 : BOTTOM) - height
    sheet.shape('Kartu judul', [LEFT, y, WIDTH, height])
    sheet.text('Judul', words.title, [LEFT + 48, y + 48, inner, title + 1], { size })
    sheet.text('Keterangan', words.support, [LEFT + 48, y + 72 + title, inner, support - 23], { size: 34 })
    sheet.pill('Label', 'Label (latar)', words.label, [LEFT, y - 92, WIDTH, 68])
  },
  'sorot-malam': (page) => {
    const { sheet, words } = page
    sheet.shape('Foto utama', FULL)
    sheet.shape('Bayangan atas', [0, 0, 1080, 420])
    sheet.shape('Bayangan bawah', [0, 700, 1080, 1220])
    const y = foot(page, { title: 'Judul', support: 'Isi', sign: 'Akun' }, 108, 440)
    sheet.text('Kategori', words.label, [LEFT, y - 64, WIDTH, 44])
  },
  'label-tegas': (page) => {
    const { sheet, words, sign } = page
    sheet.shape('Foto utama', FULL)
    sheet.shape('Bayangan bawah', [0, 660, 1080, 1260])
    if (sign) sheet.shape('Garis bawah', [LEFT, BOTTOM - SIGN - 24, WIDTH, 2])
    const y = foot(page, { title: 'Judul', support: 'Geser', sign: 'Akun' }, 104, 420)
    sheet.pill('Label 1', 'Label 1 (latar)', words.label, [LEFT, y - 112, WIDTH, 80])
  },
  'editorial-serif': ({ sheet, words, sign, brand }) => {
    const names = brand || sign
    const half = WIDTH / 2 - 16
    let y = BOTTOM - 46
    if (names || words.label) {
      sheet.shape('Garis bawah', [LEFT, y - 20, WIDTH, 1])
      sheet.text('Nama rubrik', names.toUpperCase(), [LEFT, y, words.label ? half : WIDTH, 46], { middle: true })
      sheet.text('Edisi', words.label, [RIGHT - half, y, half, 46], { middle: true, align: 'right' })
      y -= 56
    } else y = BOTTOM
    if (words.support) {
      const height = sheet.height('Keterangan foto', words.support, WIDTH, 130, { size: 36 })
      sheet.text('Keterangan foto', words.support, [LEFT, y - height, WIDTH, height + 1], { size: 36 })
      y -= height + 24
    }
    const size = titleSize(words.title, 116)
    const height = sheet.height('Judul', words.title, WIDTH, 440, { size })
    sheet.text('Judul', words.title, [LEFT, y - height, WIDTH, height + 1], { size })
    y -= height + 48
    sheet.shape('Garis atas', [LEFT, y, WIDTH, 2])
    sheet.shape('Foto', [0, 0, 1080, y - 36])
  },
  'kartu-kaca': ({ sheet, words, sign }) => {
    sheet.shape('Latar blur', [-56, -56, 1192, 2032])
    sheet.shape('Redup', FULL)
    sheet.text('Akun', sign, [LEFT + 24, BOTTOM - SIGN, WIDTH - 48, SIGN])
    const inner = WIDTH - 96
    const support = words.support ? sheet.height('Isi', words.support, inner, 130, { size: 36 }) + 20 : 0
    const size = titleSize(words.title, 84)
    const title = sheet.height('Judul', words.title, inner, 330, { size })
    const label = words.label ? 92 : 0
    const height = label + title + support + 96
    const y = (sign ? BOTTOM - SIGN - 32 : BOTTOM) - height
    sheet.shape('Foto', [LEFT + 24, 300, WIDTH - 48, y - 300 + 70])
    sheet.shape('Kaca', [LEFT, y, WIDTH, height])
    sheet.pill('Kategori', 'Kategori (latar)', words.label, [LEFT + 48, y + 48, inner, 66])
    sheet.text('Judul', words.title, [LEFT + 48, y + 48 + label, inner, title + 1], { size })
    sheet.text('Isi', words.support, [LEFT + 48, y + 68 + label + title, inner, support - 19], { size: 36 })
  },
  'kutipan-tokoh': ({ sheet, words, sign }) => {
    sheet.shape('Lingkar hiasan', [560, -40, 760, 760])
    sheet.text('Tanda kutip', '“', [LEFT - 12, TOP, 300, 440], { size: 360 })
    const size = titleSize(words.title, 104)
    const height = sheet.height('Kutipan', words.title, WIDTH, 440, { size })
    const y = TOP + 270
    sheet.text('Kutipan', words.title, [LEFT, y, WIDTH, height + 1], { size })
    const row = Math.min(y + height + 56, BOTTOM - 140)
    sheet.shape('Foto tokoh', [LEFT, row, 140, 140])
    const name = words.label || sign
    const role = words.support || (name === sign ? '' : sign)
    sheet.text('Nama', name, [LEFT + 168, row + (role ? 16 : 0), WIDTH - 168, role ? 54 : 140], { middle: true })
    sheet.text('Peran', role, [LEFT + 168, row + 74, WIDTH - 168, 48])
  },
  'angka-bicara': (page) => {
    const { sheet, words, sign } = page
    ;[1790, 1690, 1590, 1470].forEach((y, index) => sheet.shape(`Batang ${index + 1}`, [LEFT + index * 243, y, 207, COVER_SIZE.height - y + 24]))
    if (!words.number) {
      const top = foot(page, { title: 'Arti angka', support: 'Sumber', sign: 'Akun' }, 120, 560)
      sheet.text('Kategori', words.label, [LEFT, top - 72, WIDTH, 48])
      return
    }
    sheet.text('Kategori', words.label, [LEFT, TOP, WIDTH, 48])
    let y = TOP + (words.label ? 84 : 0)
    y += sheet.text('Angka', words.number, [LEFT, y, WIDTH, 380], { size: 340 }).height + 28
    const room = BOTTOM - SIGN - 48 - y - (words.support ? 150 : 0)
    y += sheet.text('Arti angka', words.title, [LEFT, y, WIDTH, room], { size: 76, min: 32 }).height + 28
    sheet.text('Sumber', words.support, [LEFT, y, WIDTH, 120], { size: 36, align: 'left' })
    sheet.text('Akun', sign, [LEFT, BOTTOM - SIGN, WIDTH, SIGN])
  },
  'foto-belah': (page) => {
    const { sheet, words } = page
    const y = foot(page, { title: 'Judul', support: 'Isi', sign: 'Akun' }, 100, 400)
    const seam = y - (words.number ? 112 : 72)
    sheet.shape('Foto utama', [0, 0, 1080, seam + 72])
    sheet.shape('Panel', [0, seam, 1080, COVER_SIZE.height - seam + 80])
    if (!words.number) return
    sheet.shape('Lencana', [LEFT, seam - 72, 144, 144])
    sheet.text('Jumlah', words.number, [LEFT + 20, seam - 72, 104, 144], { middle: true, align: 'center' })
  },
  'daftar-rapi': ({ sheet, words, sign, brand }) => {
    const label = sheet.pill('Kategori', 'Kategori (latar)', words.label, [LEFT + WIDTH / 2, TOP, WIDTH / 2, 64], true)
    const name = brand || sign
    sheet.text('Merek', name, [LEFT, TOP, WIDTH - (label ? label + 24 : 0), 64], { middle: true })
    let y = TOP + (name || label ? 104 : 0)
    y += sheet.text('Judul', words.title, [LEFT, y, WIDTH, 400], { size: titleSize(words.title, 108) }).height + 24
    if (words.support) y += sheet.text('Isi', words.support, [LEFT, y, WIDTH, 140], { size: 38 }).height + 16
    sheet.shape('Foto', [LEFT, y + 24, WIDTH, 1760 - y])
    sheet.shape('Strip', [0, 1872, 1080, 48])
  },
  'etalase-produk': (page) => {
    const { sheet, words } = page
    const y = foot(page, { title: 'Nama produk', support: 'Isi', sign: 'Akun' }, 112, 400)
    sheet.text('Kategori', words.label, [LEFT, y - 60, WIDTH, 44])
    // The words stand under the photo, never over it: a video frame has no empty side as a product photo does.
    const seam = y - (words.label ? 108 : 48)
    sheet.shape('Foto produk', [0, 0, 1080, seam])
    if (!words.number) return
    sheet.shape('Lencana harga', [RIGHT - 230, seam - 160, 230, 230])
    sheet.text('Harga', words.number, [RIGHT - 208, seam - 160, 186, 230], { size: 100, middle: true, align: 'center' })
  },
}

/** The sets with a cover, in the gallery's order. */
export const COVER_SETS = TEMPLATE_SETS.filter((set) => set.slug in LAYOUTS)
export const isCoverSlug = (value: unknown): value is string => typeof value === 'string' && Object.hasOwn(LAYOUTS, value)
/** The sets with a place for the number (a price, a count); the others leave it out. */
export const NUMBER_SETS: readonly string[] = ['angka-bicara', 'foto-belah', 'etalase-produk']

/** The sets of words alone. */
export const PLAIN_SETS: readonly string[] = ['angka-bicara']

/** What may be a cover's words: single lines, no longer than their field. */
export function cleanCoverWords(value: unknown): CoverWords {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const clean = (key: keyof CoverWords) => {
    const line = typeof given[key] === 'string' ? given[key].replace(/\s+/g, ' ').trim() : ''
    return Array.from(line).slice(0, COVER_WORDS_MAX[key]).join('').trim()
  }
  return { title: clean('title'), label: clean('label'), support: clean('support'), number: clean('number') }
}

const photoFill = ({ size }: ShapeNode, { id, width, height, focus }: CoverPhoto): ShapeNode['fill'] => {
  const share = (size.width / size.height) / (width / height)
  const part = { width: Math.min(1, share), height: Math.min(1, 1 / share) }
  const from = (at: number, length: number) => Math.min(Math.max(at - length / 2, 0), 1 - length)
  return { type: 'image', assetId: id, fit: 'cover', crop: { x: from(focus.x, part.width), y: from(focus.y, part.height), ...part } }
}

/** The cover as a one-page document of 1080×1920. `ctx` measures the letters: their fonts must be loaded. */
export function coverDoc({ slug, words, owner, tint, photo }: CoverLook, ctx: CanvasRenderingContext2D, family: Family): DesignDoc {
  const set = templateSet(slug)
  const layout = LAYOUTS[slug]
  if (!set || !layout) throw new Error('cover_template_missing')
  const doc = tint ? applyBrandColors(set.doc, slug, tint).doc : set.doc
  const sheet = new Sheet(doc.pages[0].children, ctx, family)
  const sign = owner.handle ? `@${owner.handle}` : ''
  layout({ sheet, words: cleanCoverWords(words), sign: sign || owner.brand, brand: owner.brand })
  const children = sheet.nodes().map((node) => photo && node.type === 'shape' && node.data?.carousely?.role === 'photo' ? { ...node, fill: photoFill(node, photo) } : node)
  const page = { ...doc.pages[0], ...COVER_SIZE, children }
  const made: DesignDoc = { ...doc, pages: [page] }
  return { ...made, assets: designAssetIds(made).map((id) => ({ id, kind: 'image' as const })) }
}
