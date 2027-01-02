import { describe, expect, it, vi } from 'vitest'
import en from '../../../../messages/en/editor.json'
import id from '../../../../messages/id/editor.json'
import { OFFERED_SETS } from '@/content/templates'
import { AUTO_STYLE, AUTO_TEMPLATE } from '@/app/(app)/buat/design-panel'
import type { BrandReference } from '@/lib/brand-options'
import { DESIGN_STYLE_IDS } from '@/lib/design-styles'
import { shownGroups } from './ai-designs'
import { aiTile, extraSet, readyExamples, rowSets } from './design-picker'

vi.mock('./template-picker', () => ({ brandedPreview: vi.fn(), TemplateThumb: vi.fn(), KindFilter: vi.fn(), kindNames: vi.fn() }))
vi.mock('@/components/font-previews', () => ({}))
vi.mock('@/app/(app)/(halaman)/brand/references-panel', () => ({}))

describe('the template row', () => {
  const own = rowSets(null).slice(1)

  it('shows different designs, each one on offer and drawn for a whole carousel', () => {
    expect(rowSets(null)[0]).toBe(AUTO_TEMPLATE)
    expect(own.length).toBeGreaterThan(5)
    expect(new Set(own).size).toBe(own.length)
    for (const slug of own) expect(OFFERED_SETS.some((set) => set.slug === slug), slug).toBe(true)
  })

  it('puts a design picked elsewhere right after the automatic one', () => {
    expect(rowSets(extraSet('koran-pagi')).slice(0, 2)).toEqual([AUTO_TEMPLATE, 'koran-pagi'])
    expect(extraSet(AUTO_TEMPLATE)).toBeNull()
    expect(extraSet(own[0])).toBeNull()
  })
})

describe('the AI design tiles', () => {
  it('can still name every style an older draft was saved with, in both languages', () => {
    for (const style of [AUTO_STYLE, ...DESIGN_STYLE_IDS]) for (const texts of [id, en]) {
      expect((texts.design.looks as Record<string, { name: string; hint: string }>)[style], style).toMatchObject({ name: expect.any(String), hint: expect.any(String) })
    }
  })

  it('follows exactly the design that was tapped, and Otomatis until one is', () => {
    const groups = [{ id: 'satu' }, { id: 'dua' }]
    expect(aiTile(null, groups)).toBe('auto')
    expect(aiTile('ref:dua', groups)).toBe('ref:dua')
    expect(aiTile('ref:dua', null)).toBe('ref:dua')
    expect(aiTile('ref:dihapus', groups)).toBe('auto')
    expect(aiTile('bold', groups)).toBe('bold')
    expect(aiTile('pack:x', null)).toBe('pack:x')
  })

  it('keeps the design in use among the covers on show, the brand\'s own carousels first', () => {
    const group = (id: string, source: string, images: number) => ({ id, source, images: Array.from({ length: images }) }) as unknown as BrandReference
    const groups = [group('a', 'discovery', 3), group('b', 'instagram', 1), group('c', 'instagram', 4), group('d', 'upload', 1), group('e', 'discovery', 2)]
    expect(shownGroups(groups, null).map((item) => item.id)).toEqual(['c', 'b', 'a', 'd'])
    expect(shownGroups(groups, 'ref:e').map((item) => item.id)).toEqual(['e', 'c', 'b', 'a'])
    expect(shownGroups(groups, 'ref:a').map((item) => item.id)).toEqual(['c', 'b', 'a', 'd'])
  })

  it('shows the ready examples of every style among its first ones', () => {
    const pack = (id: string, style: 'bold' | 'elegan') => ({ id, title: id, style, urls: { cover: id } })
    expect(readyExamples([pack('a', 'bold'), pack('b', 'bold'), pack('c', 'elegan')]).map((entry) => entry.reference)).toEqual(['pack:a', 'pack:b', 'pack:c'])
  })
})
