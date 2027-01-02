import { describe, expect, it } from 'vitest'
import { slidePhotos, TEMPLATE_SETS, templateSet } from '@/content/templates'
import { textPieces } from './design-canvas'
import type { DesignDoc, TextNode } from './design-doc'
import { walkNodes } from './design-doc'
import { fitWords } from './template-fit'
import { applyTemplateFill, approvedText, dropEmptyBoxes, englishFixedWords, ownerText, ownHandles, plainPages, planPages, planTemplateFill, scriptFallback, setText } from './template-fill'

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

  it('gives a page drawn for one kind of slide only the slide that matches it, and the plain pages to the rest', () => {
    const slide = (title: string, body = '') => ({ label: '', title, body })
    const script = [slide('Turnamen'), slide('Jadwal'), slide('Hadiah juara', 'Rp5 juta'), slide('Syarat'), slide('Format', 'Bagan gugur, semifinal lalu final'), slide('Daftar')]
    // Page 3 is the bracket: it waits for the slide about the format, and "Hadiah juara" gets a plain page.
    expect(planPages(5, 6, script, { 3: 'bagan|babak|semifinal' })).toEqual([0, 1, 2, 1, 3, 4])
    // Nothing matches: the bracket is left out.
    expect(planPages(5, 5, script.slice(0, 4).concat(slide('Daftar')), { 3: 'bagan' })).toEqual([0, 1, 2, 1, 4])
    // Without a script or plain pages the order stays as before.
    expect(planPages(5, 6, undefined, { 3: 'bagan' })).toEqual([0, 1, 2, 3, 1, 4])
    expect(planPages(3, 4, script, { 1: 'bagan' })).toEqual([0, 1, 1, 2])
  })

  it('gives each special page a slide that fits it, even when one slide fits two pages', () => {
    const script = [
      { label: '', title: 'Ayo lari', body: '' },
      { label: '', title: 'Rute dan titik kumpul', body: 'Rute 5K, rute 10K, kumpul di gerbang utara.' },
      { label: '', title: 'Sebelum start', body: 'Tidur cukup\nSarapan ringan' },
      { label: '', title: 'Hadiah', body: 'Medali finisher.' },
      { label: '', title: 'Daftar', body: '' },
    ]
    // Page 1 is a list (line breaks or commas), page 2 a route map: slide 2 fits both, slide 3 only the list.
    expect(planPages(5, 5, script, { 1: '\\n|([^,.\\n]+,){2,}', 2: '\\b(rute|titik kumpul)\\b' })).toEqual([0, 2, 1, 3, 4])
    // A '\n' pattern meets only a line break in the slide, not the join between its title and body.
    expect(planPages(4, 4, script, { 1: '\\n' })).toEqual([0, 2, 1, 3])
  })

  it('draws a page with a photo again only while spare photos last, between pages without one', () => {
    const script = Array.from({ length: 9 }, (_, index) => ({ label: '', title: `Slide ${index + 1}`, body: '' }))
    // Pages 1 and 2 carry a photo, page 3 does not. Without spares only page 3 comes back.
    expect(planPages(5, 7, script, {}, [1, 1, 1, 0, 1])).toEqual([0, 1, 2, 3, 3, 3, 4])
    // Two spare photos: pages 1 and 2 come back once each, between the text pages, then page 3 alone.
    expect(planPages(5, 9, script, {}, [1, 1, 1, 0, 1], 2)).toEqual([0, 1, 2, 3, 1, 2, 3, 3, 4])
    // A page with two slots needs two spares; one spare goes to the page with one slot.
    expect(planPages(5, 8, script, {}, [1, 2, 1, 0, 1], 1)).toEqual([0, 1, 2, 3, 2, 3, 3, 4])
    // Every free page has a photo and no spare is left: they take turns as before.
    expect(planPages(4, 6, script, {}, [1, 1, 1, 1])).toEqual([0, 1, 2, 1, 2, 3])
    // One spare and photos on every page: the turns go on past the page that took it.
    expect(planPages(5, 9, script, {}, [1, 1, 1, 1, 1], 1)).toEqual([0, 1, 2, 3, 1, 2, 3, 1, 4])
  })
})

describe('planTemplateFill + applyTemplateFill', () => {
  const owner = { handle: 'tokorina', brand: 'Toko Rina' }

  it('hides a list row whose boxes the AI left empty, with its number and line, and keeps the written rows', () => {
    const doc = structuredClone(templateSet('daftar-rapi')!.doc)
    const box = walkNodes(doc.pages[0].children).find((node): node is TextNode => node.type === 'text')!
    const text = (id: string, role: string, ai: boolean): TextNode => ({ ...structuredClone(box), id,
      data: { carousely: { role, field: ai ? { kind: 'text', mode: 'ai', prompt: 'Poin', length: 'auto' } : { kind: 'text', mode: 'static' } } } })
    const line = { ...structuredClone(doc.pages[0].children.find(node => node.type === 'shape')!), id: 'line-2', data: { carousely: { role: 'baris-2' } } }
    doc.pages = [{ ...doc.pages[0], children: [text('point-1', 'baris-1', true), text('number-2', 'baris-2', false), text('point-2', 'baris-2', true), line, text('title', 'judul', true)] }]
    const plan = planTemplateFill(doc, 1, owner)
    // A row box is asked as an ordinary extra box: left empty it falls back to nothing, never to the script.
    expect(plan.slots.find(slot => slot.key === '1:point-2')?.role).toBe('lainnya')
    const shown = (texts: Record<string, string>) => applyTemplateFill(doc, plan, texts).pages[0].children.filter(node => !node.hidden).map(node => node.id)
    expect(shown({ '1:point-1': 'Satu', '1:point-2': '', '1:title': 'Judul' })).toEqual(['point-1', 'title'])
    expect(shown({ '1:point-1': 'Satu', '1:point-2': 'Dua', '1:title': 'Judul' })).toEqual(['point-1', 'number-2', 'point-2', 'line-2', 'title'])
  })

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

describe('ownHandles', () => {
  it("puts the owner's handle in place of one the AI made up, and keeps the script's and the owner's", () => {
    // Set 3: klub-bara's closing said "DM @klubbara untuk pesan" for a brand called Arena Kita.
    expect(ownHandles('DM @klubbara untuk pesan', 'Promo padel', 'arenakita.uji')).toBe('DM @arenakita.uji untuk pesan')
    expect(ownHandles('Ikuti @klubbara.', '', 'arenakita.uji')).toBe('Ikuti @arenakita.uji.')
    expect(ownHandles('Kata @PSSI hari ini', 'Rilis dari @pssi', 'arenakita.uji')).toBe('Kata @PSSI hari ini')
    expect(ownHandles('Ikuti @arenakita.uji', '', 'arenakita.uji')).toBe('Ikuti @arenakita.uji')
  })

  it('leaves out a made-up handle without an account, and never touches e-mail addresses', () => {
    expect(ownHandles('DM @klubbara untuk pesan', '', '')).toBe('DM untuk pesan')
    expect(ownHandles('@klubbara', '', '')).toBe('')
    expect(ownHandles('Tulis ke halo@klub.id', '', 'arenakita.uji')).toBe('Tulis ke halo@klub.id')
    expect(ownHandles('21 Desember  ·  Sumber: BPBD', '', '')).toBe('21 Desember  ·  Sumber: BPBD')
  })
})

describe('scriptFallback', () => {
  const script = [{ label: 'Hook', title: 'Judul', body: 'Baris 1\nBaris 2' }]
  it("takes the script's heading, body or first line by role, nothing else", () => {
    const slot = (role: string, slide = 1) => ({ key: `${slide}:n`, slide, role, prompt: '', max: 50, holds: 50 })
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

  it.each(TEMPLATE_SETS.map(set => [set.slug, set] as const))('%s shows every approved heading, and its body up to the last sentence that fits, readable on a phone', (_slug, set) => {
    const plan = planTemplateFill(set.doc, 5, { handle: 'tokorina', brand: 'Toko Rina' }, script, plainPages(set.doc, set.fit))
    const ai = Object.fromEntries(plan.slots.map(slot => [slot.key, 'AI']))
    const filled = applyTemplateFill(set.doc, plan, approvedText(plan, ai, script))
    filled.pages.map(page => fitWords(ctx, page, name => name)).forEach((page, index) => {
      const nodes = walkNodes(page.children).filter((node): node is TextNode => node.type === 'text')
      const all = nodes.map(node => node.content.map(line => line.runs[0].text).join(' ')).join(' | ')
      expect(all).toContain(script[index].title)
      // A last page with room for a heading only keeps the heading whole; this one is far longer than a real one.
      const room = plan.slots.filter(slot => slot.slide === index + 1 && ['judul', 'isi'].includes(slot.role)).length
      if (room > 1) expect(all).toContain(script[index].body.split('\n')[0])
      for (const node of nodes.filter(item => /mendidih/.test(item.content.map(line => line.runs[0].text).join(' ')))) {
        const pieces = textPieces(ctx, node, name => name)
        expect(Math.max(...pieces.map(piece => piece.y + piece.h))).toBeLessThanOrEqual(node.box.height + 1)
        expect(pieces[0].style.fontSize).toBeGreaterThanOrEqual(32)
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

  it('takes the button away with its words', () => {
    for (const slug of ['garis-jingga', 'kotak-kuning', 'pita-hijau']) {
      const doc = templateSet(slug)!.doc
      const plan = planTemplateFill(doc, 2, { handle: 'tokorina', brand: '' })
      const without = (word: string) => dropEmptyBoxes(applyTemplateFill(doc, plan, Object.fromEntries(plan.slots.map(slot => [slot.key, slot.role === 'cta' ? word : 'Kata'])))).pages[1].children.map(node => node.name)
      expect(without('Tulis')).toContain('Tombol')
      expect(without('')).not.toContain('Tombol')
    }
  })

  it('leaves the body box empty rather than show a body the owner did not write', () => {
    const plan = planTemplateFill(templateSet('kabar-terkini')!.doc, 3, { handle: 'tokorina', brand: '' })
    const ai = Object.fromEntries(plan.slots.map(slot => [slot.key, 'AI']))
    const filled = approvedText(plan, ai, [{ label: '', title: 'Satu', body: '' }, { label: '', title: 'Dua', body: '' }])
    const at = (slide: number, role: string) => filled[plan.slots.find(slot => slot.slide === slide && slot.role === role)!.key]
    expect([at(2, 'judul'), at(2, 'isi'), at(2, 'lainnya')]).toEqual(['Dua', '', 'AI'])
  })
})

describe('fitWords', () => {
  const ctx = { font: '', letterSpacing: '', measureText(this: { font: string }, value: string) {
    const size = Number(/([\d.]+)px/.exec(this.font)![1])
    return { width: Array.from(value).length * size * 0.5, fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2 }
  } } as unknown as CanvasRenderingContext2D
  const { doc } = templateSet('kartu-kaca')!
  const page = doc.pages[1]
  const fitted = (text: string, width: number, height: number) => {
    const from = page.children.find((node): node is TextNode => node.type === 'text')!
    const base = { ...from, content: from.content.map(line => ({ ...line, style: { ...line.style, align: 'left' as const } })) }
    const node = setText({ ...base, transform: { ...from.transform, x: 96, y: 600 }, size: { width, height }, box: { ...from.box, width, height, autoFit: { enabled: true, min: 32, max: 32 } } }, text)
    return fitWords(ctx, { ...page, children: [node] }, name => name).children[0] as TextNode
  }
  const said = (node: TextNode) => node.content.map(line => line.runs[0].text).join('\n')

  it('ends a text that is too long at a sentence, never with smaller type', () => {
    const short = fitted('Seduh pelan saja. Airnya jangan mendidih supaya rasanya tidak pahit.', 300, 90)
    expect(said(short)).toBe('Seduh pelan saja.')
    expect(short.box.width).toBe(300)
  })

  it('gives one long name a wider box instead of cutting it', () => {
    const wide = fitted('@sangat_panjang_sekali.namanya1', 300, 44)
    expect(said(wide)).toBe('@sangat_panjang_sekali.namanya1')
    expect(wide.box.width).toBeGreaterThanOrEqual(31 * 16)
  })

  it('leaves a text that fits alone', () => expect(fitted('Pas', 300, 44).box.width).toBe(300))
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

  it.each(TEMPLATE_SETS.map(set => [set.slug, set] as const))('%s keeps them whole and readable inside their box, in the carousel and its preview', (_slug, set) => {
    const plan = planTemplateFill(set.doc, set.doc.pages.length, owner)
    for (const doc of [applyTemplateFill(set.doc, plan, {}), ownerText(set.doc, owner)]) {
      for (const node of handleBoxes({ ...doc, pages: doc.pages.map(page => fitWords(ctx, page, name => name)) })) {
        const pieces = textPieces(ctx, node, name => name)
        expect(Math.min(...pieces.map(piece => piece.style.fontSize))).toBeGreaterThanOrEqual(32)
        expect(pieces.reduce((sum, piece) => sum + piece.h, 0)).toBeLessThanOrEqual(Math.max(node.box.height + 1, pieces[0].style.fontSize * pieces[0].lineHeight))
        expect(node.transform.x + node.box.width).toBeLessThanOrEqual(1080)
      }
    }
  })

  it('leaves a short username at its designed size', () => {
    const set = templateSet('angka-bicara')!
    const boxes = applyTemplateFill(set.doc, planTemplateFill(set.doc, 3, { handle: 'tokorina', brand: '' }), {})
    const sizes = boxes.pages.flatMap(page => walkNodes(page.children)).filter((node): node is TextNode => node.type === 'text' && node.content[0].runs[0].text === '@tokorina')
      .map(node => textPieces(ctx, node, name => name)[0].style.fontSize)
    expect(sizes).toEqual([32, 32, 32])
  })
})

describe('slidePhotos', () => {
  it('shows a page drawn twice with a photo the carousel has not used, else its own', () => {
    const set = { ...templateSet('berita-bola')!, spare: ['lari-pagi-sepatu'] as const }
    // Cover (stadium), "Yang terjadi" (training photo) three times, the text page without a photo, closing (ball).
    const photos = slidePhotos(set, [0, 1, 2, 1, 1, 4]).map(slots => Object.values(slots))
    expect(photos[1]).toEqual(['berita-bola-latihan-band'])
    expect(photos[2]).toEqual([])
    expect(photos[3]).toEqual(['lari-pagi-sepatu'])
    // No spare left and every set photo already shown: the page keeps its own photo rather than lose it.
    expect(photos[4]).toEqual(['berita-bola-latihan-band'])
    // A page drawn twice takes a set photo no slide of this carousel shows.
    expect(slidePhotos({ ...templateSet('berita-bola')!, spare: [] }, [0, 1, 1, 2]).map(slots => Object.values(slots)))
      .toEqual([['berita-bola-stadion'], ['berita-bola-latihan-band'], ['berita-bola-bola-band'], []])
    // The set's own spares come first.
    expect(Object.values(slidePhotos(templateSet('berita-bola')!, [0, 1, 1, 2])[2])).toEqual(['berita-bola-tribun'])
  })
})

describe('englishFixedWords', () => {
  it('leaves no Indonesian fixed words in the sets that have them', () => {
    for (const set of TEMPLATE_SETS) {
      const plan = planTemplateFill(set.doc, set.doc.pages.length, { handle: 'kopi.uji', brand: 'Kopi Uji', website: null })
      const fixed = JSON.stringify(englishFixedWords(applyTemplateFill(set.doc, plan, {})))
      expect(fixed, set.slug).not.toMatch(/"text":"(Geser|INTINYA|Intinya)/)
    }
  })
})
