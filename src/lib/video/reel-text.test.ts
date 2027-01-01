import { describe, expect, it } from 'vitest'
import { readDraft, REEL_LENGTHS, scriptLines, scriptProblem, scriptText, spokenSeconds, spokenWords } from './reel-text'

const sentence = 'Harga kopi naik lagi di pasar.'
const lines = (count: number) => Array.from({ length: count }, () => sentence).join('\n')

describe('how long a script takes', () => {
  it.each([
    ['Harga kopi naik.', 3], ['Tahun 2016', 5], ['17,2 kilometer', 5], ['2.000.000 orang', 3], ['naik 40%', 4], ['lalu — ya', 2], ['', 0],
  ])('reads "%s" as %i words', (text, words) => { expect(spokenWords(text)).toBe(words) })

  it('has word ranges that take the seconds the choice promises', () => {
    for (const { words, seconds } of Object.values(REEL_LENGTHS)) {
      expect(spokenSeconds('kata '.repeat(words[0]))).toBeGreaterThanOrEqual(seconds[0])
      expect(spokenSeconds('kata '.repeat(words[1]))).toBeLessThanOrEqual(seconds[1])
    }
  })
})

describe('an approved script', () => {
  it('is spoken word for word, a line a sentence and "# " a chapter', () => {
    const text = 'Harga kopi naik 12,5 persen.\n# Kenapa bisa?\nPanen gagal.'
    expect(scriptLines(text)).toEqual([
      { text: 'Harga kopi naik 12,5 persen.', chapter: false }, { text: 'Kenapa bisa?', chapter: true }, { text: 'Panen gagal.', chapter: false },
    ])
    expect(scriptText(scriptLines(text))).toBe(text)
  })

  it('loses only empty lines and the marks the voice would read as its own', () => {
    expect(scriptLines('\n  Naik {12|dua belas}   persen. \n---\n').map(({ text }) => text)).toEqual(['Naik 12 dua belas persen.'])
  })

  it('is cut at its sentences when one line holds a whole paragraph', () => {
    expect(scriptLines(`${sentence} `.repeat(12))).toHaveLength(12)
  })

  it.each([
    [lines(3), 'script_short'], [lines(4), 'script_short'], [lines(10), null], [lines(80), 'script_long'], ['a'.repeat(6001), 'script_long'],
    [`${lines(10)}\n${'kopi '.repeat(70)}`, 'script_line'], ['', 'script_short'],
  ])('is turned down only when no video can be made of it', (text, problem) => { expect(scriptProblem(text)).toBe(problem) })

  it('comes back from the job as it was stored, and is nothing without a text', () => {
    expect(readDraft({ text: 'Halo.', length: 'ringkas', thin: true })).toEqual({ text: 'Halo.', length: 'ringkas', thin: true })
    expect(readDraft({ text: 'Halo.', length: 'abadi' })).toEqual({ text: 'Halo.', length: 'lengkap', thin: false })
    expect([readDraft(null), readDraft({}), readDraft({ text: '' })]).toEqual([null, null, null])
  })
})
