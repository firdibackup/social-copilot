import { createCanvas } from '@napi-rs/canvas'
import { beforeAll, describe, expect, it } from 'vitest'
import { newClip, newCredit, newText, TEXT_STYLE } from '../defaults'
import { reelCard, type ReelCard } from '../reel-cards'
import { parseVideoDoc } from '../validate'
import { VIDEO_SIZES, type CaptionWord, type TextItem, type VideoDoc, type VideoRatio } from '../doc'
import { captionBox, itemBoxes, textBox, type Box } from './boxes'
import { drawFrame } from './draw'
import { layered, onCaptions, outOfFrame, pinTexts, placeTexts, roomFor } from './layout'
import { loadDocFonts } from './node/fonts'
import { clip, doc } from './test-doc'

const RATIOS = Object.keys(VIDEO_SIZES) as VideoRatio[]
const fonts = { fontFamily: (name: string) => name }
const nothing = { picture: () => null, fontFamily: (name: string) => name }
const context = (ratio: VideoRatio = '9:16', scale = 1) => createCanvas(VIDEO_SIZES[ratio].width * scale, VIDEO_SIZES[ratio].height * scale).getContext('2d') as unknown as CanvasRenderingContext2D

const at = (y: number) => ({ x: 0.5, y, scale: 1, rotation: 0, opacity: 1 })
/** A title and a source label the way a reel is made: in 9:16, one under the other. */
const title = (words: string, over: Partial<TextItem> = {}) => newText(words, 0, 5000, {
  id: 'title', transform: at(0.247), style: { ...TEXT_STYLE, size: 0.088, stroke: { color: '#000000', width: 0.004 } }, ...over,
})
const source = newText('Sumber: detikFinance · 26 Desember 2026', 0, 5000, {
  id: 'source', transform: at(0.34), style: { ...TEXT_STYLE, size: 0.034, weight: 600, box: { color: '#171827', opacity: 0.6, radius: 0.01 } },
})
const credit = (words = 'Foto: Dudva / CC0'): TextItem => ({ ...newCredit(words, 0, 5000), id: 'credit' })
const words: CaptionWord[] = 'durian utuh segar kini resmi masuk pasar China'.split(' ').map((word, i) => ({ text: word, startMs: i * 500, endMs: i * 500 + 450 }))
const captions = (y = 0.6) => ({ ...doc().captions, on: true, words, y, wordsPerView: 3 })

const LONG = 'Protokol ekspor durian segar utuh dari Indonesia ke China akhirnya diteken setelah bertahun-tahun'
const CASES: [string, Partial<VideoDoc>][] = [
  ['an old reel', { texts: [title('Durian utuh ke China'), source, credit()] }],
  ['a long title', { texts: [title(LONG), source, credit()] }],
  ['a credit on two lines', { texts: [title('Durian utuh ke China'), source, credit('Ilustrasi. Foto: Nama Pemotret Yang Panjang Sekali / CC BY-SA 4.0 International')] }],
  ['subtitles high up', { texts: [title('Durian utuh ke China'), credit()], captions: captions(0.3) }],
  ['subtitles where reels have them', { texts: [title(LONG), source, credit()], captions: captions() }],
]

const shape = (box: Box) => ({ left: box.cx - box.width / 2, top: box.cy - box.height / 2, right: box.cx + box.width / 2, bottom: box.cy + box.height / 2 })
const meet = (a: Box, b: Box) => {
  const [p, q] = [shape(a), shape(b)]
  return p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1
}
const boxesOf = (project: VideoDoc, ms = 1000) => {
  const { width, height } = VIDEO_SIZES[project.ratio]
  return itemBoxes(context(project.ratio), project, ms, fonts, width, height).filter((box) => box.kind !== 'clip')
}
const pixels = (project: VideoDoc, ms = 1000) => {
  const ctx = context(project.ratio, 0.5)
  drawFrame(ctx, project, ms, nothing)
  return Buffer.from(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data)
}

beforeAll(async () => { await loadDocFonts(doc({ texts: [title('t'), credit()], captions: captions() })) }, 60_000)

describe.each(CASES)('%s', (_name, over) => {
  it.each(RATIOS)('keeps the credit clear, and the texts apart and inside the frame, in %s', (ratio) => {
    const project = doc({ clips: [clip('a', { durationMs: 5000 })], ...over, ratio })
    const { width, height } = VIDEO_SIZES[ratio]
    for (const ms of [200, 1700, 3200]) {
      const boxes = boxesOf(project, ms)
      for (const box of boxes) {
        expect(shape(box).top).toBeGreaterThanOrEqual(0)
        expect(shape(box).bottom).toBeLessThanOrEqual(height)
        for (const other of boxes) if (other !== box) expect(meet(box, other), `${box.id} and ${other.id} at ${ms}`).toBe(false)
      }
      expect(boxes.at(-1)!.id).toBe('credit')
      expect(shape(boxes.at(-1)!).right).toBeLessThanOrEqual(width)
    }
  })
})

describe('the layout rule', () => {
  const reel = doc({ texts: [title('Durian utuh ke China'), source, credit()], captions: captions() })

  it('leaves a reel as it was made in 9:16, and again after going through the other shapes', () => {
    expect(placeTexts(context(), reel, fonts).size).toBe(0)
    const first = pixels(reel)
    for (const ratio of RATIOS) pixels({ ...reel, ratio })
    expect(pixels({ ...reel, ratio: '9:16' }).equals(first)).toBe(true)
  })

  it('keeps a title from filling a wide or square frame', () => {
    for (const ratio of ['1:1', '16:9'] as const) {
      const box = boxesOf(doc({ ratio, texts: [title(LONG), credit()] })).find((one) => one.id === 'title')!
      expect(box.height / VIDEO_SIZES[ratio].height).toBeLessThanOrEqual(0.36)
    }
  })

  it('sizes letters by the shorter side, so a wide frame has them as big as a tall one', () => {
    const one = (ratio: VideoRatio) => boxesOf(doc({ ratio, texts: [title('Kopi')] }))[0].height
    expect(one('16:9')).toBeCloseTo(one('9:16'), 0)
  })

  it.each(RATIOS)('shrinks a 500-letter text and breaks a 44-letter word to stay inside the frame, in %s', (ratio) => {
    const long = newText('Kopi Senja buka setiap hari. '.repeat(17), 0, 5000, { id: 'long', transform: at(0.5) })
    const word = title('Pneumonoultramicroscopicsilicovolcanoconiosis', { id: 'word', pinned: true })
    const { width, height } = VIDEO_SIZES[ratio]
    for (const item of [long, word]) {
      const project = doc({ ratio, texts: [item] })
      const [box] = boxesOf(project)
      expect(shape(box).left).toBeGreaterThanOrEqual(0)
      expect(shape(box).right).toBeLessThanOrEqual(width)
      expect(shape(box).top).toBeGreaterThanOrEqual(0)
      expect(shape(box).bottom).toBeLessThanOrEqual(height)
      expect(outOfFrame(context(ratio), project, fonts)).toEqual([])
    }
  })

  it('says which text cannot fit even at its smallest, without cutting it', () => {
    const wall = newText('kopi\n'.repeat(100), 0, 5000, { id: 'wall' })
    expect(outOfFrame(context(), doc({ texts: [wall, credit()] }), fonts).map((item) => item.id)).toEqual(['wall'])
  })

  it('does not move a text the owner put down, and draws the credit over it', () => {
    const over: VideoDoc = doc({ ratio: '16:9', texts: [title('Durian utuh ke China', { pinned: true, transform: at(0.15) }), credit()] })
    expect(placeTexts(context('16:9'), over, fonts).has('title')).toBe(false)
    expect(layered(context('16:9'), over, fonts).credits.map((item) => item.id)).toEqual(['credit'])
    const [under, top] = boxesOf(over)
    expect([under.id, top.id]).toEqual(['title', 'credit'])
    expect(under.cy).toBeCloseTo(0.15 * 1080, 0)
  })

  it.each(RATIOS)('changes nothing on screen when a text is pinned where it is seen, in %s', (ratio) => {
    const project = doc({ ratio, texts: [title(LONG), source, credit()] })
    const pinned = pinTexts(context(ratio), project, fonts, new Set(['title', 'source']))
    expect(pinned.texts.filter((item) => item.pinned).map((item) => item.id)).toEqual(['title', 'source'])
    expect(pixels(pinned).equals(pixels(project))).toBe(true)
  })

  it('tells when a text stands on the subtitles, and finds a new one a place that does not', () => {
    const project = doc({ texts: [title('Durian utuh ke China'), credit()], captions: captions() })
    const fresh = newText('Teks baru', 0, 3000, { id: 'fresh', transform: at(0.6) })
    expect(onCaptions(context(), project, fonts, fresh)).toBe(true)
    const moved = { ...fresh, transform: at(roomFor(context(), project, fonts, fresh)) }
    expect(onCaptions(context(), project, fonts, moved)).toBe(false)
    const boxes = boxesOf({ ...project, texts: [...project.texts, moved] })
    const own = boxes.find((box) => box.id === 'fresh')!
    for (const other of boxes) if (other !== own) expect(meet(own, other), other.id).toBe(false)
    expect(captionBox(context(), project.captions, 1000, fonts, 1080, 1920)).not.toBeNull()
  })

  it('measures a text the same at the size of the preview and of the render', () => {
    for (const ratio of RATIOS) {
      const project = doc({ ratio, texts: [title(LONG), source, credit()] })
      const { width, height } = VIDEO_SIZES[ratio]
      for (const item of layered(context(ratio), project, fonts).under) {
        const full = textBox(context(ratio), item, 1000, fonts, width, height)
        const half = textBox(context(ratio, 0.5), item, 1000, fonts, width / 2, height / 2)
        expect(Math.abs(half.height * 2 - full.height)).toBeLessThan(4)
      }
    }
  })
})

const CARDS: ReelCard[] = [
  { kind: 'angka', value: '8%', label: 'potongan maksimal untuk aplikasi ojol' },
  { kind: 'perbandingan', rows: [{ label: 'Tarif jarak dekat', from: 'Rp12.100', to: 'Rp11.400', direction: 'turun' }, { label: 'Tarif jarak jauh', from: 'Rp23.000', to: 'Rp26.000', direction: 'naik' }] },
  { kind: 'daftar', title: 'Cara cek PKH', items: ['Buka situs Cek Bansos', 'Pilih wilayah tempat tinggal', 'Tulis nama sesuai KTP'] },
]
const cardDoc = (card: ReelCard, variant: number, ratio: VideoRatio): VideoDoc => {
  const { media, texts, overlays } = reelCard(card, { startMs: 0, durationMs: 5000 }, { colors: [], locale: 'id', calm: false, variant })
  return doc({ ratio, clips: [newClip(media, 5000)], texts, overlays, captions: captions() })
}

describe('a card made for 9:16', () => {
  beforeAll(async () => { for (const card of CARDS) await loadDocFonts(cardDoc(card, 0, '9:16')) }, 60_000)

  it.each(RATIOS)('keeps its shapes in proportion and its words over the subtitles, in %s', (ratio) => {
    const { width, height } = VIDEO_SIZES[ratio]
    for (const card of CARDS) for (const variant of [0, 1]) {
      const project = cardDoc(card, variant, ratio)
      const drawn = layered(context(ratio), project, fonts)
      for (const [n, made] of project.overlays.entries()) {
        if (made.radius > 0) expect((drawn.overlays[n].width * width) / (drawn.overlays[n].height * height)).toBeCloseTo((made.width * 1080) / (made.height * 1920), 6)
      }
      const subtitles = shape(captionBox(context(ratio), project.captions, 1000, fonts, width, height)!)
      for (const item of drawn.under) {
        const box = shape(textBox(context(ratio), item, 4000, fonts, width, height))
        expect(box.left, item.text).toBeGreaterThanOrEqual(0)
        expect(box.right, item.text).toBeLessThanOrEqual(width)
        expect(box.top, item.text).toBeGreaterThanOrEqual(0)
        expect(box.bottom, item.text).toBeLessThanOrEqual(subtitles.top + 2)
      }
    }
  })

  it.each(RATIOS)('changes nothing on screen when one of its texts is taken out to be moved, in %s', (ratio) => {
    for (const card of CARDS) {
      const project = cardDoc(card, 0, ratio)
      // The marker is saved with the project.
      expect(parseVideoDoc(JSON.parse(JSON.stringify(project)))).toMatchObject({ overlays: project.overlays.map(() => ({ card: true })) })
      const pinned = pinTexts(context(ratio), project, fonts, new Set([project.texts[0].id]))
      expect(pixels(pinned, 4000).equals(pixels(project, 4000))).toBe(true)
      // In its own shape nothing has to move, so the card stays a card.
      expect([...pinned.texts, ...pinned.overlays].some((item) => item.card)).toBe(ratio === '9:16')
    }
  })

  it('stays as designed at the end of a reel, right after another card', () => {
    const look = { colors: [], locale: 'id' as const, calm: false }
    for (const last of CARDS) {
      const first = reelCard(CARDS[0], { startMs: 0, durationMs: 4000, overMs: 450 }, { ...look, variant: 0 })
      const second = reelCard(last, { startMs: 4000, durationMs: 4000 }, { ...look, variant: 1 })
      const project = doc({
        clips: [newClip(first.media, 4450), newClip(second.media, 4000)], captions: captions(),
        texts: [...first.texts, ...second.texts], overlays: [...first.overlays, ...second.overlays],
      })
      expect(placeTexts(context(), project, fonts).size).toBe(0)
    }
  })
})
