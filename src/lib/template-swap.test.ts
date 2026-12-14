import { describe, expect, it } from 'vitest'
import { templateSet } from '@/content/templates'
import { walkNodes, type DesignDoc } from './design-doc'
import type { LayerDoc } from './layer-doc'
import { creditSource, ownerText, swapTemplatePage } from './template-fill'
import { slideTextBlocks } from './template-slides'

const words = (doc: DesignDoc) => walkNodes(doc.pages[0].children)
  .flatMap((node) => node.type === 'text' ? [node.content.map((line) => line.runs.map((run) => run.text).join('')).join('\n')] : [])
const owner = { handle: 'tokoku.id', brand: 'Toko Ku' }

describe("Ganti template keeps the slide's words", () => {
  it("reads a slide's boxes back, biggest first, pieces joined, handles left out", () => {
    const text = (id: string, value: string, size: number, y: number, x = 80) =>
      ({ id, kind: 'text', text: value, size, x, y, w: 600, h: size * 1.2, font: 'Inter', weight: 700, color: '#000', align: 'left', lineHeight: 1.2 })
    const slide = { v: 1, width: 1080, height: 1350, layers: [
      text('isi', 'WhatsApp sempat gangguan', 30, 900),
      text('judul', 'WhatsApp Down', 90, 200), text('judul-1', 'Pagi Ini', 90, 300),
      text('handle', '@tokoku.id', 24, 1280),
    ] } as unknown as LayerDoc
    expect(slideTextBlocks(slide)).toEqual(['WhatsApp Down Pagi Ini', 'WhatsApp sempat gangguan'])
  })

  it("puts them in the new page's boxes, biggest first, with no demo words, handle or brand left", () => {
    const set = templateSet('label-tegas')!
    const swapped = swapTemplatePage(set.doc, 0, ['WhatsApp Down Pagi Ini', 'Pengguna tidak bisa kirim pesan'], owner)
    expect(swapped.pages).toHaveLength(1)
    const texts = words(swapped)
    expect(texts).toContain('WhatsApp Down Pagi Ini')
    const all = texts.join('\n')
    expect(all).not.toMatch(/kopi|croissant|@kopisenja/i)
    expect(swapped.pages[0].id).not.toBe(set.doc.pages[0].id)
  })

  it("swaps the demo handle and brand for the owner's in previews", () => {
    const set = templateSet('kabar-terkini')!
    const all = set.doc.pages.map((_, index) => words({ ...ownerText(set.doc, owner), pages: [ownerText(set.doc, owner).pages[index]] }).join('\n')).join('\n')
    expect(all).not.toMatch(/@kopisenja\.id/i)
    expect(all).toContain('@tokoku.id')
  })
})

describe('creditSource', () => {
  const plan = { pages: [0, 1, 2], fixed: {}, slots: [
    { key: '1:j', slide: 1, role: 'judul', prompt: '', max: 40 },
    { key: '3:j', slide: 3, role: 'judul', prompt: '', max: 40 },
    { key: '3:i', slide: 3, role: 'isi', prompt: '', max: 120 },
  ] }
  it("adds the outlet under the last slide's body, once", () => {
    expect(creditSource(plan, { '3:i': 'Simpan untuk nanti.' }, 'SINDOnews')['3:i']).toBe('Simpan untuk nanti.\nSumber: SINDOnews')
    const already = { '3:i': 'Sumber: SINDOnews' }
    expect(creditSource(plan, already, 'SINDOnews')).toBe(already)
    // A closing slide with only a short label: the credit goes on the last slide with a body.
    const closing = { ...plan, pages: [0, 1, 2, 3], slots: [...plan.slots, { key: '4:l', slide: 4, role: 'lainnya', prompt: '', max: 20 }] }
    expect(creditSource(closing, { '3:i': 'Isi', '4:l': 'Ikuti' }, 'SINDOnews')).toEqual({ '3:i': 'Isi\nSumber: SINDOnews', '4:l': 'Ikuti' })
    expect(creditSource({ ...plan, slots: plan.slots.slice(0, 2) }, {}, 'Liputan6', 'Source')['3:j']).toBe('Source: Liputan6')
  })
})
