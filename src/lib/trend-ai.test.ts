import { describe, expect, it } from 'vitest'
import { buildTrendMessages, parseTrendAnswer } from './trend-ai'

describe('parseTrendAnswer', () => {
  it('keeps judged entries, clamps the score and drops bad indexes or duplicates', () => {
    const answer = JSON.stringify({ items: [
      { i: 0, keep: true, category: 'kuliner', score: 120, summary: 'Ringkas.', angle: '5 cara jualan kopi' },
      { i: 1, keep: true, category: 'aneh', score: 70, summary: '', angle: '' },
      { i: 1, keep: true, category: 'umkm', score: 90, summary: '', angle: 'dobel' },
      { i: 9, keep: true, category: 'umkm', score: 90, summary: '', angle: 'di luar batch' },
      { i: '2', keep: false, category: 'dunia', score: 10, summary: 'x', angle: 'tidak cocok' },
    ] })
    expect(parseTrendAnswer(`\`\`\`json\n${answer}\n\`\`\``, 3)).toEqual([
      { index: 0, keep: true, category: 'kuliner', score: 100, summary: 'Ringkas.', angle: '5 cara jualan kopi' },
      { index: 1, keep: false, category: 'umum', score: 70, summary: '', angle: '' },
      { index: 2, keep: false, category: 'dunia', score: 10, summary: 'x', angle: 'tidak cocok' },
    ])
  })

  it('refuses an answer without a list', () => {
    expect(() => parseTrendAnswer('maaf, tidak bisa', 2)).toThrow()
  })

  it('numbers the stories and quotes them as outside data', () => {
    const [, user] = buildTrendMessages([{ title: 'Judul', description: 'Isi', source: 'ANTARA', hint: 'umkm' }], '2026-12-14')
    expect(user.content).toContain('[0] ANTARA (rubrik: umkm)')
    expect(user.content).toContain('"""')
  })
})
