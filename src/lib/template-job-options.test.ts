import { describe, expect, it } from 'vitest'
import { boostIllustrationPrompt, parseTemplateRequest, slotPhotoPrompt, slotShape } from './template-job-options'

describe('parseTemplateRequest', () => {
  it('keeps a known template with both choices', () => {
    expect(parseTemplateRequest({ slug: 'kabar-terkini', original: true, aiPhotos: false, extra: 1 }))
      .toEqual({ slug: 'kabar-terkini', original: true, aiPhotos: false })
  })

  it('refuses an unknown template or a missing choice', () => {
    expect(parseTemplateRequest({ slug: 'tidak-ada', original: false, aiPhotos: true })).toBeNull()
    expect(parseTemplateRequest({ slug: 'kabar-terkini', original: false })).toBeNull()
    expect(parseTemplateRequest(null)).toBeNull()
  })

  it('keeps a known palette only for brand colours, and drops an unknown one', () => {
    const base = { slug: 'kabar-terkini', aiPhotos: true }
    expect(parseTemplateRequest({ ...base, original: false, palette: 'lavender' })).toEqual({ ...base, original: false, palette: 'lavender' })
    expect(parseTemplateRequest({ ...base, original: true, palette: 'lavender' })).toEqual({ ...base, original: true })
    expect(parseTemplateRequest({ ...base, original: false, palette: 'ungu' })).toEqual({ ...base, original: false })
  })
})

describe('slotPhotoPrompt', () => {
  it("asks for a photo of the slide's subject with no text, faces or news events", () => {
    const prompt = slotPhotoPrompt('Kopi susu gula aren', { title: 'Biji pilihan', body: 'Arabika Gayo disangrai medium.' })
    expect(prompt).toContain('What the slide says: Biji pilihan. Arabika Gayo disangrai medium.')
    expect(prompt).toContain('What the carousel is about: Kopi susu gula aren.')
    for (const rule of ['No text', 'No recognisable faces', 'no real news events']) expect(prompt).toContain(rule)
  })

  it('falls back to the topic for a slide with no text', () => {
    expect(slotPhotoPrompt('Kopi Senja', { title: ' ', body: '' })).toContain('What the slide says: Kopi Senja.')
  })
})

describe('a picture the owner described', () => {
  const slide = { title: 'Biji pilihan', body: '', visual: 'Karung biji kopi di gudang kayu' }

  it('is what both prompts draw, in place of the scene the AI chose', () => {
    expect(slotPhotoPrompt('Kopi', slide)).toContain('Karung biji kopi di gudang kayu')
    const prompt = boostIllustrationPrompt('Kopi', slide, { scene: 'A train ticket gate', mood: '', shape: 'tall' })
    expect(prompt).toContain('Karung biji kopi di gudang kayu')
    expect(prompt).not.toContain('train ticket')
  })
})

describe('boostIllustrationPrompt', () => {
  const slide = { title: 'Tarif naik Rp1.000', body: 'Mulai 1 Januari.' }

  it('draws the chosen scene in the shared light, with nothing from outside the news', () => {
    const prompt = boostIllustrationPrompt('Tarif KRL naik', slide, { scene: 'A train ticket gate at Manggarai station', mood: 'early morning light', shape: 'tall' })
    expect(prompt).toContain('Scene: A train ticket gate at Manggarai station.')
    expect(prompt).toContain('Light and mood shared by every slide: early morning light.')
    for (const rule of ['Show only things that belong to this news', 'No faces, crowds or public figures', 'No text, letters', 'Never draw a building, shop, room or branded product that the news names']) expect(prompt).toContain(rule)
  })

  it('still has a scene when none was chosen', () => {
    const prompt = boostIllustrationPrompt('Tarif KRL naik', slide)
    expect(prompt).toContain('Scene: the real object or place this slide talks about')
    expect(prompt).not.toContain('Light and mood')
  })

  it('composes for the shape of the slot', () => {
    expect([slotShape(1080, 600), slotShape(500, 500), slotShape(1080, 1350)]).toEqual(['wide', 'square', 'tall'])
  })
})
