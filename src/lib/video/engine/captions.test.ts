import { createCanvas } from '@napi-rs/canvas'
import { beforeAll, describe, expect, it } from 'vitest'
import { emptyDoc } from '../defaults'
import { textUnit, type Captions } from '../doc'
import { parseVideoDoc } from '../validate'
import { captionLayout, captionPages, glueWords, saidByTitle } from './captions'
import { loadDocFonts } from './node/fonts'
import { doc } from './test-doc'

const fonts = { fontFamily: (name: string) => name }
const ctx = createCanvas(1080, 1920).getContext('2d') as unknown as CanvasRenderingContext2D

const track = (spoken: string, over: Partial<Captions> = {}): Captions => ({
  ...emptyDoc('9:16').captions,
  words: spoken.split(' ').map((text, i) => ({ text, startMs: i * 400, endMs: i * 400 + 350 })),
  ...over,
})
/** What is on screen while the word at `index` is said, one string a line. */
const shown = (captions: Captions, index = 0) => {
  const layout = captionLayout(ctx, captions, index * 400 + 100, fonts, 1080, 1920)!
  return { size: layout.size / (captions.style.size * textUnit(1080, 1920)), lines: layout.lines.map((line) => line.words.map((piece) => piece.text).join(' ')) }
}

const LONG = 'pemberitahuan pertanggungjawaban penyelenggaraan internasionalisasi'

describe('new subtitles', () => {
  beforeAll(() => loadDocFonts(doc({ captions: track(LONG) })))

  it('never stands on more than two lines, and shows the word being said', () => {
    for (const spoken of [LONG, 'internationally recognized manufacturing standardization', 'Minerale bottle pemberitahuan pertanggungjawaban']) {
      const captions = track(spoken)
      for (const [index, word] of spoken.split(' ').entries()) {
        const { size, lines } = shown(captions, index)
        expect(lines.length).toBeLessThanOrEqual(2)
        expect(lines.join(' ')).toContain(word)
        expect(size).toBeGreaterThanOrEqual(0.7)
      }
    }
  })

  it('does not leave a short word alone on the second line', () => {
    // Taking all each line can, the last line would be just "Le".
    const spoken = 'revived the Minerale Le'
    const wide = track(spoken, { style: { ...track(spoken).style, size: 0.085 } })
    expect(shown({ ...wide, tidy: undefined }).lines).toEqual(['revived the Minerale', 'Le'])
    expect(shown(wide).lines).toEqual(['revived the', 'Minerale Le'])
  })

  it('leaves the subtitles of an older project on the lines they had', () => {
    const old = track(LONG, { tidy: undefined })
    expect(shown(old).lines.length).toBeGreaterThan(2)
    const kept = parseVideoDoc(doc({ captions: old })).captions
    expect(kept.tidy).toBeUndefined()
    expect(parseVideoDoc(doc({ captions: track(LONG) })).captions.tidy).toBe(true)
  })
})

describe('what subtitles keep together', () => {
  const pages = (spoken: string, perView: number) => captionPages(glueWords(track(spoken).words), perView).map((page) => page.words.map((word) => word.text).join(' '))

  it('never parts a name, or an amount from its unit', () => {
    expect(pages('aturan baru dari Lion Air berlaku', 4)).toEqual(['aturan baru dari', 'Lion Air berlaku'])
    expect(pages('batas dayanya hanya 100 watt saja ya', 4)).toContainEqual(expect.stringContaining('100 watt'))
    expect(pages('kata tim itu ada 64 jiwa terdampak', 4)).toEqual(['kata tim itu ada', '64 jiwa terdampak'])
    expect(pages('ini berlaku sejak 23 sampai 29 Desember', 4)).toEqual(['ini berlaku sejak 23', 'sampai 29 Desember'])
  })

  it('gives a name longer than a page one of its own', () => {
    expect(pages('konsernya digelar di Stadion Utama Gelora Bung Karno pada malam hari', 4)).toContain('Stadion Utama Gelora Bung Karno')
  })

  it('stays hidden under a title that says the same', () => {
    const [page] = captionPages(track('Harga kopi naik').words, 4)
    expect(saidByTitle(page, 'Harga kopi naik!')).toBe(true)
    expect(saidByTitle(page, 'Stasiun ramai')).toBe(false)
  })
})
