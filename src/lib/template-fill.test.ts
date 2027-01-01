import { describe, expect, it } from 'vitest'
import { TEMPLATE_SETS, templateSet } from '@/content/templates'
import { textPieces } from './design-canvas'
import type { DesignDoc, TextNode } from './design-doc'
import { walkNodes } from './design-doc'
import { applyTemplateFill, approvedText, dropEmptyBoxes, ownerText, planPages, planTemplateFill, scriptFallback } from './template-fill'

const texts = (doc: DesignDoc) => doc.pages.flatMap(page => walkNodes(page.children))
  .filter((node): node is TextNode => node.type === 'text')
  .map(node => node.content.map(paragraph => paragraph.runs.map(run => run.text).join('')).join('\n'))

describe('planPages', () => {
  it('uses the cover first, the middle pages in turn and the closing page last', () => {
    expect(planPages(3, 1)).toEqual([0])
    expect(planPages(3, 2)).toEqual([0, 2])
    expect(planPages(3, 5)).toEqual([0, 1, 1, 1, 2])
    expect(planPages(4, 6)).toEqual([0, 1, 2, 1, 2, 3])
    expect(planPages(2, 3)).toEqual([0, 1, 1])
    expect(planPages(1, 2)).toEqual([0, 0])
    expect(planPages(0, 3)).toEqual([])
  })
})

describe('planTemplateFill + applyTemplateFill', () => {
  const owner = { handle: 'tokorina', brand: 'Toko Rina' }

  it.each(TEMPLATE_SETS.map(set => [set.slug, set] as const))('%s leaves none of the demo in a filled carousel', (_slug, set) => {
    for (const slides of [1, 2, 5, 10]) {
      const plan = planTemplateFill(set.doc, slides, owner)
      const filled = applyTemplateFill(set.doc, plan, Object.fromEntries(plan.slots.map(slot => [slot.key, `Isi ${slot.key}`])))
      expect(filled.pages).toHaveLength(slides)
      expect(texts(filled).join('\n')).not.toMatch(/kopi\s*senja|kopisenja|ngopi|\bcontoh\b|nama\s+brand|brandkamu|08xx/i)
      expect(new Set(filled.pages.map(page => page.id)).size).toBe(slides)
    }
  })

  it("swaps the demo handle and brand for the owner's without the AI, and asks the AI only for marked or demo boxes", () => {
    const set = templateSet('daftar-rapi')!
    const plan = planTemplateFill(set.doc, 3, owner)
    expect(Object.values(plan.fixed)).toEqual(expect.arrayContaining(['@tokorina', 'Toko Rina']))
    expect(plan.slots.every(slot => slot.max >= 2 && slot.prompt.length > 0)).toBe(true)
    // "Bagikan ke teman ngopimu" fits only a coffee shop: the AI rewrites it.
    expect(plan.slots.some(slot => slot.prompt.includes('teman ngopimu'))).toBe(true)
  })

  it("puts the owner's name, website and Instagram in the contact lines, and never publishes the demo's", () => {
    const doc = structuredClone(templateSet('daftar-rapi')!.doc)
    const box = walkNodes(doc.pages[0].children).find((node): node is TextNode => node.type === 'text')!
    const line = (id: string, words: string[]): TextNode => ({ ...structuredClone(box), id, data: { carousely: { field: { kind: 'text', mode: 'static' } } },
      content: words.map(text => ({ ...structuredClone(box.content[0]), runs: [{ ...structuredClone(box.content[0].runs[0]), text }] })) })
    doc.pages = [{ ...doc.pages[0], children: [line('name', ['Nama', 'Brand']), line('site', ['brandkamu.com']), line('phone', ['08xx-xxxx-xxxx'])] }]
    const fixed = (who: Parameters<typeof planTemplateFill>[2]) => planTemplateFill(doc, 1, who).fixed
    expect(fixed({ ...owner, website: 'https://www.tokorina.id/katalog?x=1' })).toEqual({ '1:name': 'Toko\nRina', '1:site': 'tokorina.id', '1:phone': 'Kirim DM' })
    // Without a website the handle stands there; without an account either, the line stays empty.
    expect(fixed(owner)['1:site']).toBe('@tokorina')
    expect(fixed({ handle: '', brand: 'Toko Rina' })['1:site']).toBe('')
    expect(texts(ownerText(doc, { ...owner, website: 'tokorina.id' }))).toEqual(['Toko\nRina', 'tokorina.id', 'Kirim DM'])
  })

  it('keeps a pill label to what fits on its one line', () => {
    // kabar-terkini's "Menu baru" pill: "Telepon & SMS" wrapped onto two lines in it.
    const set = templateSet('kabar-terkini')!
    const plan = planTemplateFill(set.doc, 4, owner)
    const pill = plan.slots.find(slot => slot.slide === 3 && slot.role === 'lainnya')!
    expect(pill.max).toBeGreaterThanOrEqual('Menu baru'.length)
    expect(pill.max).toBeLessThan('Telepon & SMS'.length)
  })

  it('cuts a swapped box that would outgrow its design down to the handle', () => {
    const set = templateSet('kabar-terkini')!
    const short = planTemplateFill(set.doc, 3, { handle: 'tokorina', brand: '' })
    expect(Object.values(short.fixed)).toContain('Ikuti @tokorina')
    const long = planTemplateFill(set.doc, 3, { handle: 'uji_template_adb64e9f', brand: '' })
    expect(Object.values(long.fixed)).toContain('@uji_template_adb64e9f')
    expect(Object.values(long.fixed)).not.toContain('Ikuti @uji_template_adb64e9f')
  })

  it('without a connected account, the AI rewrites boxes that carry the demo handle', () => {
    const set = templateSet('kabar-terkini')!
    const plan = planTemplateFill(set.doc, 3, { handle: '', brand: '' })
    expect(plan.slots.some(slot => slot.prompt.includes('@kopisenja.id'))).toBe(true)
    expect(Object.keys(plan.fixed)).toEqual([])
  })

  it('writes each line as a paragraph in the box style and keeps fixed words that are not demo', () => {
    const set = templateSet('kabar-terkini')!
    const plan = planTemplateFill(set.doc, 3, owner)
    const slot = plan.slots.find(item => item.role === 'isi')!
    const filled = applyTemplateFill(set.doc, plan, { [slot.key]: 'Baris satu\nBaris dua' })
    const node = walkNodes(filled.pages[slot.slide - 1].children).find((item): item is TextNode => item.type === 'text' && item.id === slot.key.split(':')[1])!
    expect(node.content.map(paragraph => paragraph.runs[0].text)).toEqual(['Baris satu', 'Baris dua'])
    expect(node.content[1].runs[0].style).toEqual(set.doc.pages[1].children.flatMap(n => n.type === 'text' && n.id === node.id ? [n.content[0].runs[0].style] : [])[0])
    expect(texts(filled)).toContain('Geser →')
  })

  it('keeps the last line of a two-style heading set apart, and cuts a one-line answer in two for it', () => {
    const set = templateSet('sorot-malam')!
    const plan = planTemplateFill(set.doc, 3, owner)
    const slot = plan.slots.find(item => item.slide === 3)!
    const lines = (answer: string) => {
      const page = applyTemplateFill(set.doc, plan, { [slot.key]: answer }).pages[2]
      const node = walkNodes(page.children).find((item): item is TextNode => item.type === 'text' && item.id === slot.key.split(':')[1])!
      return node.content.map(line => [line.runs[0].text, line.runs[0].style.fontFamily])
    }
    expect(lines('Mau nonton nggak?')).toEqual([['Mau nonton', 'Plus Jakarta Sans'], ['nggak?', 'Playfair Display']])
    expect(lines('Tim maraton\natau dicicil?')).toEqual([['Tim maraton', 'Plus Jakarta Sans'], ['atau dicicil?', 'Playfair Display']])
    expect(lines('Satu\ndua\ntiga?').map(line => line[1])).toEqual(['Plus Jakarta Sans', 'Plus Jakarta Sans', 'Playfair Display'])
    expect(lines('Setuju?')).toEqual([['Setuju?', 'Plus Jakarta Sans']])
  })
})

describe('scriptFallback', () => {
  const script = [{ label: 'Hook', title: 'Judul', body: 'Baris 1\nBaris 2' }]
  it("takes the script's heading, body or first line by role, nothing else", () => {
    const slot = (role: string, slide = 1) => ({ key: `${slide}:n`, slide, role, prompt: '', max: 50 })
    expect(scriptFallback(slot('judul'), script)).toBe('Judul')
    expect(scriptFallback(slot('isi'), script)).toBe('Baris 1\nBaris 2')
    expect(scriptFallback(slot('subjudul'), script)).toBe('Baris 1')
    expect(scriptFallback(slot('cta'), script)).toBe('')
    expect(scriptFallback(slot('judul', 2), script)).toBe('')
  })
})

describe('approvedText', () => {
  const ctx = { font: '', letterSpacing: '', measureText(this: { font: string }, value: string) {
    const size = Number(/([\d.]+)px/.exec(this.font)![1])
    return { width: Array.from(value).length * size * 0.62, fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2 }
  } } as unknown as CanvasRenderingContext2D
  const long = 'Air yang baru mendidih bisa membuat kopimu jadi jauh lebih pahit dari yang seharusnya kamu rasakan pagi ini'
  const body = 'Tunggu tiga puluh detik setelah mendidih\nTuang pelan dari tengah ke tepi\nAduk sekali saja lalu diamkan'
  const script = Array.from({ length: 5 }, (_, index) => ({ label: 'IN', title: `${long} ${index}`, body: `${body} ${index}` }))

  it.each(TEMPLATE_SETS.map(set => [set.slug, set] as const))('%s shows every approved heading and body whole and inside its box', (_slug, set) => {
    const plan = planTemplateFill(set.doc, 5, { handle: 'tokorina', brand: 'Toko Rina' })
    const ai = Object.fromEntries(plan.slots.map(slot => [slot.key, 'AI']))
    const filled = applyTemplateFill(set.doc, plan, approvedText(plan, ai, script))
    filled.pages.forEach((page, index) => {
      const nodes = walkNodes(page.children).filter((node): node is TextNode => node.type === 'text')
      const all = nodes.map(node => node.content.map(line => line.runs[0].text).join(' ')).join(' | ')
      expect(all).toContain(script[index].title)
      expect(all).toContain(script[index].body.replaceAll('\n', ' '))
      for (const node of nodes.filter(item => /mendidih/.test(item.content.map(line => line.runs[0].text).join(' ')))) {
        const pieces = textPieces(ctx, node, name => name)
        expect(Math.max(...pieces.map(piece => piece.y + piece.h))).toBeLessThanOrEqual(node.box.height + 1)
        expect(pieces[0].style.fontSize).toBeGreaterThanOrEqual(20)
      }
    })
  })

  it('drops a tip, a figure or a placeholder the owner never approved, with the card behind it, and keeps short labels', () => {
    const words = [{ label: '', title: 'Seduh 92 derajat', body: 'Pelan' }, { label: '', title: 'Dua', body: 'Aduk' }, { label: '', title: 'Tiga', body: 'Saji' }]
    const { doc } = templateSet('daftar-rapi')!
    const plan = planTemplateFill(doc, 3, { handle: 'tokorina', brand: 'Toko Rina' })
    const tip = plan.slots.find(slot => slot.prompt.includes('Tips:'))!
    const number = plan.slots.find(slot => slot.prompt.includes('misalnya 01'))!
    const filled = dropEmptyBoxes(applyTemplateFill(doc, plan, approvedText(plan, { [tip.key]: 'Tips: pakai termometer dapur', [number.key]: '01' }, words)))
    const names = filled.pages[tip.slide - 1].children.map(node => node.name)
    expect(texts(filled).join('\n')).not.toContain('Tips:')
    expect(texts(filled)).toContain('01')
    expect(names).not.toContain('Kotak tips')
    expect(names.length).toBe(doc.pages[plan.pages[tip.slide - 1]].children.length - 2)
    const left = (text: string) => approvedText(plan, { [number.key]: text }, words)[number.key]
    expect(['92%', '68%', '[harga]', 'Cara 3'].map(left)).toEqual(['92%', '', '', 'Cara 3'])
  })

  it('leaves the body box empty rather than show a body the owner did not write', () => {
    const plan = planTemplateFill(templateSet('kabar-terkini')!.doc, 3, { handle: 'tokorina', brand: '' })
    const ai = Object.fromEntries(plan.slots.map(slot => [slot.key, 'AI']))
    const filled = approvedText(plan, ai, [{ label: '', title: 'Satu', body: '' }, { label: '', title: 'Dua', body: '' }])
    const at = (slide: number, role: string) => filled[plan.slots.find(slot => slot.slide === slide && slot.role === role)!.key]
    expect([at(2, 'judul'), at(2, 'isi'), at(2, 'lainnya')]).toEqual(['Dua', '', 'AI'])
  })
})

describe("Instagram's longest usernames", () => {
  const handle = 'sangat_panjang_sekali.namanya1'
  const owner = { handle, brand: 'Toko Rina' }
  const ctx = { font: '', letterSpacing: '', measureText(this: { font: string }, value: string) {
    const size = Number(/([\d.]+)px/.exec(this.font)![1])
    return { width: Array.from(value).length * size * 0.62, fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2 }
  } } as unknown as CanvasRenderingContext2D
  const handleBoxes = (doc: DesignDoc) => doc.pages.flatMap(page => walkNodes(page.children))
    .filter((node): node is TextNode => node.type === 'text' && node.content.some(line => line.runs.some(run => run.text.includes(handle))))

  it.each(TEMPLATE_SETS.map(set => [set.slug, set] as const))('%s keeps them on one line, in the carousel and its preview', (_slug, set) => {
    const plan = planTemplateFill(set.doc, set.doc.pages.length, owner)
    for (const node of handleBoxes(applyTemplateFill(set.doc, plan, {}))) {
      const [piece] = textPieces(ctx, node, name => name)
      expect(piece.h).toBeCloseTo(piece.style.fontSize * piece.lineHeight)
    }
    for (const node of handleBoxes(ownerText(set.doc, owner))) {
      const word = textPieces(ctx, node, name => name)[0]
      expect((handle.length + 1) * word.style.fontSize * 0.62).toBeLessThanOrEqual(node.box.width)
    }
  })

  it('leaves a short username at its designed size', () => {
    const set = templateSet('angka-bicara')!
    const boxes = applyTemplateFill(set.doc, planTemplateFill(set.doc, 3, { handle: 'tokorina', brand: '' }), {})
    const sizes = boxes.pages.flatMap(page => walkNodes(page.children)).filter((node): node is TextNode => node.type === 'text' && node.content[0].runs[0].text === '@tokorina')
      .map(node => textPieces(ctx, node, name => name)[0].style.fontSize)
    expect(sizes).toEqual([30, 30, 30])
  })
})
