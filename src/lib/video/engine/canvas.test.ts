import { createCanvas } from '@napi-rs/canvas'
import { beforeAll, describe, expect, it } from 'vitest'
import { newOverlay } from '../defaults'
import { captionBox, hitBox, itemBoxes, overlayBox, textBox, turn, type Box } from './boxes'
import { drawFrame } from './draw'
import { combine } from './components'
import { focusBy, rotateBy, scaleBy, snapBox, widthBy } from './drag'
import { loadDocFonts } from './node/fonts'
import { clip, doc, text, textStyle, transform } from './test-doc'
import type { Overlay } from '../doc'

const W = 1080
const H = 1920
const fonts = { fontFamily: (name: string) => name }
const context = () => createCanvas(W, H).getContext('2d') as unknown as CanvasRenderingContext2D
const nothing = { picture: () => null, fontFamily: (name: string) => name }

/** The rectangle of the pixels that are not the black background. */
function painted(ctx: CanvasRenderingContext2D) {
  const { data } = ctx.getImageData(0, 0, W, H)
  let left = W, top = H, right = 0, bottom = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4] < 40) continue
      left = Math.min(left, x); right = Math.max(right, x + 1)
      top = Math.min(top, y); bottom = Math.max(bottom, y + 1)
    }
  }
  return { left, top, right, bottom }
}

const edges = (box: Box) => ({ left: box.cx - box.width / 2, top: box.cy - box.height / 2, right: box.cx + box.width / 2, bottom: box.cy + box.height / 2 })

beforeAll(async () => { await loadDocFonts(doc({ texts: [text('t')] })) }, 60_000)

describe('the box around a text', () => {
  const style = { ...textStyle, shadow: false }
  const cases = [
    ['centred', text('a', { style })],
    ['left aligned', text('b', { style: { ...style, align: 'left' } })],
    ['right aligned on two lines', text('c', { text: 'Seduh pelan di rumah saja', width: 0.6, style: { ...style, align: 'right' } })],
    ['on a box', text('d', { style: { ...style, box: { color: '#cc0000', opacity: 1, radius: 0 } } })],
    ['moved and enlarged', text('e', { style, transform: { ...transform, x: 0.4, y: 0.3, scale: 1.6 } })],
  ] as const

  it.each(cases)('holds every painted pixel closely: %s', (_name, item) => {
    const ctx = context()
    drawFrame(ctx, doc({ texts: [item] }), 0, nothing)
    const ink = painted(ctx)
    const box = edges(textBox(context(), item, 0, fonts, W, H))
    const slack = item.style.size * W * item.transform.scale * 0.45
    for (const side of ['left', 'top'] as const) {
      expect(box[side]).toBeLessThanOrEqual(ink[side] + 1)
      expect(ink[side] - box[side]).toBeLessThan(slack)
    }
    for (const side of ['right', 'bottom'] as const) {
      expect(box[side]).toBeGreaterThanOrEqual(ink[side] - 1)
      expect(box[side] - ink[side]).toBeLessThan(slack)
    }
  })

  it('turns around the item, not around itself', () => {
    const item = text('a', { style: { ...textStyle, align: 'left' }, transform: { ...transform, rotation: 90 } })
    const straight = textBox(context(), { ...item, transform }, 0, fonts, W, H)
    const turned = textBox(context(), item, 0, fonts, W, H)
    expect(turned.x).toBe(540)
    expect(turned.cx).toBeCloseTo(540)
    expect(turned.cy - 960).toBeCloseTo(straight.cx - 540)
  })

  it('follows keyframes', () => {
    const item = text('a', { keyframes: [{ atMs: 0, ease: 'linear', y: 0.2 }, { atMs: 1000, ease: 'linear', y: 0.4 }] })
    expect(textBox(context(), item, 500, fonts, W, H).y).toBeCloseTo(0.3 * H)
  })
})

describe('the box around subtitles', () => {
  const captions = { ...doc().captions, on: true, y: 0.6, words: [{ text: 'Kopi', startMs: 0, endMs: 300 }, { text: 'Senja', startMs: 300, endMs: 700 }], style: { ...textStyle, shadow: false } }

  it('holds the painted words', () => {
    const ctx = context()
    drawFrame(ctx, doc({ captions }), 400, nothing)
    const ink = painted(ctx)
    const box = edges(captionBox(context(), captions, 400, fonts, W, H)!)
    expect(box.left).toBeLessThanOrEqual(ink.left)
    expect(box.right).toBeGreaterThanOrEqual(ink.right)
    expect(box.top).toBeLessThanOrEqual(ink.top)
    expect(box.bottom).toBeGreaterThanOrEqual(ink.bottom)
    expect(ink.left - box.left).toBeLessThan(textStyle.size * W * 0.6)
  })

  it('is not there when nothing shows', () => {
    expect(captionBox(context(), captions, 5000, fonts, W, H)).toBeNull()
    expect(captionBox(context(), { ...captions, on: false }, 100, fonts, W, H)).toBeNull()
  })
})

describe('picking', () => {
  const overlay: Overlay = { id: 'o', media: { kind: 'color', color: '#ff0000' }, startMs: 0, durationMs: 2000, transform, keyframes: [], enter: 'none', exit: 'none', width: 0.5, height: 0.2, radius: 0, look: { filter: 'none', brightness: 0, contrast: 0, saturation: 0 } }
  const project = doc({ clips: [clip('c1'), clip('c2')], overlays: [overlay], texts: [text('t')] })

  it('takes the topmost thing under the point', () => {
    const boxes = itemBoxes(context(), project, 100, fonts, W, H)
    expect(boxes.map((box) => box.id)).toEqual(['c1', 'o', 't'])
    expect(hitBox(boxes, 540, 960)!.id).toBe('t')
    expect(hitBox(boxes, 300, 960 + 150)!.id).toBe('o')
    expect(hitBox(boxes, 20, 20)!.id).toBe('c1')
    expect(itemBoxes(context(), project, 2500, fonts, W, H).map((box) => box.id)).toEqual(['c2'])
  })

  it('reads the point in the frame of a turned box', () => {
    const box = overlayBox({ ...overlay, transform: { ...transform, rotation: 90 } }, 0, W, H)
    expect(hitBox([box], 540, 960 + 250)?.id).toBe('o')
    expect(hitBox([box], 540 + 250, 960)).toBeNull()
  })
})

describe('dragging', () => {
  const box: Box = { id: 'a', kind: 'text', cx: 540, cy: 600, x: 540, y: 600, width: 400, height: 100, rotation: 0, scale: 1, inner: 368 }
  const options = { W, H, threshold: 18, safe: { top: 0.14, bottom: 0.35, side: 0.06 } }

  it('sticks to the middle of the canvas and to the safe zone', () => {
    expect(snapBox(box, 10, 355, options)).toEqual({ dx: 0, dy: 360, guideX: 540, guideY: 960 })
    // Top edge 8 px below the covered band.
    expect(snapBox(box, 100, -273.2, options)).toMatchObject({ dx: 100, guideX: null, guideY: H * 0.14 })
    expect(snapBox(box, 100, -273.2, options).dy).toBeCloseTo(H * 0.14 + 50 - 600)
    // Left edge near the side margin.
    expect(snapBox(box, -270, 0, options).dx).toBeCloseTo(W * 0.06 + 200 - 540)
    expect(snapBox(box, 100, 100, options)).toEqual({ dx: 100, dy: 100, guideX: null, guideY: null })
    expect(snapBox(box, 10, 0, { ...options, threshold: 0 }).dx).toBe(10)
  })

  it('resizes from the middle and stays in range', () => {
    const origin = { x: 0, y: 0 }
    expect(scaleBy(1, origin, { x: 10, y: 0 }, { x: 0, y: 25 })).toBe(2.5)
    expect(scaleBy(1, origin, { x: 10, y: 0 }, { x: 1000, y: 0 })).toBe(6)
    expect(scaleBy(1, origin, { x: 10, y: 0 }, { x: 0, y: 0 })).toBe(0.1)
  })

  it('turns, sticking at quarter turns', () => {
    const origin = { x: 0, y: 0 }
    const at = (degrees: number) => turn(100, 0, degrees)
    expect(rotateBy(0, origin, at(90), at(93))).toBe(0)
    expect(rotateBy(0, origin, at(90), at(97))).toBe(7)
    expect(rotateBy(0, origin, at(90), at(178))).toBe(90)
    expect(rotateBy(0, origin, at(90), at(118), true)).toBe(30)
    // Across the seam it goes the short way.
    expect(rotateBy(170, origin, at(175), at(-160))).toBeCloseTo(195)
  })

  it('changes the wrap width from what is visible', () => {
    expect(widthBy(box, 1, 0, 0, W)).toBeCloseTo(368 / W)
    expect(widthBy(box, 1, 54, 0, W)).toBeCloseTo((368 + 108) / W)
    expect(widthBy(box, -1, 54, 0, W)).toBeCloseTo((368 - 108) / W)
    expect(widthBy(box, 1, 5000, 0, W)).toBe(1.5)
    expect(widthBy(box, -1, 5000, 0, W)).toBe(0.1)
    expect(widthBy({ ...box, rotation: 90 }, 1, 0, 54, W)).toBeCloseTo((368 + 108) / W)
  })

  it('moves what a clip is cropped around', () => {
    const landscape = { width: 1920, height: 1080 }
    const base = clip('c')
    const size = 1920 * (H / 1080)
    expect(focusBy(base, landscape, -341.3, 50, W, H)).toEqual({ x: expect.closeTo(0.6, 3), y: 0.5 })
    expect(focusBy({ ...base, flipX: true }, landscape, -341.3, 0, W, H).x).toBeCloseTo(0.4, 3)
    expect(focusBy(base, landscape, -99999, 0, W, H).x).toBeCloseTo(1 - W / 2 / size)
    // A focus past the edge of the crop answers to the first pixel of the drag.
    expect(focusBy({ ...base, focus: { x: 0, y: 0.5 } }, landscape, -10, 0, W, H).x).toBeCloseTo(W / 2 / size + 10 / size)
    expect(focusBy({ ...base, fit: 'contain' }, landscape, -100, 0, W, H)).toBe(base.focus)
  })
})

describe('the background of a text card', () => {
  const card = (media: Parameters<typeof clip>[1]) => doc({ clips: [clip('card', media)] })
  const red = (ctx: CanvasRenderingContext2D, x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[0]

  it('runs a gradient between its two colours and drifts with time', () => {
    const made = card({ media: { kind: 'color', color: '#000000', to: '#ff0000' } })
    const ctx = context()
    drawFrame(ctx, made, 0, nothing)
    const first = red(ctx, 540, 500)
    expect(red(ctx, 540, 1800) - red(ctx, 540, 100)).toBeGreaterThan(120)
    drawFrame(ctx, made, 3000, nothing)
    expect(Math.abs(red(ctx, 540, 500) - first)).toBeGreaterThan(5)
  })

  it('blurs the photo, the same on a small and a large canvas', () => {
    // Black on the left, white on the right: a hard edge that a blur turns into a ramp.
    const photo = createCanvas(1080, 1920)
    const paint = photo.getContext('2d')
    paint.fillRect(0, 0, 1080, 1920)
    paint.fillStyle = '#ffffff'
    paint.fillRect(540, 0, 540, 1920)
    const sources = { ...nothing, picture: () => ({ source: photo as unknown as CanvasImageSource, width: 1080, height: 1920 }) }
    const at = (width: number, blur: number) => {
      const ctx = createCanvas(width, width / 9 * 16).getContext('2d') as unknown as CanvasRenderingContext2D
      drawFrame(ctx, card({ media: { kind: 'image', assetId: 'p' }, look: { filter: 'none', brightness: 0, contrast: 0, saturation: 0, blur } }), 0, sources)
      return (share: number) => red(ctx, Math.round(share * width), Math.round(width / 9 * 8))
    }
    expect(at(1080, 0)(0.48)).toBeLessThan(10)
    const full = at(1080, 60)
    const half = at(540, 60)
    expect(full(0.48)).toBeGreaterThan(40)
    expect(full(0.52)).toBeLessThan(215)
    expect(full(0.1)).toBeLessThan(10)
    // No dark rim where the picture meets the edge of the frame.
    expect(full(0.999)).toBeGreaterThan(245)
    for (const share of [0.46, 0.5, 0.54]) expect(Math.abs(full(share) - half(share))).toBeLessThan(14)
  })
})

describe('the ground of large subtitles', () => {
  it('dims a plain layer and leaves a component of shapes as bright as it was made', () => {
    const white = newOverlay({ kind: 'color', color: '#ffffff' }, 0, 2000, { id: 'o', enter: 'none', exit: 'none', transform: { ...transform, y: 0.15 }, width: 0.3, height: 0.1 })
    const plain = doc({ clips: [clip('a')], overlays: [white] })
    const value = { ...plain, captions: { ...plain.captions, on: true, preset: 'tegas' as const, words: [{ text: 'Kopi', startMs: 1500, endMs: 1900 }] } }
    const tag = combine(value, ['o'], 'Harga', 'k')
    if (typeof tag === 'string') throw new Error(tag)
    const seen = (one: typeof value) => { const ctx = context(); drawFrame(ctx, one, 500, nothing); return ctx.getImageData(W / 2, H * 0.15, 1, 1).data[0] }
    expect(seen(value)).toBeLessThan(120)
    expect(seen(tag as typeof value)).toBe(255)
  })
})
