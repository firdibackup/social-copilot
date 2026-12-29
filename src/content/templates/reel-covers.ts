import type { DesignDoc, DesignNode, DesignPage, ShapeNode, TextNode } from '@/lib/design-doc'
import { applyTemplateFill, planTemplateFill } from '@/lib/template-fill'
import { TEMPLATE_SETS, templateSet, type TemplateSet } from '.'

/*
 * Reel covers in the look of the carousel sets: the first page of a set, laid out again on 1080×1920. Every kept
 * element keeps its id, role, fonts and colours, so photos (withPhotos), brand colours (template-brand) and texts
 * (template-fill) work on a cover as they do on a carousel. "Geser →" and the small lines, unreadable in a grid, go.
 *
 * Instagram shows a cover in four shapes, each cut from the middle: 9:16 whole, 4:5 and 3:4 in the feed and the
 * profile grid, and 1:1 for a reel shared to the feed (Meta, IG User Media, "cover_url"). What fits the square fits
 * them all, so every word stays inside COVER_SAFE.
 */

type Box = readonly [x: number, y: number, width: number, height: number]

export const COVER_SIZE = { width: 1080, height: 1920 } as const
/** What each shape shows of the cover. */
export const COVER_CROPS = {
  '9:16': [0, 0, 1080, 1920],
  '3:4': [0, 240, 1080, 1440],
  '4:5': [0, 285, 1080, 1350],
  '1:1': [0, 420, 1080, 1080],
} as const satisfies Record<string, Box>
/** Where words may stand: the square less 60 px above and below and 72 px on each side. */
export const COVER_SAFE: Box = [72, 480, 936, 960]
/** The square's top right corner, under Instagram's reel sign. */
export const COVER_SIGN: Box = [900, 420, 180, 140]

/** A kept element by its name on the carousel page: where it goes and, for a text, the size of its largest words. */
type Layout = Readonly<Record<string, readonly [...Box, size?: number]>>

const LAYOUTS: Readonly<Record<string, Layout>> = {
  'kabar-terkini': {
    'Foto utama': [0, 0, 1080, 1920],
    'Label (latar)': [72, 856, 380, 84], Label: [72, 856, 380, 84, 42],
    'Kartu judul': [72, 964, 936, 476], Judul: [120, 1008, 840, 316, 96],
    Akun: [120, 1354, 840, 50, 36],
  },
  'sorot-malam': {
    'Foto utama': [0, 0, 1080, 1920], 'Bayangan atas': [0, 0, 1080, 760], 'Bayangan bawah': [0, 700, 1080, 1220],
    Kategori: [72, 492, 800, 56, 40], Judul: [72, 1000, 936, 360, 112], Akun: [72, 1390, 936, 50, 36],
  },
  'label-tegas': {
    'Foto utama': [0, 0, 1080, 1920], 'Bayangan bawah': [0, 780, 1080, 1140],
    'Label 1 (latar)': [72, 920, 290, 100], 'Label 1': [72, 920, 290, 100, 48],
    'Label 2 (latar)': [362, 920, 400, 100], 'Label 2': [362, 920, 400, 100, 48],
    Judul: [72, 1056, 936, 310, 98], Akun: [72, 1390, 936, 50, 36],
  },
  'editorial-serif': {
    'Nama rubrik': [72, 492, 800, 50, 36], 'Garis atas': [72, 566, 936, 3],
    Judul: [72, 600, 936, 380, 124], Foto: [0, 1010, 1080, 910],
  },
  'kartu-kaca': {
    'Latar blur': [-56, -56, 1192, 2032], Redup: [0, 0, 1080, 1920], Foto: [96, 300, 888, 740],
    Kaca: [72, 930, 936, 440], 'Kategori (latar)': [120, 976, 250, 80], Kategori: [120, 976, 250, 80, 40],
    Judul: [120, 1086, 840, 250, 88], Akun: [96, 1390, 888, 50, 36],
  },
  'kutipan-tokoh': {
    'Lingkar hiasan': [480, -260, 960, 960], 'Tanda kutip': [72, 480, 400, 440, 400],
    Kutipan: [72, 720, 936, 490, 100], 'Foto tokoh': [72, 1250, 176, 176], Nama: [282, 1272, 726, 64, 48], Peran: [282, 1346, 726, 52, 38],
  },
  'angka-bicara': {
    Kategori: [72, 492, 800, 56, 40], Angka: [72, 590, 936, 340, 330], 'Arti angka': [72, 940, 936, 240, 76],
    'Batang 1': [72, 1420, 210, 540], 'Batang 2': [314, 1355, 210, 605], 'Batang 3': [556, 1290, 210, 670], 'Batang 4': [798, 1225, 210, 735],
  },
  'foto-belah': {
    'Foto utama': [0, 0, 1080, 1920], Panel: [0, 980, 1080, 1000],
    Lencana: [72, 896, 168, 168], Jumlah: [72, 896, 168, 168, 88],
    Judul: [72, 1092, 936, 280, 98], Akun: [72, 1390, 936, 50, 36],
  },
  'daftar-rapi': {
    'Kategori (latar)': [72, 492, 380, 84], Kategori: [72, 492, 380, 84, 42],
    Judul: [72, 610, 936, 380, 114], Foto: [72, 1020, 936, 760], Strip: [0, 1880, 1080, 40],
  },
  'etalase-produk': {
    'Foto produk': [400, 0, 760, 1920], 'Lencana harga': [72, 492, 260, 260], Harga: [72, 492, 260, 260, 76],
    Kategori: [72, 880, 480, 56, 40], 'Nama produk': [72, 940, 480, 410, 100], Akun: [72, 1390, 700, 50, 36],
  },
}

const largest = (node: TextNode) => Math.max(...node.content.flatMap(({ runs }) => runs.map(({ style }) => style.fontSize)))

function place(node: DesignNode, layout: Layout): DesignNode[] {
  const to = layout[node.name]
  if (!to || node.type === 'group' || node.type === 'image') return []
  const [x, y, width, height, size] = to
  const moved = { ...structuredClone(node), transform: { ...node.transform, x, y }, size: { width, height } } as TextNode | ShapeNode
  if (moved.type === 'shape') {
    // A pill stays a pill and a round photo round.
    if (moved.cornerRadius >= Math.min(node.size.width, node.size.height) / 2) moved.cornerRadius = Math.min(width, height) / 2
    return [moved]
  }
  // The carousel breaks its title by hand for its own width; the cover's lines wrap by themselves.
  const [head, ...rest] = moved.content
  if (rest.length > 0 && rest.every(({ runs }) => runs.length === 1 && head.runs.length === 1 && JSON.stringify(runs[0].style) === JSON.stringify(head.runs[0].style))) {
    head.runs[0].text = [head, ...rest].map(({ runs }) => runs[0].text).join(' ')
    moved.content = [head]
  }
  const grow = (size ?? largest(moved)) / largest(moved)
  for (const { style } of moved.content.flatMap(({ runs }) => runs)) {
    style.fontSize = Math.round(style.fontSize * grow)
    if (style.letterSpacing) style.letterSpacing *= grow
  }
  // Every text may shrink: a long name or title must never leave its box.
  moved.box = { ...moved.box, width, height, autoFit: { enabled: true, min: Math.round(largest(moved) * 0.45), max: largest(moved) } }
  return [moved]
}

/** The set as a cover: one 9:16 page, with the demo photos of its slots. Null for a set without a cover. */
export function reelCover(slug: string): TemplateSet | null {
  const set = templateSet(slug)
  const layout = LAYOUTS[slug]
  if (!set || !layout) return null
  const [first] = set.doc.pages
  const page: DesignPage = { ...structuredClone(first), ...COVER_SIZE, children: first.children.flatMap((node) => place(node, layout)) }
  const kept = new Set(page.children.map(({ id }) => id))
  const doc: DesignDoc = { ...structuredClone(set.doc), pages: [page] }
  return { ...set, doc, photos: Object.fromEntries(Object.entries(set.photos).filter(([id]) => kept.has(id))) }
}

export const REEL_COVERS: readonly TemplateSet[] = TEMPLATE_SETS.flatMap(({ slug }) => reelCover(slug) ?? [])

export interface CoverWords {
  title: string
  /** A word or two above the title, such as "Tips"; without it the label goes, with its pill. */
  label?: string
  /** The brand kit's name and the Instagram username without "@". */
  brand?: string
  handle?: string
}

const PRICE = /\bRp\s?\d[\d.,]*\s?(?:rb|ribu|jt|juta|k)?\b/i
const FIGURE = /\d(?:[\d.,]*\d)?(?:\s?%)?/
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/**
 * The cover with the reel's own words. The number, price and label of a set come from the title and the label; an
 * element with nothing to say leaves the cover together with the shape behind it, so no demo word or empty pill stays.
 */
export function fillCover(cover: DesignDoc, { title, label = '', brand = '', handle = '' }: CoverWords): DesignDoc {
  const doc = structuredClone(cover)
  const [page] = doc.pages
  const named = (name: string) => page.children.find((node) => node.name === name)
  const words: Record<string, string> = { Judul: title, Kutipan: title, 'Nama produk': title }
  const account = handle && `@${handle}`
  Object.assign(words, { Akun: account, Label: label, 'Label 1': label, Kategori: label, 'Nama rubrik': label || brand,
    Nama: brand || account, Peran: brand && account })

  const figure = title.match(FIGURE)
  const after = figure?.index === 0 ? title.slice(figure[0].length).trim() : ''
  if (named('Jumlah') && after && /^\d{1,2}$/.test(figure![0])) Object.assign(words, { Jumlah: figure![0], Judul: sentence(after) })
  const price = title.match(PRICE)
  if (named('Harga') && price) {
    Object.assign(words, { Harga: price[0], 'Nama produk': title.replace(price[0], '').replace(/\s+/g, ' ').trim() || title })
  }
  const big = named('Angka')
  if (big?.type === 'text') {
    if (figure) Object.assign(words, { Angka: figure[0], 'Arti angka': after || title })
    else {
      // No number to show large: the title takes the room of the number and its meaning.
      words.Angka = title
      const grow = 124 / largest(big)
      for (const { style } of big.content.flatMap(({ runs }) => runs)) Object.assign(style, { fontSize: 124, letterSpacing: (style.letterSpacing ?? 0) * grow })
      big.size.height = 590
      big.box = { ...big.box, height: 590, autoFit: { enabled: true, min: 56, max: 124 } }
    }
  }

  // The name moves to the edge: whose words these are is known, a photo of them is not.
  if (named('Foto tokoh')) for (const node of [named('Nama'), named('Peran')]) if (node) node.transform.x = 72

  const behind: Record<string, string> = { Jumlah: 'Lencana', Harga: 'Lencana harga' }
  const gone = new Set(['Foto tokoh'])
  const texts: Record<string, string> = {}
  for (const node of page.children) {
    if (node.type !== 'text' || node.name === 'Tanda kutip') continue
    const demo = node.content.map(({ runs }) => runs.map(({ text }) => text).join('')).join(' ')
    const text = (words[node.name] ?? '').trim()
    const pill = named(behind[node.name] ?? `${node.name} (latar)`)
    if (!text) {
      gone.add(node.name)
      if (pill) gone.add(pill.name)
      continue
    }
    const capitals = /[A-Z]/.test(demo) && demo === demo.toUpperCase()
    texts[`1:${node.id}`] = capitals ? text.toUpperCase() : text
    if (pill && !behind[node.name]) {
      // The pill follows its word, up to the width of the title.
      const width = Math.min(840, Math.round(text.length * largest(node) * (capitals ? 0.74 : 0.62) + node.size.height * 0.9))
      pill.size.width = node.size.width = node.box.width = width
    }
  }
  page.children = page.children.filter(({ name }) => !gone.has(name))
  return applyTemplateFill(doc, planTemplateFill(doc, 1, { brand, handle }), texts)
}
