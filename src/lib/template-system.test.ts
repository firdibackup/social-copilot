import { describe, expect, it } from 'vitest'
import { NO_COPIED_LOGO } from './logo-options'
import { contrast } from './pola-gpt'
import {
  alignNumbering, applyCase, bodyList, buildTemplatePrompt, checkContext, composeSlots, countIssue, coverRepeats, darkTint, DEFAULT_SYSTEM, designSources, fitSlot, parseSlots, readPrompt,
  majorityImagery, parseImageryVote, parseTemplateSystem, slotIssues, slotPlainText, scrubIdentity, scrubSubjects, slotSpecs, subjectFaults, templateColors, textFaults, textIssues,
  unifyCountTerm, variantFor, type TemplateSystem,
} from './template-system'

const blue: TemplateSystem = parseTemplateSystem({
  background: { kind: 'duotone_photo', tint: '#1E5BFF' },
  type: { headline: { look: 'heavy condensed sans', case: 'upper' }, body: { look: 'light sans', case: 'sentence' }, accent: { look: 'script', case: 'title' } },
  imagery: { kind: 'photo' },
  slots: {
    cover: [{ role: 'kicker', words: 2 }, { role: 'headline', words: 4 }, { role: 'sub', words: 8 }],
    isi: [{ role: 'title', words: 3 }, { role: 'body', words: 10 }],
    cta: [{ role: 'headline', words: 3 }, { role: 'button', words: 2 }],
  },
  cta_action: 'pill_button',
  cta_parts: 'a big arrow and a white pill button',
  summary: 'Blue duotone photo backgrounds with halftone dots.',
})!

describe('parseTemplateSystem', () => {
  it('reads the reader JSON and fills what is missing', () => {
    expect(blue.background).toEqual({ kind: 'duotone_photo', tint: '#1e5bff' })
    expect(blue.type.headline.case).toBe('upper')
    expect(blue.ctaAction).toBe('pill_button')
    expect(parseTemplateSystem({})?.slots).toEqual(DEFAULT_SYSTEM.slots)
    expect(parseTemplateSystem('x')).toBeNull()
  })
})

// Owner, 2026-12-31: a cover carried a misshapen copy of its reference's logo, because the stored summary asked for one.
describe('scrubIdentity', () => {
  it('drops the sentences that place the template\'s logo, brand name or hashtags', () => {
    expect(scrubIdentity('Use soft daylight, unframed. Centre a small brand lockup at the top and a single row of tiny italic uppercase hashtags near the bottom. Feather a green gradient up from the lower left.'))
      .toBe('Use soft daylight, unframed. Feather a green gradient up from the lower left.')
    expect(scrubIdentity('A small logo sits at the top: white on the dark cover, dark green on lighter slides.')).toBe('')
  })

  it('keeps the rest of a sentence that names it further on', () => {
    expect(scrubIdentity('Full-bleed photographs fill each slide, with a centred logo lockup at the top and a small hashtag line at the bottom.'))
      .toBe('Full-bleed photographs fill each slide.')
    expect(scrubIdentity('A small dot grid sits top right and a brand lockup top left, with a red hexagon icon and two-line wordmark.')).toBe('A small dot grid sits top right.')
  })

  it('leaves colours, handling and other motifs alone', () => {
    const text = 'Set panels in the brand colours, with a bookmark icon top right. Photos show hands and cups.'
    expect(scrubIdentity(text)).toBe(text)
  })

  it('cleans a new reading and a design already stored with a slide', () => {
    const summary = 'Warm photographs. Centre a small brand lockup at the top.'
    const read = parseTemplateSystem({ summary, cta_parts: 'a centred logo, a white pill button and a hashtag footer' })!
    expect(read).toMatchObject({ summary: 'Warm photographs.', ctaParts: 'a white pill button' })
    const headline = `[sistem] ${JSON.stringify({ ...DEFAULT_SYSTEM, summary })}\n[judul] Bangunan Beda`
    expect(parseSlots(headline)?.system?.summary).toBe('Warm photographs.')
    expect(parseTemplateSystem({ summary: 'Centre a logo at the top.', cta_parts: 'a partner-logo cluster' })).toMatchObject({ summary: DEFAULT_SYSTEM.summary, ctaParts: DEFAULT_SYSTEM.ctaParts })
  })
})

describe('slotSpecs', () => {
  it('maps the template blocks to slots and lowers a body to the template size', () => {
    expect(slotSpecs(blue, 'cover').map((spec) => spec.key)).toEqual(['kicker', 'judul', 'subjudul'])
    const isi = slotSpecs(blue, 'isi')
    expect(isi.map((spec) => spec.key)).toEqual(['judul', 'isi'])
    expect(isi[1]).toMatchObject({ min: 12, max: 16, chars: 130 })
    expect(slotSpecs(blue, 'cta').map((spec) => spec.key)).toEqual(['judul', 'tombol'])
  })

  it('drops a button without pill and puts a CTA action in the accent line', () => {
    const system = { ...blue, ctaAction: 'text_line' as const, slots: { ...blue.slots, cta: [{ role: 'headline' as const, words: 3 }, { role: 'accent' as const, words: 2 }] } }
    const cta = slotSpecs(system, 'cta')
    expect(cta.map((spec) => spec.key)).toEqual(['aksen', 'judul'])
    expect(cta[0]).toMatchObject({ min: 2, max: 6 })
  })
})

describe('checks', () => {
  const context = checkContext('{"topik":"Kenapa toko saya tiba-tiba lemot?"}', 3, 5, [])
  const spec = slotSpecs(blue, 'isi')[1]

  it('flags invented numbers, claims and filler as whole words', () => {
    expect(textIssues('Ternyata 70 persen toko dijamin cepat', context)).toEqual(expect.arrayContaining([
      'V6: uses the filler word "ternyata"', 'V7: uses the claim "dijamin", which is not in the input', 'V8: contains the number 70, which is not in the input', 'V8: uses "persen", which is not in the input',
    ]))
    expect(textIssues('Komunikasi yang jelas membantu tim kecil bekerja.', context)).toEqual([])
    expect(textIssues('Lihat 3 hal ini', context)).toEqual([])
  })

  it('checks words, sentences and the cover count', () => {
    expect(slotIssues(spec, 'Terlalu pendek.', context)[0]).toMatch(/^V2/)
    expect(slotIssues(slotSpecs(blue, 'isi')[0], 'Judul berakhir titik.', context)).toContain('V4: a title does not end with a full stop')
    expect(countIssue(['4 CARA CEPAT'], 3)).toMatch(/^V9/)
    expect(countIssue(['3 cara cepat'], 3)).toBeNull()
  })

  it('cuts to whole sentences, then whole words', () => {
    const tight = { key: 'isi' as const, min: 2, max: 6, chars: 40, type: 'body' as const }
    expect(fitSlot(tight, 'Satu dua tiga. Empat lima enam tujuh delapan.')).toBe('Satu dua tiga.')
    expect(fitSlot(tight, 'satu dua tiga empat lima enam tujuh')).toBe('satu dua tiga empat lima enam')
  })
})

describe('numbering and the cover hook', () => {
  it('numbers the content slides one way once two of them read as numbered', () => {
    expect(alignNumbering(['Cara Pertama', 'Cara Kedua', 'Cara 3'])).toEqual(['Cara 1', 'Cara 2', 'Cara 3'])
    expect(alignNumbering(['Langkah pertama', 'Cara berikutnya', 'Cara 3'])).toEqual(['Cara 1', 'Cara 2', 'Cara 3'])
    expect(alignNumbering(['Tips hemat', 'Cara 2', ''])).toEqual(['Tips hemat', 'Cara 2', ''])
    expect(alignNumbering(['Wadah rapat', 'Jauh dari cahaya', 'Giling secukupnya'])).toEqual(['Wadah rapat', 'Jauh dari cahaya', 'Giling secukupnya'])
  })

  it('leaves out a cover kicker or aksen that repeats the title', () => {
    expect(coverRepeats([{ key: 'kicker', text: 'Seduh di rumah' }, { key: 'aksen', text: '3 Cara Seduh' }, { key: 'judul', text: 'Mau Kopi Enak di Rumah?' }])).toEqual(['kicker'])
    expect(coverRepeats([{ key: 'kicker', text: 'Tips jualan' }, { key: 'judul', text: 'Kenapa toko saya lemot?' }])).toEqual([])
  })
})

describe('letter case', () => {
  it('upper and title case in Indonesian', () => {
    expect(applyCase('cara simpan biji kopi', 'upper')).toBe('CARA SIMPAN BIJI KOPI')
    expect(applyCase('simpan di wadah yang rapat', 'title')).toBe('Simpan di Wadah yang Rapat')
  })
})

describe('stored slots', () => {
  it('round-trips the system and slots and leaves other headlines alone', () => {
    const headline = composeSlots(blue, [{ key: 'judul', text: 'TOKO LEMOT?' }, { key: 'isi', text: 'Cek foto produk dulu.' }])
    const parsed = parseSlots(headline)
    expect(parsed?.system).toEqual({
      summary: blue.summary, background: blue.background, palette: blue.palette, type: blue.type,
      imagery: { cover: 'photo', isi: 'photo', cta: 'photo' }, subjects: [], ctaParts: 'a big arrow and a white pill button', ctaAction: 'pill_button', label: false,
      furniture: { counter: false, swipe: false, steps: false },
    })
    const fitted = parseTemplateSystem({ ...JSON.parse(JSON.stringify(blue)), page_counter: true, swipe_hint: true, numbered_steps: true })!
    expect(parseSlots(composeSlots(fitted, [{ key: 'judul', text: 'X' }]))?.system?.furniture).toEqual({ counter: true, swipe: true, steps: true })
    expect(parsed?.slots).toEqual([{ key: 'judul', text: 'TOKO LEMOT?' }, { key: 'isi', text: 'Cek foto produk dulu.' }])
    expect(slotPlainText(headline)).toBe('TOKO LEMOT?\nCek foto produk dulu.')
    expect(parseSlots('# Judul\n1. langkah')).toBeNull()
    expect(slotPlainText('biasa')).toBe('biasa')
  })
})

describe('colours', () => {
  it('darkens a brand primary until white passes and keeps the template palette without brand colours', () => {
    const tint = darkTint('#c8a27a')
    expect(contrast(tint, '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(darkTint('#c8a27a', 7), '#ffffff')).toBeGreaterThanOrEqual(7)
    const washed = templateColors(blue, [{ hex: '#6f4e37', role: 'utama' }])
    expect(washed).toContain('soft gradient over the background photo')
    expect(washed).toContain('every photo keeps its natural full colours')
    expect(washed).not.toMatch(/ duotone/)
    const paper = { ...blue, background: { kind: 'paper' as const, tint: null }, type: { ...blue.type, headline: { look: 'serif', case: 'sentence' as const, color: 'accent' as const } } }
    expect(templateColors(paper, [{ hex: '#2b1d14', role: 'teks' }, { hex: '#e07a3f', role: 'aksen' }, { hex: '#6f4e37', role: 'utama' }])).toContain('headlines #e07a3f')
    expect(templateColors(blue, [])).toMatch(/^Keep the template's own colours/)
  })
})

describe('variants and prompts', () => {
  it('never repeats a layout on two inner slides in a row', () => {
    const layouts = [0, 1, 2, 3].map((index) => variantFor(blue, index, 'a big title'))
    expect(new Set(layouts.slice(0, 3)).size).toBe(3)
    expect(layouts[3]).toBe(layouts[0])
    expect(layouts[2]).toContain('never the same picture twice')
  })

  it('names the template images, the cover and the previous slide in order', () => {
    const names = { templates: [{ role: 'cover' as const, name: 'image1' }, { role: 'isi' as const, name: 'image2' }, { role: 'cta' as const, name: 'image3' }], cover: 'image4', previous: 'image5' }
    const prompt = buildTemplatePrompt({
      role: 'isi', index: 3, total: 5, system: blue, slots: [{ key: 'judul', text: 'FOTO TERLALU BESAR' }], scene: 'a phone loading a shop', colors: 'blue', extra: [], ownPhoto: false, pack: true, aspect: '4:5 portrait',
    }, names, 'V2')
    expect(prompt).toContain('image1, image2 and image3 are the cover, an inner slide and the closing slide of one carousel template from another brand')
    expect(prompt).toContain('image4 is slide 1 of THIS carousel, already finished, and image5 is the slide just before this one')
    expect(prompt).toContain('- headline (heavy condensed sans): "FOTO TERLALU BESAR"')
    expect(prompt).toContain('at least 40 px of clear background between every text block and every picture')
    expect(prompt).toContain('show no readable words or numbers')
    expect(prompt).not.toContain('page counter')
    // Owner, 2026-12-23: a duotone template still gets photos in colour.
    expect(prompt).toContain('Every photo is in full natural colour')
    // Owner, 2026-12-23: the template's logo box is left out, never drawn with the brand name.
    const boxed = buildTemplatePrompt({
      role: 'cover', index: 1, total: 5, system: { ...blue, label: true }, slots: [{ key: 'judul', text: 'FOTO' }], scene: 'a phone', colors: 'blue', extra: [], ownPhoto: false, pack: true, aspect: '4:5 portrait',
    }, names, 'V1')
    expect(boxed).toContain(NO_COPIED_LOGO)
    expect(prompt).toContain(NO_COPIED_LOGO)
    expect(boxed).not.toContain('logo box:')
    const fitted = { ...blue, furniture: { counter: true, swipe: true, steps: true } }
    const steps = buildTemplatePrompt({
      role: 'isi', index: 3, total: 5, system: fitted, slots: [{ key: 'isi', text: 'Pakai wadah kedap udara. Simpan di tempat gelap.' }], scene: 'x', colors: 'c', extra: [], ownPhoto: false, pack: false, aspect: '4:5 portrait', language: 'id',
    }, names, 'V1')
    expect(steps).toContain('- page counter, in the template\'s counter pill: "3/5"')
    expect(steps).toContain('the number 2 in its circle): "Simpan di tempat gelap."')
    expect(steps).toContain('- swipe pill, as in the template: "Geser ke kanan"')
    const single = buildTemplatePrompt({
      role: 'cta', index: 5, total: 5, system: blue, slots: [], scene: 'x', colors: 'c', extra: [], ownPhoto: false, pack: false, aspect: '4:5 portrait',
    }, { templates: [{ role: 'single', name: 'image1' }], cover: 'image2', previous: null }, '')
    expect(single).toContain('image1 is the only design reference')
    expect(single).toContain('image2 is slide 1 of THIS carousel, already finished. Keep the same background layer')
  })
})

describe('designSources', () => {
  it('takes one image per role of a pack, in cover, isi, cta order', () => {
    const slides = [
      { role: 'cover' as const, example: 'c', referenceImageId: null },
      { role: 'isi' as const, example: 'i', referenceImageId: null },
      { role: 'isi' as const, example: 'i', referenceImageId: null },
      { role: 'cta' as const, example: 'a', referenceImageId: null },
    ]
    expect(designSources(slides)).toEqual({ pack: true, items: [{ role: 'cover', id: 'c' }, { role: 'isi', id: 'i' }, { role: 'cta', id: 'a' }] })
  })

  it('reads one shared image as a single reference, and none as no design', () => {
    const shared = [{ role: 'cover' as const, example: null, referenceImageId: 'r' }, { role: 'cta' as const, example: null, referenceImageId: 'r' }]
    expect(designSources(shared)).toEqual({ pack: false, items: [{ role: 'single', id: 'r' }] })
    expect(designSources([{ role: 'cover', example: null, referenceImageId: null }])).toBeNull()
  })

  it('names the images it asks the reader about', () => {
    expect(readPrompt(['cover', 'isi', 'cta'])).toMatch(/^image1, image2 and image3 are the cover, an inner slide and the closing slide of ONE/)
    expect(readPrompt(['single'])).toMatch(/^image1 is one slide of an Instagram design/)
  })
})

describe('cover of one hook (QA-FINAL-2 W3)', () => {
  it('keeps one small line above the title when the template has a kicker and an accent line', () => {
    const stacked = parseTemplateSystem({
      slots: { cover: [{ role: 'kicker', words: 2 }, { role: 'accent', words: 3 }, { role: 'headline', words: 4 }, { role: 'card_title', words: 3 }, { role: 'card_body', words: 12 }] },
    })!
    expect(slotSpecs(stacked, 'cover').map((spec) => spec.key)).toEqual(['aksen', 'judul', 'subjudul', 'isi'])
    expect(slotSpecs(stacked, 'isi').map((spec) => spec.key)).toEqual(['judul', 'isi'])
  })
})

describe('picture kind per role (QA-FINAL-2 W4)', () => {
  const borcelle = parseTemplateSystem({
    imagery: { cover: 'illustration', isi: 'photo', cta: 'illustration' },
    subjects: ['Cabbage', 'tomato', 'carrot', '<b>'],
    summary: 'Cream paper with cabbages and a tomato cropped at the edges; a framed photo on inner slides.',
    cta_parts: 'a centred carrot pile illustration and an arrow',
  })!

  it('reads one kind per role, and an older single kind for every role', () => {
    expect(borcelle.imagery).toEqual({ cover: 'illustration', isi: 'photo', cta: 'illustration' })
    expect(parseTemplateSystem({ imagery: { kind: 'photo' } })!.imagery).toEqual({ cover: 'photo', isi: 'photo', cta: 'photo' })
    expect(parseTemplateSystem({ imagery: { cover: 'illustration' } })!.imagery).toEqual({ cover: 'illustration', isi: 'illustration', cta: 'illustration' })
    const stored = parseSlots(composeSlots(borcelle, [{ key: 'judul', text: 'X' }]))!.system!
    expect(stored.imagery).toEqual(borcelle.imagery)
    expect(stored.subjects).toEqual(['cabbage', 'tomato', 'carrot'])
  })

  it('keeps the majority of three readings per role, a tie going to photo', () => {
    const votes = [{ cover: 'illustration', isi: 'illustration', cta: 'illustration' }, parseImageryVote({ cover: 'illustration', isi: 'photo', cta: 'illustration' }), parseImageryVote({ cover: 'none', isi: 'photo' })] as const
    expect(majorityImagery([...votes], DEFAULT_SYSTEM.imagery)).toEqual({ cover: 'illustration', isi: 'photo', cta: 'illustration' })
    expect(majorityImagery([{ isi: 'illustration' }, { isi: 'photo' }, {}], DEFAULT_SYSTEM.imagery).isi).toBe('photo')
    expect(majorityImagery([{ cover: 'illustration' }, {}, { cover: 'illustration' }], DEFAULT_SYSTEM.imagery)).toEqual({ cover: 'illustration', isi: 'illustration', cta: 'illustration' })
    expect(parseImageryVote({ imagery: { cover: 'photograph' } })).toEqual({ cover: 'photo' })
  })

  it('asks for photos only on the roles whose template pictures are photos', () => {
    const names = { templates: [{ role: 'cover' as const, name: 'image1' }, { role: 'isi' as const, name: 'image2' }, { role: 'cta' as const, name: 'image3' }], cover: 'image4', previous: null }
    const base = { index: 2, total: 5, system: borcelle, slots: [{ key: 'judul' as const, text: 'Giling secukupnya' }], colors: 'c', extra: [], ownPhoto: false, pack: true, aspect: '4:5 portrait' }
    const isi = buildTemplatePrompt({ ...base, role: 'isi', scene: 'a hand grinder with coffee beans' }, names, 'V1')
    expect(isi).toContain('real photographs framed and cropped like the template\'s, never drawn illustrations')
    expect(isi).not.toContain('uses no photographs')
    const cta = buildTemplatePrompt({ ...base, role: 'cta', index: 5, scene: 'a coffee cup' }, names, '')
    expect(cta).toContain('uses no photographs on this kind of slide')
    expect(isi).not.toContain('full natural colour')
    expect(variantFor(borcelle, 1, 'x')).toContain('framed photo')
  })
})

describe('template content stays out (QA-FINAL-2 W2)', () => {
  const borcelle = parseTemplateSystem({
    subjects: ['cabbage', 'tomato', 'carrot'],
    summary: 'Cream paper with cabbages and a tomato cropped at the edges.',
    cta_parts: 'a centred carrot pile illustration and an arrow',
  })!

  it('takes the template\'s subjects out of the descriptions and forbids them on the slide', () => {
    expect(borcelle.summary).toBe('Cream paper with topic object and a topic object cropped at the edges.')
    expect(borcelle.ctaParts).toBe('a centred topic object pile illustration and an arrow')
    expect(scrubSubjects('a 3D browser-window icon', ['browser window'])).toBe('a 3D topic object icon')
    const prompt = buildTemplatePrompt({
      role: 'cta', index: 5, total: 5, system: borcelle, slots: [], scene: 'a coffee cup and a bag of beans', colors: 'c', extra: [], ownPhoto: false, pack: true, aspect: '4:5 portrait',
    }, { templates: [{ role: 'cta', name: 'image1' }], cover: null, previous: null }, '')
    expect(prompt).toContain('The template images give only the style, never the content')
    expect(prompt).toContain('do not draw cabbage, tomato and carrot')
  })

  it('lets the finished cover decide the colours of every later slide, and keeps the pack\'s sample text off', () => {
    const base = { total: 3, system: borcelle, slots: [{ key: 'judul' as const, text: 'Giling secukupnya' }], scene: 'a coffee cup', colors: 'Background #151515', extra: [], ownPhoto: false, pack: true, aspect: '4:5 portrait' }
    const templates = [{ role: 'cover' as const, name: 'image1' }, { role: 'isi' as const, name: 'image2' }, { role: 'cta' as const, name: 'image3' }]
    const isi = buildTemplatePrompt({ ...base, role: 'isi', index: 2 }, { templates, cover: 'image4', previous: null }, 'V1')
    const cta = buildTemplatePrompt({ ...base, role: 'cta', index: 3 }, { templates, cover: 'image4', previous: 'image5' }, '')
    for (const prompt of [isi, cta]) {
      expect(prompt).toContain('Colour match: image4 decides the colours')
      expect(prompt.indexOf('Colour match')).toBeGreaterThan(prompt.indexOf('Colours: Background #151515'))
    }
    const cover = buildTemplatePrompt({ ...base, role: 'cover', index: 1 }, { templates, cover: null, previous: null }, '')
    expect(cover).not.toContain('Colour match')
    expect(cover).toContain('"@reallygreatsite"')
    expect(cover).toContain('never drawn empty')
  })

  it('reads a numbered or bulleted body as a list, and a sentence with numbers as a sentence', () => {
    expect(bodyList('KUNCI: 1 TIRED, 2 BORING, 3 EXCITED, 4 CONFUSING, 5 BORED. TANYA DULU, SIAPA YANG MERASAKAN?')).toEqual({
      lead: 'KUNCI:',
      items: [{ mark: '1', text: 'TIRED' }, { mark: '2', text: 'BORING' }, { mark: '3', text: 'EXCITED' }, { mark: '4', text: 'CONFUSING' }, { mark: '5', text: 'BORED' }],
      tail: 'TANYA DULU, SIAPA YANG MERASAKAN?',
    })
    expect(bodyList('Tulis 1 untuk jerawat, 2 badan kurus, dan 3 baju longgar. Tambah satu kalimat alasan kamu memilihnya.')).toEqual({
      lead: 'Tulis',
      items: [{ mark: '1', text: 'untuk jerawat' }, { mark: '2', text: 'badan kurus' }, { mark: '3', text: 'baju longgar' }],
      tail: 'Tambah satu kalimat alasan kamu memilihnya.',
    })
    expect(bodyList('Siapkan:\n- gelas\n- kopi bubuk')?.items).toEqual([{ mark: '•', text: 'gelas' }, { mark: '•', text: 'kopi bubuk' }])
    expect(bodyList('Rumah 1 lantai dengan 2 kamar tidur dan carport.')).toBeNull()
    expect(bodyList('Harga mulai Rp1.500 untuk 2 gelas.')).toBeNull()
    expect(bodyList('Pilih 1, 2 atau 3 di kolom komentar.')).toBeNull()
    expect(bodyList('1. Buka aplikasi 2. Pilih menu 3. Bayar')?.items.map((item) => item.text)).toEqual(['Buka aplikasi', 'Pilih menu', 'Bayar'])
  })

  it('keeps amounts in their sentence instead of making them steps', () => {
    for (const text of [
      'Villa 91 m² dengan 3+1 kamar tidur, Hiro 74 m² dengan 2. Lahannya sama, 60 m².',
      'Ada 2+1 kamar mandi, 2 di antaranya di lantai atas.',
      'Hiro cukup dengan 1 ruang keluarga, sedangkan Villa 2. Lahannya sama.',
      'Villa: 1 carport, 2 kamar mandi, 3 kamar tidur.',
      'Villa punya 1 taman kecil, 2 teras dan dapur.',
      'Campur 1 sdm kopi, 2 gelas air panas.',
      'Anggaran 1/2 gaji, 2 tabungan darurat.',
    ]) expect(bodyList(text), text).toBeNull()
  })

  it('sets a list body as styled rows in the template\'s look, not as one paragraph', () => {
    const base = { total: 3, system: borcelle, scene: 'a quiz', colors: 'Background #151515', extra: [], ownPhoto: false, pack: true, aspect: '4:5 portrait' }
    const names = { templates: [{ role: 'isi' as const, name: 'image1' }], cover: 'image2', previous: null }
    const slots = [{ key: 'judul' as const, text: 'Kunci Jawaban' }, { key: 'isi' as const, text: 'Kunci: 1 tired, 2 boring, 3 excited. Siapa yang merasakan?' }]
    const prompt = buildTemplatePrompt({ ...base, role: 'isi', index: 2, slots }, names, 'V1')
    expect(prompt).toContain('- body, before the list')
    expect(prompt).toContain('marked "2": "boring"')
    expect(prompt).toContain('- body, after the list')
    expect(prompt).toContain('3 separate rows stacked under each other')
    expect(prompt).toContain('like the template\'s own shapes')
    expect(prompt).not.toContain('"Kunci: 1 tired')
    const plain = buildTemplatePrompt({ ...base, role: 'isi', index: 2, slots: [{ key: 'isi' as const, text: 'Giling secukupnya sebelum seduh.' }] }, names, 'V1')
    expect(plain).not.toContain('List:')
  })

  it('names a template subject the drawn slide shows, unless its scene asks for it', () => {
    expect(subjectFaults(['cabbage', 'tomato'], ['cabbage', 'coffee cup'], 'a coffee cup')).toEqual(['shows cabbage from the template, which is not this slide\'s topic'])
    expect(subjectFaults(['tomato'], ['tomato'], 'a tomato salad')).toEqual([])
    expect(subjectFaults(['tomato'], 'no', 'x')).toEqual([])
  })
})

describe('text read back (QA-FINAL-2 t3)', () => {
  it('finds a full stop drawn as a comma and tolerates one misread word', () => {
    const expected = ['Aromanya gampang pudar bila salah simpan. Coba tiga langkah sederhana ini di rumah.']
    expect(textFaults(expected, ['Aromanya gampang pudar bila', 'salah simpan, Coba tiga langkah', 'sederhana ini di rumah.'])).toEqual(['"simpan. coba" was written "simpan, coba"'])
    expect(textFaults(expected, ['Aromanya gampang pudar bila salah simpan.', 'Coba tiga langkah sederhana ini di rumah.'])).toEqual([])
    expect(textFaults(expected, ['Aromanya gampang pudar bila salah simpan. Coba tiga langkh sederhana ini di rumah.'])).toEqual([])
    expect(textFaults(expected, ['Aromanya pudar bila salah simpan. Coba tiga langkh sederhana ini di rumah.'])).toEqual(['words missing or misspelt: gampang, langkah'])
  })

  it('gives the points one word across the cover', () => {
    expect(unifyCountTerm(['3 kebiasaan', 'Biji kopi cepat hambar?', 'Aromanya pudar bila salah simpan. Coba tiga langkah sederhana ini.']))
      .toEqual(['3 kebiasaan', 'Biji kopi cepat hambar?', 'Aromanya pudar bila salah simpan. Coba tiga kebiasaan sederhana ini.'])
    expect(unifyCountTerm(['3 Cara Seduh', 'TIGA LANGKAH MUDAH'])).toEqual(['3 Cara Seduh', 'TIGA CARA MUDAH'])
    expect(unifyCountTerm(['Kopi enak', 'tanpa mesin'])).toEqual(['Kopi enak', 'tanpa mesin'])
    expect(countIssue(['5 kebiasaan'], 3)).toMatch(/^V9/)
  })
})
