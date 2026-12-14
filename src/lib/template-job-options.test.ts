import { describe, expect, it } from 'vitest'
import { parseTemplateRequest, slotPhotoPrompt } from './template-job-options'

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
