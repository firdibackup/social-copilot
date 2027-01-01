import { describe, expect, it } from 'vitest'
import { TEMPLATE_SETS } from '@/content/templates'
import { colorHex, walkNodes } from './design-doc'
import { applyBrandColors, brandSwaps, brandTint, contrastRatio, TEMPLATE_COLOR_ROLES } from './template-brand'

const KOPI_SENJA = { utama: '#7A4128', aksen: '#E8A93B' }

// Design's reference run (warna-brand.py, 14 Dec 2026) for the demo brand: swaps and contrast fixes per set.
const EXPECTED: Record<string, Record<string, string>> = {
  'angka-bicara': { '#6558F5': '#7A4128', '#A59BFA': '#CC8364', '#EEEBFE': '#F1E8E4', '#FBFAFF': '#FCFAF9', '#63CFE6': '#E8A93B', '#F2A7E6': '#F2CF92' },
  'daftar-rapi': { '#2D5BFF': '#7A4128', '#F2F4FF': '#F7F3F1' },
  'editorial-serif': { '#F05A28': '#7A4128' },
  'etalase-produk': { '#F05A28': '#7A4128', '#D9481C': '#6B3923', '#B23A12': '#552E1C', '#F6BE56': '#E8A93B', '#FFD56A': '#ECB75B', '#FFF6E0': '#F5EEE3' },
  'foto-belah': { '#3E4A22': '#7A4128', '#5E6F37': '#A05534', '#E4E8D2': '#EBDED9' },
  'kabar-terkini': { '#6558F5': '#7A4128', '#4F43D9': '#683722', '#EEEBFE': '#F1E8E4', '#F7F5FF': '#F8F4F2', '#FBFAFF': '#FCFAF9' },
  'kartu-kaca': { '#6558F5': '#7A4128', '#4F43D9': '#683722', '#EEEBFE': '#F1E8E4' },
  'kutipan-tokoh': { '#C4553A': '#7A4128', '#9E3F29': '#60331F', '#F6E3DA': '#E9DCD6' },
  'label-tegas': { '#F05A28': '#7A4128' },
  'sorot-malam': { '#F2C46D': '#E8A93B' },
}
// etalase-produk had 5 in Design's run, which read its wide text boxes as lying on the bottle photo; the words are beside it.
const FIXES: Record<string, number> = { 'label-tegas': 1 }

describe('brandTint', () => {
  it("takes the kit's main colour, and accent, secondary or main as the accent", () => {
    expect(brandTint([{ hex: '#7a4128', role: 'utama' }, { hex: '#e8a93b', role: 'aksen' }])).toEqual(KOPI_SENJA)
    expect(brandTint([{ hex: '#111111', role: 'latar' }, { hex: '#7A4128', role: 'utama' }, { hex: '#E8A93B', role: 'sekunder' }])).toEqual(KOPI_SENJA)
    expect(brandTint([{ hex: '#7A4128', role: 'teks' }])).toEqual({ utama: '#7A4128', aksen: '#7A4128' })
    expect(brandTint([])).toBeNull()
    expect(brandTint([{ hex: 'red', role: 'utama' }])).toBeNull()
  })
})

describe('brandSwaps', () => {
  it("matches Design's reference for every set", () => {
    expect(Object.keys(TEMPLATE_COLOR_ROLES).sort()).toEqual(TEMPLATE_SETS.map((set) => set.slug).sort())
    for (const [slug, swaps] of Object.entries(EXPECTED)) {
      const ours = Object.fromEntries(brandSwaps(slug, KOPI_SENJA))
      for (const [from, to] of Object.entries(swaps)) {
        // Python rounds halves to even: one step off in a channel is the same colour to the eye.
        const diff = [1, 3, 5].map((i) => Math.abs(parseInt(ours[from].slice(i, i + 2), 16) - parseInt(to.slice(i, i + 2), 16)))
        expect(Math.max(...diff), `${slug} ${from}`).toBeLessThanOrEqual(1)
      }
    }
    expect(brandSwaps('tidak-ada', KOPI_SENJA).size).toBe(0)
  })
})

describe('applyBrandColors', () => {
  it('recolours every set, leaves the original alone, fixes the same text as the reference, and keeps text readable', () => {
    for (const set of TEMPLATE_SETS) {
      const before = JSON.stringify(set.doc)
      const { doc, fixes } = applyBrandColors(set.doc, set.slug, KOPI_SENJA)
      expect(JSON.stringify(set.doc)).toBe(before)
      // Set 3 (21 Dec 2026) has no reference run: its bright text on dark pages is checked as readable below instead.
      if (set.slug in EXPECTED) expect(fixes, set.slug).toBe(FIXES[set.slug] ?? 0)
      const colors = new Set(doc.pages.flatMap((page) => walkNodes(page.children)).flatMap((node) =>
        node.type === 'shape' && node.fill.type === 'solid' ? [colorHex(node.fill.color).toUpperCase()] : []))
      for (const tone of TEMPLATE_COLOR_ROLES[set.slug].utama) expect(colors.has(tone), `${set.slug} still has ${tone}`).toBe(false)
    }
  })

  it('switches unreadable text to ink or white: a pale brand on its own label', () => {
    const set = TEMPLATE_SETS.find((item) => item.slug === 'label-tegas')!
    const { doc } = applyBrandColors(set.doc, set.slug, { utama: '#FFF3B0', aksen: '#FFF3B0' })
    for (const page of doc.pages) {
      const background = page.background.type === 'solid' ? colorHex(page.background.color) : '#ffffff'
      for (const node of page.children) {
        if (node.type !== 'text') continue
        for (const run of node.content.flatMap((paragraph) => paragraph.runs)) {
          if (run.style.fill.type !== 'solid') continue
          // Only text straight on the page is checked here; over shapes and photos the rule reads what lies under.
          const below = page.children.slice(0, page.children.indexOf(node)).some((other) => other.type !== 'text' &&
            node.transform.x + node.size.width / 2 >= other.transform.x && node.transform.x + node.size.width / 2 <= other.transform.x + other.size.width &&
            node.transform.y + node.size.height / 2 >= other.transform.y && node.transform.y + node.size.height / 2 <= other.transform.y + other.size.height)
          if (below) continue
          expect(contrastRatio(colorHex(run.style.fill.color), background)).toBeGreaterThanOrEqual(run.style.fontSize >= 48 ? 3 : 4.5)
        }
      }
    }
  })

  it('keeps the text of set 3 readable on its page in a dark, a pale and a bright brand', () => {
    for (const set of TEMPLATE_SETS.filter((item) => !(item.slug in EXPECTED))) {
      for (const tint of [KOPI_SENJA, { utama: '#FFF3B0', aksen: '#FFF3B0' }, { utama: '#00C2FF', aksen: '#FF3D7F' }]) {
        const { doc } = applyBrandColors(set.doc, set.slug, tint)
        doc.pages.forEach((page, p) => {
          const background = page.background.type === 'solid' ? colorHex(page.background.color) : null
          if (!background) return
          for (const node of page.children) {
            if (node.type !== 'text') continue
            const below = page.children.slice(0, page.children.indexOf(node)).some((other) => other.type !== 'text' &&
              node.transform.x + node.size.width / 2 >= other.transform.x && node.transform.x + node.size.width / 2 <= other.transform.x + other.size.width &&
              node.transform.y + node.size.height / 2 >= other.transform.y && node.transform.y + node.size.height / 2 <= other.transform.y + other.size.height)
            if (below) continue
            for (const run of node.content.flatMap((paragraph) => paragraph.runs)) {
              if (run.style.fill.type !== 'solid' || !run.text.trim()) continue
              const ratio = contrastRatio(colorHex(run.style.fill.color), background)
              expect(ratio, `${set.slug} p${p + 1} ${tint.utama} "${run.text.slice(0, 30)}"`).toBeGreaterThanOrEqual(run.style.fontSize >= 48 ? 3 : 4.5)
            }
          }
        })
      }
    }
  })

  it('returns a set without roles as it is', () => {
    const set = TEMPLATE_SETS[0]
    expect(applyBrandColors(set.doc, 'tidak-ada', KOPI_SENJA)).toEqual({ doc: set.doc, fixes: 0 })
  })
})
