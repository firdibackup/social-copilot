import { describe, expect, it } from 'vitest'
import type { AudioItem } from '../doc'
import { itemState } from './anim'
import { audioSegments, DUCK_GAIN, gainAt, gainCurve, speechSpans } from './audio'
import { captionPages } from './captions'
import { clip, doc, transform } from './test-doc'
import { alignBoundaries, retimeWords } from './words'

const item = (over: Partial<AudioItem>): AudioItem => ({
  id: 'm', role: 'music', assetId: 'm', startMs: 0, durationMs: 10_000, trimStartMs: 0, volume: 0.8, fadeInMs: 1000, fadeOutMs: 1000,
  duck: true, voice: null, ...over,
})

describe('sound', () => {
  const project = doc({ clips: [clip('a', { durationMs: 6000 })], audio: [item({}), item({ id: 'v', role: 'voice', startMs: 2000, durationMs: 2000, volume: 1, fadeInMs: 0, fadeOutMs: 0 })] })

  it('lowers music while a voice speaks and lets it back up', () => {
    const [music, voice] = audioSegments(project)
    const speech = speechSpans(project)
    expect(music.durationMs).toBe(6000)
    expect(gainAt(music, speech, 1500)).toBeCloseTo(0.8)
    expect(gainAt(music, speech, 3000)).toBeCloseTo(0.8 * DUCK_GAIN)
    expect(gainAt(music, speech, 5000)).toBeCloseTo(0.8)
    expect(gainAt(voice, speech, 3000)).toBe(1)
    expect(gainCurve(music, speech).some((point) => point.atMs === 2000 && point.gain < 0.2)).toBe(true)
  })

  it('fades in and out', () => {
    const [music] = audioSegments(project)
    expect(gainAt(music, [], 500)).toBeCloseTo(0.4)
    expect(gainAt(music, [], 6000)).toBe(0)
  })
})

describe('words', () => {
  const spoken = [
    { text: 'Halo', startMs: 100, endMs: 400 }, { text: 'Kak', startMs: 450, endMs: 700 },
    { text: 'ngopi', startMs: 900, endMs: 1200 }, { text: 'yuk', startMs: 1250, endMs: 1500 },
  ]

  it('keeps the written punctuation', () => {
    expect(alignBoundaries('Halo, Kak! Ngopi yuk.', spoken).map((w) => w.text)).toEqual(['Halo,', 'Kak!', 'Ngopi', 'yuk.'])
  })

  it('times edited text from the voice', () => {
    const words = retimeWords(spoken, 'Halo Kak, kopi sore yuk')
    expect(words.map((w) => w.text)).toEqual(['Halo', 'Kak,', 'kopi', 'sore', 'yuk'])
    expect(words[0].startMs).toBe(100)
    expect(words.at(-1)).toMatchObject({ startMs: 1250, endMs: 1500 })
    for (let i = 1; i < words.length; i++) expect(words[i].startMs).toBeGreaterThanOrEqual(words[i - 1].startMs)
  })

  it('keeps the last word lit while the voice says what is not written', () => {
    const said = ['Tawaran', 'hingga', 'dua', 'juta', 'dolar', 'Amerika'].map((text, i) => ({ text, startMs: i * 400, endMs: i * 400 + 350 }))
    const words = retimeWords(said, 'Tawaran hingga US$2 juta.')
    expect(words.map((w) => w.text)).toEqual(['Tawaran', 'hingga', 'US$2', 'juta.'])
    expect(words.at(-1)!.endMs).toBe(2350)
  })

  it('breaks captions at sentence ends', () => {
    const pages = captionPages(alignBoundaries('Halo Kak! Ngopi yuk', spoken), 4)
    expect(pages.map((page) => page.words.map((w) => w.text))).toEqual([['Halo', 'Kak!'], ['Ngopi', 'yuk']])
  })
})

describe('animation', () => {
  const base = { durationMs: 2000, transform, keyframes: [], enter: 'fade' as const, exit: 'slideUp' as const }

  it('enters and leaves', () => {
    expect(itemState(base, 0).opacity).toBe(0)
    expect(itemState(base, 1000)).toMatchObject({ opacity: 1, y: 0.5 })
    expect(itemState(base, 1999).opacity).toBeLessThan(0.05)
  })

  it('types out letters', () => {
    expect(itemState({ ...base, enter: 'typewriter', exit: 'none' }, 225, 10).reveal).toBeCloseTo(0.5)
  })
})
