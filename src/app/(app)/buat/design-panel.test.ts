import { describe, expect, it, vi } from 'vitest'
import { AUTO_TEMPLATE, boostChoice, chosenTemplate, type DesignChoice } from './design-panel'

vi.mock('./template-picker', () => ({ brandedPreview: vi.fn(), TemplateThumb: vi.fn() }))

const AI: DesignChoice = { mode: 'ai', slug: 'label-tegas', original: true, aiPhotos: false }
const AUTO: DesignChoice = { mode: 'template', slug: AUTO_TEMPLATE, original: false, aiPhotos: true }

describe('boostChoice', () => {
  it("opens a story as a template picked by AI and keeps the owner's stored choice as it was", () => {
    expect(boostChoice(AI)).toEqual({ mode: 'template', slug: AUTO_TEMPLATE, original: true, aiPhotos: false })
    expect(AI.mode).toBe('ai')
  })

  it('follows what the owner changes on that story', () => {
    expect(boostChoice(AUTO, { mode: 'ai' })).toEqual({ ...AUTO, mode: 'ai' })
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
