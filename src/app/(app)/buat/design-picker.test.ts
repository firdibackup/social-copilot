import { describe, expect, it, vi } from 'vitest'
import en from '../../../../messages/en/editor.json'
import id from '../../../../messages/id/editor.json'
import { OFFERED_SETS } from '@/content/templates'
import { AUTO_TEMPLATE } from '@/app/(app)/buat/design-panel'
import { AI_STYLES, aiTile, extraSet, readyExamples, rowSets } from './design-picker'

vi.mock('./template-picker', () => ({ brandedPreview: vi.fn(), TemplateThumb: vi.fn(), KindFilter: vi.fn(), kindNames: vi.fn() }))
vi.mock('@/components/font-previews', () => ({}))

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
  it('has Otomatis and at least eight styles, named in both languages', () => {
    expect(AI_STYLES.length).toBeGreaterThanOrEqual(9)
    for (const style of AI_STYLES) for (const texts of [id, en]) {
      expect((texts.design.looks as Record<string, { name: string; hint: string }>)[style], style).toMatchObject({ name: expect.any(String), hint: expect.any(String) })
    }
  })

  it('follows the brand\'s saved examples until a style is picked', () => {
    expect(aiTile(null, { state: 'has', picked: true })).toBe('brand')
    expect(aiTile(null, { state: 'has', picked: false })).toBe('auto')
    expect(aiTile(null, { state: 'loading', picked: false })).toBeNull()
    expect(aiTile('bold', { state: 'has', picked: true })).toBe('bold')
    expect(aiTile('pack:x', { state: 'loading', picked: false })).toBe('pack:x')
  })

  it('shows the ready examples of every style among its first ones', () => {
    const pack = (id: string, style: 'bold' | 'elegan') => ({ id, title: id, style, urls: { cover: id } })
    expect(readyExamples([pack('a', 'bold'), pack('b', 'bold'), pack('c', 'elegan')]).map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
  })
})
