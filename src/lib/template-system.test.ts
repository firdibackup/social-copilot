import { describe, expect, it } from 'vitest'
import { contrast } from './pola-gpt'
import {
  applyCase, buildTemplatePrompt, checkContext, composeSlots, countIssue, darkTint, DEFAULT_SYSTEM, designSources, fitSlot, parseSlots, readPrompt,
  parseTemplateSystem, slotIssues, slotPlainText, slotSpecs, templateColors, textIssues, variantFor, type TemplateSystem,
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
      imagery: 'photo', ctaParts: 'a big arrow and a white pill button', ctaAction: 'pill_button', label: false,
    })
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
    expect(templateColors(blue, [{ hex: '#6f4e37', role: 'utama' }])).toContain('duotone')
    expect(templateColors(blue, [])).toMatch(/^Keep the template's own colours/)
  })
})

describe('variants and prompts', () => {
  it('never repeats a layout on two inner slides in a row', () => {
    const layouts = [0, 1, 2, 3].map((index) => variantFor(blue, index, 'a big title'))
    expect(new Set(layouts.slice(0, 3)).size).toBe(3)
    expect(layouts[3]).toBe(layouts[0])
  })

  it('names the template images, the cover and the previous slide in order', () => {
    const names = { templates: [{ role: 'cover' as const, name: 'image1' }, { role: 'isi' as const, name: 'image2' }, { role: 'cta' as const, name: 'image3' }], cover: 'image4', previous: 'image5' }
    const prompt = buildTemplatePrompt({
      role: 'isi', index: 3, total: 5, system: blue, slots: [{ key: 'judul', text: 'FOTO TERLALU BESAR' }], scene: 'a phone loading a shop', colors: 'blue', extra: [], ownPhoto: false, pack: true, aspect: '4:5 portrait',
    }, names, 'V2')
    expect(prompt).toContain('image1, image2 and image3 are the cover, an inner slide and the closing slide of one carousel template from another brand')
    expect(prompt).toContain('image4 is slide 1 of THIS carousel, already finished, and image5 is the slide just before this one')
    expect(prompt).toContain('- headline (heavy condensed sans): "FOTO TERLALU BESAR"')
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
