import { createCanvas } from '@napi-rs/canvas'
import { beforeAll, describe, expect, it } from 'vitest'
import { emptyDoc } from '../defaults'
import { textUnit, type Captions } from '../doc'
import { parseVideoDoc } from '../validate'
import { captionLayout, captionPages, glueWords, lineWords, saidByTitle } from './captions'
import { drawFrame } from './draw'
import { drawTransition } from './transitions'
import { loadDocFonts } from './node/fonts'
import { doc, text } from './test-doc'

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

  it('knows when a subtitle only says the title again', () => {
    const [page] = captionPages(track('Harga kopi naik').words, 4)
    expect(saidByTitle(page, 'Harga kopi naik!')).toBe(true)
    expect(saidByTitle(page, 'Stasiun ramai')).toBe(false)
  })
})

describe('where one sentence ends and the next begins', () => {
  /** Two spoken lines a short breath apart, the first without its full stop. */
  const lines = (first: string, second: string) => {
    const head = track(first).words
    const rest = track(second).words.map((word) => ({ ...word, startMs: word.startMs + head.at(-1)!.endMs + 250, endMs: word.endMs + head.at(-1)!.endMs + 250 }))
    return captionPages([...lineWords(head), ...lineWords(rest)], 4).map((page) => page.words.map((word) => word.text).join(' '))
  }

  it('keeps no words of two spoken lines on one subtitle, and no name apart', () => {
    expect(lines('AI menemukan planet katai baru', 'AI tak menemukan Planet Sembilan')).toEqual(['AI menemukan planet', 'katai baru', 'AI tak menemukan', 'Planet Sembilan'])
  })

  it('ends a subtitle with its sentence, also before a closing quotation mark', () => {
    expect(lines('Katanya “sudah aman.” Warga pulang', 'Besok sekolah buka.')).toEqual(['Katanya “sudah aman.”', 'Warga pulang', 'Besok sekolah buka.'])
  })

  it('keeps the mark when the project is saved', () => {
    const words = lineWords(track('satu dua').words)
    expect(parseVideoDoc(doc({ captions: { ...track('satu dua'), words } })).captions.words).toEqual(words)
  })
})

describe('subtitles and titles', () => {
  it('are drawn also under a title that says the same', () => {
    const frame = (words: boolean) => {
      const canvas = createCanvas(360, 640)
      const captions = track('Harga kopi naik', { on: words })
      drawFrame(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, doc({ captions, texts: [text('judul', { text: 'Harga kopi naik', title: true, durationMs: 4000 })] }), 500, {
        ...fonts, picture: () => null,
      })
      return canvas.toBuffer('image/png')
    }
    expect(frame(true).equals(frame(false))).toBe(false)
  })
})

describe('a moving edge', () => {
  /** Where the picture coming in from the right begins, `progress` of the way through; 1000 while none shows. */
  const edge = (noSliver: true | undefined, progress: number) => {
    let at = 1000
    const calls = { canvas: {} as HTMLCanvasElement }
    const to = { ...calls }
    const ctx = { save() {}, restore() {}, drawImage: (image: unknown, x: number) => { if (image === to.canvas) at = x } } as unknown as CanvasRenderingContext2D
    drawTransition(ctx, { kind: 'slideLeft', durationMs: 400, noSliver }, progress, { canvas: {} } as never, to as never, {} as never, 0, 1000, 1000)
    return at
  }

  it('never leaves a thin line of the next picture at the side of the screen', () => {
    const frames = Array.from({ length: 13 }, (_, frame) => frame / 12)
    expect(frames.map((progress) => edge(undefined, progress)).some((x) => x > 920 && x < 1000)).toBe(true)
    for (const x of frames.map((progress) => edge(true, progress))) expect(x === 0 || (x >= 80 && x <= 920) || x === 1000).toBe(true)
  })
})
