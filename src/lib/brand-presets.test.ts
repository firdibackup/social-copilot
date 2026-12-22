import { describe, expect, it } from 'vitest'
import en from '../../messages/en/onboarding.json'
import id from '../../messages/id/onboarding.json'
import enBrand from '../../messages/en/brand.json'
import idBrand from '../../messages/id/brand.json'
import { readColors } from './brand-options'
import { ALL_PALETTES, FONT_PAIRS, PALETTE_PRESETS, paletteShortlist, postColors, presetColors, presetOf } from './brand-presets'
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

describe('ALL_PALETTES', () => {
  it('holds the named palettes and a library of valid, readable, distinct palettes', () => {
    expect(ALL_PALETTES.length).toBeGreaterThan(200)
    expect(ALL_PALETTES.slice(0, PALETTE_PRESETS.length)).toEqual(PALETTE_PRESETS)
    expect(new Set(ALL_PALETTES.map((preset) => preset.id)).size).toBe(ALL_PALETTES.length)
    for (const preset of ALL_PALETTES.slice(PALETTE_PRESETS.length)) {
      const colors = presetColors(preset)
      expect(readColors(colors)).toEqual(colors)
      const { utama = '', latar = '', teks = '' } = preset.colors
      expect(contrastRatio(teks, latar)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(utama, latar)).toBeGreaterThanOrEqual(2)
      expect(preset.group && idBrand.paletteLibrary.groups[preset.group] && enBrand.paletteLibrary.groups[preset.group]).toBeTruthy()
    }
  })

  it('gives a post a library palette by its id and recognises it from kit colours', () => {
    const library = ALL_PALETTES[PALETTE_PRESETS.length]
    expect(postColors(library.id, [])).toEqual(presetColors(library))
    expect(presetOf(presetColors(library))?.id).toBe(library.id)
  })

  it('shortlists the first named palettes, with a picked one from further down first', () => {
    const first = PALETTE_PRESETS.slice(0, 8).map((preset) => preset.id)
    expect(paletteShortlist(null, 8).map((preset) => preset.id)).toEqual(first)
    expect(paletteShortlist(first[3], 8).map((preset) => preset.id)).toEqual(first)
    const library = ALL_PALETTES.at(-1)!
    expect(paletteShortlist(library.id, 8).map((preset) => preset.id)).toEqual([library.id, ...first.slice(0, 7)])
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
