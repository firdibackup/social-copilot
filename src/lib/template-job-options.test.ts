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

describe('boostIllustrationPrompt', () => {
  const slide = { title: 'Tarif naik Rp1.000', body: 'Mulai 1 Januari.' }

  it("draws the script's own idea in the shared colours, never people, the event or words", () => {
    const prompt = boostIllustrationPrompt('Tarif KRL naik', slide, { visual: 'A giant train ticket split in two', palette: 'teal and amber', shape: 'tall' })
    expect(prompt).toContain('Scene: A giant train ticket split in two.')
    expect(prompt).toContain('Colours shared by every slide: teal and amber.')
    expect(prompt).toContain('No people, faces, hands')
    expect(prompt).toContain('No text, letters')
  })

  it('still has a scene when the script named none', () => {
    const prompt = boostIllustrationPrompt('Tarif KRL naik', slide)
    expect(prompt).toContain('one concrete everyday object')
    expect(prompt).not.toContain('Colours shared')
  })

  it('composes for the shape of the slot', () => {
    expect([slotShape(1080, 600), slotShape(500, 500), slotShape(1080, 1350)]).toEqual(['wide', 'square', 'tall'])
  })
})
