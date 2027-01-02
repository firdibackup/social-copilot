import { describe, expect, it, vi } from 'vitest'
import { OFFERED_SETS } from '@/content/templates'
import { AUTO_TEMPLATE } from './design-panel'
import { extraLook, rowLooks } from './design-picker'

vi.mock('./template-picker', () => ({ brandedPreview: vi.fn(), TemplateThumb: vi.fn(), KindFilter: vi.fn(), kindNames: vi.fn() }))

describe('the row of designs', () => {
  it('offers only sets that fill a whole carousel, each once', () => {
    const whole = OFFERED_SETS.filter((set) => set.doc.pages.length > 1).map((set) => set.slug)
    const sets = rowLooks(null).slice(2)
    expect(sets.filter((slug) => !whole.includes(slug))).toEqual([])
    expect(new Set(sets).size).toBe(sets.length)
  })

  it('shows a set picked among all designs right after the AI tiles, and adds nothing for one it has', () => {
    expect(rowLooks(extraLook('koran-pagi')).slice(0, 3)).toEqual(['ai', AUTO_TEMPLATE, 'koran-pagi'])
    expect([extraLook('ai'), extraLook(AUTO_TEMPLATE), extraLook('kartu-kaca')]).toEqual([null, null, null])
  })
})
