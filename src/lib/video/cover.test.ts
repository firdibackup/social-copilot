import { describe, expect, it } from 'vitest'
import { coverAt } from './cover'
import { emptyDoc, newClip, newCredit, newText } from './defaults'
import type { VideoDoc } from './doc'

const doc: VideoDoc = { ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 3000, { credit: 'Foto: Sari' }), newClip({ kind: 'color', color: '#222222' }, 3000)] }

describe('coverAt', () => {
  it('shows the first headline, not the credit', () => {
    expect(coverAt({ ...doc, texts: [newText('Kedua', 4000, 2000), newCredit('Foto: Sari', 0, 3000), newText('Pertama', 200, 3000)] })).toBeCloseTo(1200, -2)
  })
  it('stays at the start without a headline', () => {
    expect(coverAt({ ...doc, texts: [newCredit('Foto: Sari', 0, 3000)] })).toBe(0)
  })
  it('waits until all of an opening card is there, and stays on that card', () => {
    const card = (text: string, startMs: number) => newText(text, startMs, 3000 - startMs, { card: true })
    const at = coverAt({ ...doc, texts: [card('25%', 0), card('lebih mahal', 1300), newText('Kartu lain', 3000, 3000, { card: true })] })
    expect(at).toBeGreaterThanOrEqual(1650)
    expect(at).toBeLessThan(2700)
  })
})
