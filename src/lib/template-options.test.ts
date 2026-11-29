import { describe, expect, it } from 'vitest'
import { pickFirst, type Picker } from './brand-options'
import { chooseRoleTemplates, cleanStyles, groupPacks, isPackReference, packIdOf, packReference, packTemplates, parseTemplateEdit, planTemplates, startingReference, templateCoverage, type BankTemplate } from './template-options'

const BANK: BankTemplate[] = [
  { id: 'pro-cover-1', label: 'cover', styles: ['profesional'] },
  { id: 'pro-cover-2', label: 'cover', styles: ['profesional'] },
  { id: 'pro-isi', label: 'isi', styles: ['profesional', 'minimalis'] },
  { id: 'pro-cta', label: 'cta', styles: ['profesional'] },
  { id: 'elegan-isi', label: 'isi', styles: ['elegan'] },
  { id: 'editorial-cover', label: 'cover', styles: ['editorial'] },
  { id: 'min-umum', label: 'single', styles: ['minimalis'] },
]

describe('planTemplates', () => {
  it('gives each role a template of the brand style, the same for every inner slide', () => {
    const second: Picker = (items) => items[1] ?? items[0]

    expect(planTemplates(BANK, 'profesional', ['cover', 'isi', 'isi', 'cta'], second)).toEqual(['pro-cover-2', 'pro-isi', 'pro-isi', 'pro-cta'])
  })

  it('borrows a missing role from the nearest style before an Umum template', () => {
    // Elegan has only an inner template. Its chain is elegan → editorial → minimalis → profesional: the cover comes
    // from Editorial, and the CTA from Profesional, because a template of the role beats Minimalis's Umum one.
    expect(chooseRoleTemplates(BANK, 'elegan', pickFirst)).toEqual({
      cover: { id: 'editorial-cover', label: 'cover', style: 'editorial' },
      isi: { id: 'elegan-isi', label: 'isi', style: 'elegan' },
      cta: { id: 'pro-cta', label: 'cta', style: 'profesional' },
    })
  })

  it('falls back to Umum of the chain, then the role from any style, and leaves a role empty only for an empty bank', () => {
    const bank: BankTemplate[] = [{ id: 'umum', label: 'single', styles: ['minimalis'] }, { id: 'tech-cta', label: 'cta', styles: ['tech'] }]
    expect(planTemplates(bank, 'ceria', ['cover', 'isi', 'cta'], pickFirst)).toEqual(['umum', 'umum', 'umum'])
    expect(planTemplates([{ id: 'tech-cta', label: 'cta', styles: ['tech'] }], 'natural', ['cover', 'cta'], pickFirst)).toEqual([null, 'tech-cta'])
    expect(planTemplates([], 'minimalis', ['cover', 'isi'], pickFirst)).toEqual([null, null])
  })

  it('gives a one-image post the cover template', () => {
    expect(planTemplates(BANK, 'profesional', [null], pickFirst)).toEqual(['pro-cover-1'])
  })
})

describe('templateCoverage', () => {
  it('counts ready, active templates per style and lists the empty roles', () => {
    const coverage = templateCoverage([
      { styles: ['elegan'], label: 'isi', status: 'ready', active: true },
      { styles: ['elegan', 'bold'], label: 'cover', status: 'ready', active: true },
      { styles: ['elegan'], label: 'cta', status: 'ready', active: false },
      { styles: ['elegan'], label: 'cta', status: 'pending', active: true },
      { styles: ['elegan'], label: null, status: 'ready', active: true },
    ])
    const elegan = coverage.find((row) => row.style === 'elegan')!
    expect(elegan.counts).toEqual({ cover: 1, isi: 1, cta: 0, single: 0 })
    expect(elegan.missing).toEqual(['cta'])
    expect(coverage.find((row) => row.style === 'tech')!.missing).toEqual(['cover', 'isi', 'cta'])
    expect(coverage).toHaveLength(8)
  })
})

describe('cleanStyles', () => {
  it('keeps known styles once, in the styles’ order, whatever their case', () => {
    expect(cleanStyles(['Tech', 'bold', 'tech', 'hilang', 5, ' minimalis '])).toEqual(['minimalis', 'bold', 'tech'])
    expect(cleanStyles('tech')).toEqual([])
  })
})

describe('parseTemplateEdit', () => {
  it('takes known styles and a label', () => {
    expect(parseTemplateEdit({ label: 'cta' }, ['tech', 'bold'])).toEqual({
      styles: ['bold', 'tech'],
      label: 'cta',
    })
  })

  it('refuses no style, an unknown style or an unknown label', () => {
    expect(parseTemplateEdit({ label: 'cta' }, [])).toEqual({
      error: 'Pilih minimal satu gaya.',
    })
    expect(parseTemplateEdit({ label: 'cta' }, ['hilang'])).toEqual({
      error: 'Gaya tidak dikenal.',
    })
    expect(parseTemplateEdit({ label: 'toString' }, ['tech'])).toHaveProperty('error')
  })
})

describe('template packs', () => {
  const canva = (id: string, title = 'Beige Tips Instagram Carousel') => `Canva: ${title} (https://www.canva.com/templates/${id}-beige-tips/)`
  const bank: BankTemplate[] = [
    { id: 'a-cover', label: 'cover', styles: ['minimalis'], note: canva('EAGzC86wtGA') },
    { id: 'a-isi', label: 'isi', styles: ['minimalis'], note: canva('EAGzC86wtGA') },
    { id: 'a-isi-2', label: 'isi', styles: ['minimalis'], note: canva('EAGzC86wtGA') },
    { id: 'a-cta', label: 'cta', styles: ['minimalis'], note: `${canva('EAGzC86wtGA')} [hires]` },
    { id: 'b-cover', label: 'cover', styles: ['bold'], note: canva('EAHGiarytTc') },
    { id: 'b-cta', label: 'cta', styles: ['bold'], note: canva('EAHGiarytTc') },
    { id: 'upload', label: 'cover', styles: ['bold'], note: '' },
  ]

  it('reads the source template from the import note', () => {
    expect(packIdOf(canva('EAGzC86wtGA'))).toBe('EAGzC86wtGA')
    expect(packIdOf('Template cover gaya bold nomor 01')).toBeNull()
    expect(packIdOf(undefined)).toBeNull()
  })

  it('groups only complete sets, keeping the first template of each role', () => {
    expect(groupPacks(bank)).toEqual([
      { id: 'EAGzC86wtGA', style: 'minimalis', title: 'Beige Tips Instagram Carousel', templates: { cover: 'a-cover', isi: 'a-isi', cta: 'a-cta' } },
    ])
  })

  it('gives every slide its role from the same pack, a single post the cover', () => {
    const [pack] = groupPacks(bank)
    expect(packTemplates(pack, ['cover', 'isi', 'isi', 'cta'])).toEqual(['a-cover', 'a-isi', 'a-isi', 'a-cta'])
    expect(packTemplates(pack, [null])).toEqual(['a-cover'])
  })

  it('names a pack as a reference and refuses anything else', () => {
    expect(isPackReference(packReference('EAGzC86wtGA'))).toBe(true)
    expect(isPackReference('pack:../../etc')).toBe(false)
    expect(isPackReference('EAGzC86wtGA')).toBe(false)
  })
})

describe('startingReference', () => {
  const packs = [{ id: 'MIN1234567', style: 'minimalis' as const }, { id: 'PRO1234567', style: 'profesional' as const }]

  it('starts from an own Instagram carousel, never a single photo or another source', () => {
    const groups = [
      { id: 'photo', source: 'instagram', slideCount: 1 },
      { id: 'upload', source: 'upload', slideCount: 3 },
      { id: 'carousel', source: 'instagram', slideCount: 4 },
    ]
    expect(startingReference(groups, packs, 'minimalis', pickFirst)).toBe('carousel')
  })

  it('falls back to the pack picked in the showcase while it still exists', () => {
    expect(startingReference([], packs, 'minimalis', pickFirst, 'PRO1234567')).toBe('pack:PRO1234567')
    expect(startingReference([], packs, 'minimalis', pickFirst, 'GONE123456')).toBe('pack:MIN1234567')
    expect(startingReference([{ id: 'carousel', source: 'instagram', slideCount: 3 }], packs, 'minimalis', pickFirst, 'PRO1234567')).toBe('carousel')
  })

  it('falls back to a pack of the brand style, then of its nearest style, then none', () => {
    const photo = [{ id: 'photo', source: 'instagram', slideCount: 1 }]
    expect(startingReference(photo, packs, 'minimalis', pickFirst)).toBe('pack:MIN1234567')
    expect(startingReference([], packs.slice(1), 'minimalis', pickFirst)).toBe('pack:PRO1234567')
    expect(startingReference([], [], 'minimalis', pickFirst)).toBe('')
  })
})
