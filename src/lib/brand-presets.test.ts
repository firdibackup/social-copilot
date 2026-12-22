import { describe, expect, it } from 'vitest'
import en from '../../messages/en/onboarding.json'
import id from '../../messages/id/onboarding.json'
import enBrand from '../../messages/en/brand.json'
import idBrand from '../../messages/id/brand.json'
import { readColors } from './brand-options'
import { FONT_PAIRS, PALETTE_PRESETS, postColors, presetColors, presetOf } from './brand-presets'
import { isCuratedFont } from './design-styles'
import { contrastRatio } from './template-brand'

describe('PALETTE_PRESETS', () => {
  it.each(PALETTE_PRESETS.map((preset) => [preset.id, preset] as const))('%s is a valid kit palette that reads well', (_, preset) => {
    const colors = presetColors(preset)
    expect(readColors(colors)).toEqual(colors)
    const { utama, latar, teks } = preset.colors
    expect(contrastRatio(teks, latar)).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(utama, latar)).toBeGreaterThanOrEqual(2.5)
    expect(new Set(colors.map((color) => color.hex)).size).toBe(colors.length)
    expect(idBrand.palettes).toHaveProperty(preset.id)
    expect(enBrand.palettes).toHaveProperty(preset.id)
  })

  it('recognises a preset from kit colours in any order, and nothing else', () => {
    const [first] = PALETTE_PRESETS
    expect(presetOf([...presetColors(first)].reverse())?.id).toBe(first.id)
    expect(presetOf([{ hex: '#3f72af', role: 'utama' }])).toBeUndefined()
    expect(presetOf([])).toBeUndefined()
  })

  it('gives a post its picked palette, else the kit colours', () => {
    const kit = [{ hex: '#123456', role: 'utama' as const }]
    expect(postColors('biruKlasik', kit)).toEqual(presetColors(PALETTE_PRESETS[0]))
    expect(postColors(undefined, kit)).toBe(kit)
    expect(postColors('bukanPalet', kit)).toBe(kit)
  })
})

describe('FONT_PAIRS', () => {
  it('uses only curated fonts, each pair named in both languages', () => {
    for (const pair of FONT_PAIRS) {
      expect(isCuratedFont(pair.heading) && isCuratedFont(pair.body)).toBe(true)
      expect(id.flow.look.fontPairs).toHaveProperty(pair.id)
      expect(en.flow.look.fontPairs).toHaveProperty(pair.id)
    }
  })
})
