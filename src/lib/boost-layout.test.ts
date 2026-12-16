import { describe, expect, it } from 'vitest'
import { templateSet } from '@/content/templates'
import { addBadge, addSourceLine, badgeSpot, boostScriptText, markOpinion, textCardPage } from './boost-layout'
import { walkNodes, type DesignPage } from './design-doc'
import { planTemplateFill } from './template-fill'
import { photoSlotIds } from './template-photos'

const set = templateSet('kabar-terkini')!
const slotOf = (page: number) => set.doc.pages[page].children.find(node => photoSlotIds(set.doc, page).includes(node.id))!
const ys = (page: DesignPage) => Object.fromEntries(page.children.map(node => [node.name, node.transform.y]))

describe('textCardPage', () => {
  it('turns an inner news page into a text card: no photo, the panel to the top, the words in the middle', () => {
    const page = set.doc.pages[1]
    const card = textCardPage(page, photoSlotIds(set.doc, 1))
    expect(photoSlotIds({ ...set.doc, pages: [card] }, 0)).toEqual([])
    const panel = card.children.find(node => node.name === 'Panel')!
    expect(panel.transform.y).toBe(0)
    expect(panel.transform.y + panel.size.height).toBe(600 + 820)
    const before = ys(page)
    const after = ys(card)
    // The block (keyword 552 … body 1176) is centred above the footer at 1258, every part moved alike.
    expect(after['Kata kunci']).toBe(317)
    expect(after['Judul poin'] - after['Kata kunci']).toBe(before['Judul poin'] - before['Kata kunci'])
    expect(after['Isi poin'] - after['Kata kunci']).toBe(before['Isi poin'] - before['Kata kunci'])
    expect(after.Akun).toBe(before.Akun)
  })

  it('takes the shade out with a full-page photo and keeps the glow behind it', () => {
    const doc = templateSet('sorot-malam')!.doc
    doc.pages.forEach((page, index) => {
      const card = textCardPage(page, photoSlotIds(doc, index))
      const names = card.children.map(node => node.name)
      expect(names).toContain('Cahaya')
      expect(names.filter(name => name.startsWith('Bayangan') || name.startsWith('Foto'))).toEqual([])
    })
    // Heading and body move as one block.
    const before = ys(doc.pages[1])
    const after = ys(textCardPage(doc.pages[1], photoSlotIds(doc, 1)))
    expect(after['Judul poin']).toBeLessThan(before['Judul poin'])
    expect(after['Isi poin'] - after['Judul poin']).toBe(before['Isi poin'] - before['Judul poin'])
  })

  it('leaves a page without photo slots as it is', () => {
    const page = set.doc.pages[1]
    expect(textCardPage(page, [])).toBe(page)
  })
})

describe('badges', () => {
  it('puts a label in the top-left corner the page shows, in 24 px on one line', () => {
    const spot = badgeSpot(set.doc.pages[0], slotOf(0))
    expect(spot).toEqual({ x: 24, y: 24 })
    expect(badgeSpot(set.doc.pages[1], slotOf(1))).toEqual({ x: 24, y: 24 })
    const page = addBadge(set.doc.pages[0], 'Foto: Tias Budiarto/CNBC Indonesia', spot.x, spot.y)
    const text = page.children.at(-1)!
    expect(text.type).toBe('text')
    if (text.type === 'text') {
      expect(text.content[0].runs[0]).toMatchObject({ text: 'Foto: Tias Budiarto/CNBC Indonesia', style: { fontSize: 24 } })
      expect(text.box.width).toBeGreaterThan(34 * 24 * 0.6)
    }
    expect(page.children.at(-2)!.type).toBe('shape')
  })

  it('goes below a heading that reaches over the picture', () => {
    // The closing slide's picture starts at y 380, its heading's box ends at y 490.
    expect(badgeSpot(set.doc.pages[2], slotOf(2))).toEqual({ x: 24, y: 506 })
  })
})

describe('addSourceLine', () => {
  it('credits the story just above the closing slide\'s call to action, in line with its words', () => {
    const page = addSourceLine(set.doc.pages[2], 'Sumber: detikNews · 15 Desember 2026')
    const line = page.children.at(-1)!
    // The "Ikuti" pill starts at y 1196; the words start at x 72.
    expect(line.transform).toMatchObject({ x: 72, y: 1196 - 40 - 24 })
  })

  it('centres it on a closing slide whose words are all centred', () => {
    const page = addSourceLine(templateSet('label-tegas')!.doc.pages[2], 'Sumber: detikPop · 16 Desember 2026')
    const line = page.children.at(-1)!
    expect(Math.abs(line.transform.x * 2 + line.size.width - page.width)).toBeLessThanOrEqual(1)
  })

  it('stays clear of the call to action on the Sorot malam closing slide', () => {
    const closing = templateSet('sorot-malam')!.doc.pages[2]
    const line = addSourceLine(closing, 'Sumber: detikPop · 16 Desember 2026').children.at(-1)!
    const action = closing.children.find(node => node.name === 'Ajakan')!
    expect(line.transform.x).toBe(72)
    expect(line.transform.y - (action.transform.y + action.size.height)).toBeGreaterThanOrEqual(32)
  })
})

describe('markOpinion', () => {
  it('starts the heading with "Menurut kami" and labels the slide as opinion', () => {
    const plan = planTemplateFill(set.doc, 7, { handle: 'warung', brand: 'Warung' })
    const slots = plan.slots.filter(slot => slot.slide === 6)
    const title = slots.find(slot => slot.role === 'judul')!
    const keyword = slots.find(slot => slot.role === 'lainnya')!
    const texts = markOpinion(plan, { [title.key]: 'Ini langkah yang tepat', [keyword.key]: 'Tarif' }, 6, 'Menurut kami', 'Opini')
    expect(texts[title.key]).toBe('Menurut kami: Ini langkah yang tepat')
    expect(texts[keyword.key]).toBe('Opini')
    expect(markOpinion(plan, { [title.key]: 'Menurut kami: sudah' }, 6, 'Menurut kami', 'Opini')[title.key]).toBe('Menurut kami: sudah')
    expect(walkNodes(set.doc.pages[1].children).some(node => node.id === title.key.split(':')[1])).toBe(true)
  })
})

describe('boostScriptText', () => {
  it("puts each slide's body into its body box whole, and the hook on the cover", () => {
    const plan = planTemplateFill(set.doc, 3, { handle: 'warung', brand: 'Warung' })
    const body = 'PT KAI menaikkan tarif KRL Rp1.000 mulai 1 Januari 2027. Kenaikan berlaku untuk 25 km pertama. Menurut Dirut KAI Commuter, dana dipakai untuk perawatan 1.200 kereta dan perbaikan stasiun di Jabodetabek.'
    const script = [{ label: 'Hook', title: 'Tarif KRL naik Rp1.000', body: '' }, { label: 'Kejadian', title: 'Naik mulai Januari', body }, { label: 'CTA', title: 'Simpan', body: '' }]
    const isi = plan.slots.find(slot => slot.slide === 2 && slot.role === 'isi')!
    const cover = plan.slots.find(slot => slot.slide === 1 && slot.role === 'judul')!
    expect(isi.max).toBeLessThan(body.length)
    const texts = boostScriptText(plan, { [isi.key]: 'Tarif naik.', [cover.key]: 'Kabar KRL' }, script)
    expect(texts[isi.key]).toBe(body)
    expect(texts[cover.key]).toBe('Tarif KRL naik Rp1.000')
  })
  it('keeps a hook longer than the cover was measured for whole, up to what its box can shrink', () => {
    const plan = planTemplateFill(set.doc, 3, { handle: 'warung', brand: 'Warung' })
    const cover = plan.slots.find(slot => slot.slide === 1 && slot.role === 'judul')!
    const hook = (length: number) => [{ label: 'Hook', title: 'x'.repeat(length), body: '' }]
    const fits = Math.floor(cover.max * 1.6)
    expect(boostScriptText(plan, {}, hook(fits))[cover.key]).toHaveLength(fits)
    expect(boostScriptText(plan, { [cover.key]: 'Versi pendek' }, hook(fits + 1))[cover.key]).toBe('Versi pendek')
  })
})
