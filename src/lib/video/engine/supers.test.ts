import { createCanvas } from '@napi-rs/canvas'
import { beforeAll, describe, expect, it } from 'vitest'
import { emptyDoc } from '../defaults'
import type { Captions, VideoDoc } from '../doc'
import { SUPER_PRESETS } from '../presets'
import { parseVideoDoc } from '../validate'
import { glueWords, lineWords } from './captions'
import { drawFrame } from './draw'
import { docFonts } from './fonts'
import { loadDocFonts } from './node/fonts'
import { superLayout, superPages } from './supers'

const W = 540
const H = 960
const fonts = { fontFamily: (name: string) => name }
const none = { ...fonts, picture: () => null, still: () => null }
const canvas = createCanvas(W, H)
const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D

const SCRIPT = 'Ada ombak yang munculnya bukan di laut, tapi di sungai. Warga Riau menjulukinya Tujuh Hantu. Namanya Bono. Waktu laut pasang, air laut masuk lewat muara yang lebar. ' +
  'Tahun 2016, James Cotton dari Australia menunggangi Bono sejauh 17,2 kilometer. Jadi, Bono bukan hantu. Berani nonton dari pinggir sungai?'
const spoken = (script: string): Captions['words'] => lineWords(script.split(' ').map((text, i) => ({ text, startMs: 200 + i * 330, endMs: 200 + i * 330 + 300 })))
const styled = (id: string, words = spoken(SCRIPT)): VideoDoc => {
  const doc = emptyDoc('9:16')
  return { ...doc, captions: { ...doc.captions, ...SUPER_PRESETS.find((preset) => preset.id === id)!.look, words } }
}
const ids = SUPER_PRESETS.map((preset) => preset.id)
const pagesOf = (doc: VideoDoc) => superPages(doc.captions).map((page) => page.words.map((word) => word.text).join(' '))

describe.each(ids)('text style %s', (id) => {
  const doc = styled(id)
  beforeAll(() => loadDocFonts(doc))

  it('shows every spoken word once, in order, and keeps names, amounts and sentences together', () => {
    const pages = pagesOf(doc)
    expect(pages.join(' ')).toBe(SCRIPT)
    for (const page of pages) expect(page).not.toMatch(/[.?!] \S/)
    for (const whole of ['James Cotton', '17,2 kilometer']) expect(pages.some((page) => page.includes(whole))).toBe(true)
  })

  it('never cuts a number that is written out', () => {
    const pages = pagesOf(styled(id, spoken('Ombaknya datang berderet, dan bisa masuk sampai enam puluh kilometer ke daratan.')))
    expect(pages.some((page) => page.includes('enam puluh kilometer'))).toBe(true)
  })

  it('opens with its first page before the voice, and changes on the spoken word', () => {
    const pages = superPages(doc.captions)
    expect(pages[0]).toMatchObject({ startMs: 0, first: true })
    for (const page of pages.slice(1)) expect(page.startMs).toBe(page.words[0].startMs)
    pages.slice(1).forEach((page, i) => expect(pages[i].endMs).toBeLessThanOrEqual(page.startMs))
  })

  it('never moves a word while its page stands, and keeps the block on the picture', () => {
    for (const page of superPages(doc.captions)) {
      const at = (ms: number) => superLayout(ctx, doc.captions, ms, fonts, W, H)!.items.map(({ text, x, baseline }) => [text, x, baseline])
      expect(at(page.endMs - 1)).toEqual(at(page.startMs))
      const { items, top, height } = superLayout(ctx, doc.captions, page.startMs, fonts, W, H)!
      expect(Math.min(...items.map((item) => item.x))).toBeGreaterThanOrEqual(0)
      expect(Math.max(...items.map((item) => item.x + item.width))).toBeLessThanOrEqual(W)
      // Instagram's own caption covers the lowest part.
      expect(top).toBeGreaterThan(H * 0.1)
      expect(top + height).toBeLessThan(H * 0.82)
    }
  })

  it('has all of its opening words within the first second, whatever the voice is at, unless it cuts on the voice', () => {
    if (doc.captions.preset === 'tegas') return
    const [page] = superPages(doc.captions)
    const frame = (ms: number) => {
      drawFrame(ctx, { ...doc, captions: { ...doc.captions, words: page.words.map((word, i) => ({ ...word, startMs: 5000 + i * 400, endMs: 5300 + i * 400 })) } }, ms, none)
      return Buffer.from(ctx.getImageData(0, 0, W, H).data)
    }
    if (id !== 'kolase' && !page.poster) expect(frame(1200).equals(frame(1800))).toBe(true)
  })

  it('has words on the first frame', () => {
    const frame = (words: Captions['words']) => {
      drawFrame(ctx, { ...doc, captions: { ...doc.captions, words } }, 0, none)
      return Buffer.from(ctx.getImageData(0, 0, W, H).data)
    }
    expect(frame(doc.captions.words).equals(frame([]))).toBe(false)
  })

  it('names the fonts it needs, and is a document that can be saved', () => {
    expect(docFonts(doc).map(({ name }) => name)).toContain(doc.captions.style.font)
    expect(parseVideoDoc(JSON.parse(JSON.stringify(doc))).captions).toEqual(doc.captions)
  })
})

describe('the words a page is about', () => {
  const key = (script: string) => superPages(styled('cerita', glueWords(spoken(script))).captions).map((page) => page.words.slice(page.key, page.keyTo).map((word) => word.text).join(' '))

  it('are the name or the amount, all of it', () => {
    expect(key('kata James Cotton')).toEqual(['James Cotton'])
    expect(key('sejauh 17,2 kilometer')).toEqual(['17,2 kilometer'])
  })
  it('are the marked ones when the script marks them', () => {
    const words = spoken('ombak datang dari laut').map((word) => (word.text === 'datang' ? { ...word, key: true as const } : word))
    const [page] = superPages(styled('cerita', words).captions)
    expect([page.key, page.keyTo]).toEqual([1, 2])
  })
})

describe('Tegas, as WinNews cuts it', () => {
  const doc = styled('tegas')
  beforeAll(() => loadDocFonts(doc))
  const picture = (captions: Captions, ms: number) => {
    drawFrame(ctx, { ...doc, captions }, ms, none)
    return Buffer.from(ctx.getImageData(0, 0, W, H).data)
  }

  it('brings every word of the hook in on the voice, with no movement after it', () => {
    const [first] = superPages(doc.captions)
    const words = first.words.map((word, i) => ({ ...word, startMs: i * 1000, endMs: i * 1000 + 800 }))
    const captions = { ...doc.captions, words }
    for (let i = 1; i < words.length; i++) {
      expect(picture(captions, i * 1000 - 40).equals(picture(captions, i * 1000 + 40))).toBe(false)
      expect(picture(captions, i * 1000 + 40).equals(picture(captions, i * 1000 + 700))).toBe(true)
    }
  })

  it('sets the hook larger than the rest, and writes its full stops and commas', () => {
    const [first, ...rest] = superPages(doc.captions)
    const sizeAt = (ms: number) => superLayout(ctx, doc.captions, ms, fonts, W, H)!.size
    const plain = rest.find((page) => !page.card && page.words.length > 3)!
    expect(sizeAt(first.startMs)).toBeGreaterThan(sizeAt(plain.startMs))
    const written = superPages(doc.captions).flatMap((page) => superLayout(ctx, doc.captions, page.startMs, fonts, W, H)!.items.map((item) => item.text))
    expect(written.some((text) => /[.,]$/.test(text))).toBe(true)
  })
})

describe('white cards', () => {
  const cards = (id: string, words = spoken(SCRIPT)) => superPages(styled(id, words).captions).filter((page) => page.card).map((page) => page.words[0].text)
  it('come at a turn of the story, never first, only in Tegas', () => {
    expect(cards('tegas').length).toBeGreaterThan(0)
    expect(superPages(styled('tegas').captions)[0].card).toBe(false)
    expect(cards('cerita')).toEqual([])
  })
  it('are short beats: a long sentence stays on the picture', () => {
    const words = spoken('Sungai ini lebar. Namanya Bono, di Sungai Kampar, Riau. Ombaknya datang saat laut pasang besar. Tapi jangan salah.')
    expect(cards('tegas', words)).toEqual(['Tapi'])
  })
  it('are only the marked ones when the script marks any', () => {
    const words = spoken(SCRIPT).map((word) => (word.text === 'Tahun' ? { ...word, card: true as const } : word))
    expect(cards('tegas', words)).toEqual(['Tahun'])
  })
})
