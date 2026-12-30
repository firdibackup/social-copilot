import { createCanvas } from '@napi-rs/canvas'
import { beforeAll, describe, expect, it } from 'vitest'
import { emptyDoc } from '../defaults'
import { SUPERS_LOOKS, type Captions, type CaptionWord, type SupersLook } from '../doc'
import { SUPERS_PRESETS } from '../presets'
import { parseVideoDoc } from '../validate'
import { drawFrame } from './draw'
import { loadDocFonts } from './node/fonts'
import { supersBoxAt, supersCovers, supersPhrases } from './supers'
import { doc } from './test-doc'

const W = 540
const H = 960
const fonts = { fontFamily: (name: string) => name }
const canvas = createCanvas(W, H)
const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D
const say = (text: string, from: number, flags: Partial<CaptionWord> = {}): CaptionWord[] =>
  text.split(' ').map((word, i, all) => ({ text: word, startMs: from + i * 300, endMs: from + i * 300 + 280, ...flags, ...(i === all.length - 1 && { end: true as const }) }))
const WORDS = [
  ...say('Kok bisa ombak malah masuk ke sungai?', 0, { hook: true }),
  ...say('Dari mana datangnya', 2500, { bab: true }),
  ...say('Air laut yang naik mendorong arus sungai, lalu pecah jadi ombak setinggi empat meter.', 3600),
]
const captionsOf = (look: SupersLook, words = WORDS): Captions => ({ ...emptyDoc('9:16').captions, ...SUPERS_PRESETS.find(({ id }) => id === look)!.look, on: true, words })

describe('supers', () => {
  beforeAll(async () => { for (const look of SUPERS_LOOKS) await loadDocFonts(doc({ captions: captionsOf(look) })) })

  it('has one preset for every look, and a saved video keeps the look and what the words are', () => {
    expect(SUPERS_PRESETS.map(({ id }) => id)).toEqual([...SUPERS_LOOKS])
    const saved = parseVideoDoc(JSON.parse(JSON.stringify(doc({ captions: captionsOf('tegas') }))))
    expect(saved.captions.look).toBe('tegas')
    expect(saved.captions.words[0]).toMatchObject({ text: 'Kok', hook: true })
    expect(saved.captions.words.filter((word) => word.bab)).toHaveLength(3)
    expect(() => parseVideoDoc(doc({ captions: { ...captionsOf('tegas'), look: 'lain' as SupersLook } }))).toThrow()
  })

  it.each(SUPERS_LOOKS)('%s says every word once and in order, and keeps opening, chapter and story apart', (look) => {
    const phrases = supersPhrases(captionsOf(look))
    expect(phrases.flatMap(({ words }) => words.map(({ text }) => text))).toEqual(WORDS.map(({ text }) => text))
    expect(phrases.filter(({ kind }) => kind === 'bab').map(({ words }) => words.map(({ text }) => text).join(' '))).toEqual(['Dari mana datangnya'])
    expect(phrases[0]).toMatchObject({ kind: 'hook', startMs: 0 })
    phrases.slice(1).forEach((phrase, i) => expect(phrase.startMs).toBeGreaterThanOrEqual(phrases[i].endMs))
  })

  it.each(SUPERS_LOOKS)('%s stays inside the frame, long words too', (look) => {
    const captions = captionsOf(look, [...WORDS, ...say('pertanggungjawaban penyelenggaraan internasionalisasi kemasyarakatan', 9000)])
    for (const { startMs, endMs } of supersPhrases(captions)) {
      const box = supersBoxAt(ctx, captions, (startMs + endMs) / 2, fonts, W, H)!
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(W)
      expect(box.top).toBeGreaterThan(0)
      expect(box.bottom).toBeLessThan(H * 0.9)
    }
  })

  it('covers the picture with a white card only while a chapter is said', () => {
    const captions = captionsOf('tegas')
    expect([1000, 3200, 5000].map((at) => supersCovers(captions, at))).toEqual([false, true, false])
    const corner = (at: number) => {
      drawFrame(ctx, doc({ captions }), at, { ...fonts, picture: () => null })
      return [...ctx.getImageData(W - 5, 40, 1, 1).data.slice(0, 3)]
    }
    expect(corner(3200)).toEqual([255, 255, 255])
    expect(corner(5000)).not.toEqual([255, 255, 255])
  })
})
