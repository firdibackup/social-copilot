import { describe, expect, it, vi } from 'vitest'
import { AUTO_TEMPLATE, chosenTemplate, designTint, draftDesign, editorChoice, kindPatch, withDraftDesign, type DesignChoice } from './design-panel'
import { OFFERED_SETS, templateSet } from '@/content/templates'
import { FIELD_SETS, isTemplateField, KIND_SHAPES, SHAPE_SETS, TEMPLATE_KINDS } from '@/lib/template-pick'

vi.mock('./template-picker', () => ({ brandedPreview: vi.fn(), TemplateThumb: vi.fn() }))

const AI: DesignChoice = { mode: 'ai', slug: 'label-tegas', kind: 'promo', original: true, palette: null, style: 'bold' }
const AUTO: DesignChoice = { mode: 'template', slug: AUTO_TEMPLATE, kind: null, original: false, palette: null, style: null }

describe('editorChoice', () => {
  it("opens a story as a template picked by AI and keeps the owner's stored choice as it was", () => {
    expect(editorChoice(AI, true)).toEqual({ mode: 'template', slug: AUTO_TEMPLATE, kind: null, original: true, palette: null, style: null })
    expect(AI.mode).toBe('ai')
  })

  it('opens other new content as Desain AI, even when a template was stored last time', () => {
    expect(editorChoice(AUTO, false)).toEqual({ ...AUTO, mode: 'ai' })
  })

  it('starts new content without the style picked for the last one', () => {
    expect(editorChoice(AI, false).style).toBeNull()
  })
})

describe('draftDesign', () => {
  const kept = withDraftDesign(withDraftDesign(null, 'a', AI), 'b', AUTO)

  it('gives a draft back its own choice after a reload, the post before the idea it was written in', () => {
    expect(draftDesign(kept, 'a')).toEqual(AI)
    expect(draftDesign(kept, undefined, 'b')).toEqual(AUTO)
    expect(draftDesign(kept, 'a', 'b')).toEqual(AI)
    expect(draftDesign(withDraftDesign(kept, 'a', AUTO), 'a')).toEqual(AUTO)
  })

  it('drops a style that no longer exists', () => {
    expect(draftDesign(kept!.replace('"bold"', '"hilang"'), 'a')).toEqual({ ...AI, style: null })
  })

  it('leaves new content and drafts without a choice to the default, also when what is stored is broken', () => {
    expect(draftDesign(kept)).toBeUndefined()
    expect(draftDesign(kept, 'c')).toBeUndefined()
    for (const raw of [null, '{', '{}', '7', '[1]']) expect(draftDesign(raw, 'a')).toBeUndefined()
  })

  it('keeps the newest drafts only', () => {
    let raw = kept
    for (let n = 0; n < 49; n++) raw = withDraftDesign(raw, `n${n}`, AUTO)
    expect(draftDesign(raw, 'a')).toBeUndefined()
    expect(draftDesign(raw, 'b')).toEqual(AUTO)
  })
})

describe('designTint', () => {
  const brand = { utama: '#123456', aksen: '#654321' }
  it("fills a template in the picked palette, the brand's colours, or its own", () => {
    expect(designTint({ ...AUTO, palette: 'biruKlasik' }, brand)).toEqual({ utama: '#3F72AF', aksen: '#DBE2EF' })
    expect(designTint({ ...AUTO, palette: 'biruKlasik' }, null)).toEqual({ utama: '#3F72AF', aksen: '#DBE2EF' })
    expect(designTint(AUTO, brand)).toBe(brand)
    expect(designTint({ ...AUTO, original: true }, brand)).toBeNull()
  })
})

describe('chosenTemplate with an attached image', () => {
  it('lets AI pick a set with a photo on its cover', () => {
    expect(chosenTemplate(AUTO, 'data', '', null).slug).toBe('angka-bicara')
    expect(chosenTemplate(AUTO, 'data', '', null, true).slug).toBe('kartu-kaca')
    expect(chosenTemplate(AUTO, 'kutipan', '', null, true).slug).toBe('editorial-serif')
    expect(chosenTemplate(AUTO, 'promo', '', null, true).slug).toBe('label-tegas')
  })

  it("never changes the owner's own pick", () => {
    expect(chosenTemplate({ ...AUTO, slug: 'angka-bicara' }, 'data', '', null, true).slug).toBe('angka-bicara')
  })
})

describe('template kinds', () => {
  it('has at least two sets per kind, and every pair Biar AI pilih can use there is of that kind', () => {
    for (const kind of TEMPLATE_KINDS) {
      const slugs = OFFERED_SETS.filter((set) => set.kinds.includes(kind)).map((set) => set.slug)
      expect(slugs.length, kind).toBeGreaterThan(1)
      const pairs = isTemplateField(kind) ? Object.values(FIELD_SETS[kind]) : KIND_SHAPES[kind].map((shape) => SHAPE_SETS[shape])
      for (const pair of pairs) expect(slugs, kind).toEqual(expect.arrayContaining([...pair]))
    }
  })

  it('offers no held set, while a draft made with one still finds it', () => {
    for (const slug of ['arena-lime', 'sorot-navy', 'data-bicara', 'pasar-hari-ini']) {
      expect(OFFERED_SETS.some((set) => set.slug === slug), slug).toBe(false)
      expect(templateSet(slug)?.slug).toBe(slug)
    }
  })

  it('keeps Biar AI pilih within the kind, whatever the idea looks like', () => {
    expect(chosenTemplate({ ...AUTO, kind: 'promo' }, 'berita', '', null).slug).toBe('label-tegas')
    expect(chosenTemplate({ ...AUTO, kind: 'promo' }, 'berita', '', 'label-tegas').slug).toBe('etalase-produk')
    expect(chosenTemplate({ ...AUTO, kind: 'cerita' }, 'kilas', '', null).slug).toBe('foto-belah')
    expect(chosenTemplate({ ...AUTO, kind: 'data' }, null, '3 cara seduh kopi', null).slug).toBe('angka-bicara')
  })

  it('keeps Biar AI pilih within a field, by the idea\'s shape there', () => {
    expect(chosenTemplate({ ...AUTO, kind: 'olahraga' }, 'langkah', '', null).slug).toBe('gym-baja')
    expect(chosenTemplate({ ...AUTO, kind: 'olahraga' }, 'langkah', '', 'gym-baja').slug).toBe('lari-pagi')
    expect(chosenTemplate({ ...AUTO, kind: 'media' }, 'data', '', null).slug).toBe('kabar-kilat')
    expect(chosenTemplate({ ...AUTO, kind: 'media' }, 'berita', '', null).slug).toBe('kabar-kilat')
  })

  it('takes the sports sets for a sports topic when no kind is picked, and the usual ones otherwise', () => {
    expect(chosenTemplate(AUTO, 'berita', 'Persikota menang 1-0 di Liga Kota', null).slug).toBe('berita-bola')
    expect(chosenTemplate(AUTO, null, '3 cara latihan gym untuk pemula', null).slug).toBe('gym-baja')
    expect(chosenTemplate(AUTO, null, '3 cara seduh kopi', null).slug).toBe('daftar-rapi')
    expect(chosenTemplate({ ...AUTO, kind: 'tips' }, null, '3 cara latihan gym untuk pemula', null).slug).toBe('daftar-rapi')
  })

  it('drops a chosen set only when the new kind does not have it', () => {
    const picked = { ...AUTO, slug: 'sorot-malam' }
    expect(kindPatch(picked, 'berita')).toEqual({ kind: 'berita' })
    expect(kindPatch(picked, 'promo')).toEqual({ kind: 'promo', slug: AUTO_TEMPLATE })
    expect(kindPatch(picked, null)).toEqual({ kind: null })
  })
})
