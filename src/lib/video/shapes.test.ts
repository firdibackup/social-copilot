import { createCanvas } from '@napi-rs/canvas'
import { describe, expect, it } from 'vitest'
import { SHAPE_KINDS, type ShapeKind } from '../shape-paths'
import { emptyDoc } from './defaults'
import type { Overlay } from './doc'
import { drawFrame } from './engine/draw'
import { drawShape } from './engine/shape'
import { sizeBy } from './engine/drag'
import { softBox } from './engine/soft'
import { clip, doc, text, textStyle } from './engine/test-doc'
import { newShape, SHAPE_GROUPS } from './shapes'
import { parseVideoDoc } from './validate'

const paint = (kind: ShapeKind, extra: { hollow?: true; line?: { width: number; color?: string } } = {}) => {
  const canvas = createCanvas(140, 140)
  const ctx = canvas.getContext('2d')
  ctx.translate(70, 70)
  drawShape(ctx as never, { kind, ...extra }, '#ff0000', 100, 100, 0, 1000)
  return (x: number, y: number) => [...ctx.getImageData(x + 20, y + 20, 1, 1).data]
}
const checked = (item: unknown) => parseVideoDoc({ ...emptyDoc('9:16'), overlays: [item] }).overlays[0]

describe('shapes', () => {
  it('are all on offer, each once', () => {
    expect(SHAPE_GROUPS.flatMap(({ kinds }) => kinds).sort()).toEqual([...SHAPE_KINDS].sort())
  })

  it('are saved as they were added', () => {
    for (const kind of SHAPE_KINDS) {
      const item = newShape(kind, '9:16', 0)
      expect(checked(item)).toMatchObject({ width: item.width, height: item.height, shape: item.shape })
    }
  })

  it('always leave something to see, and belong to a colour', () => {
    const item = newShape('ellipse', '9:16', 0)
    expect(checked({ ...item, shape: { kind: 'ellipse', hollow: true } }).shape?.line?.width).toBeGreaterThan(0)
    expect(checked({ ...item, shape: { kind: 'arrow', hollow: true } }).shape).toMatchObject({ kind: 'arrow', line: {} })
    expect(checked({ ...item, media: { kind: 'adjust' } }).shape).toBeUndefined()
    expect(() => checked({ ...item, shape: { kind: 'sheep' } })).toThrow()
  })

  it('are filled inside their outline only', () => {
    const at = paint('ellipse')
    expect(at(50, 50)).toEqual([255, 0, 0, 255])
    expect(at(2, 2)[3]).toBe(0)
  })

  it('can be an outline, which stays within the layer', () => {
    const at = paint('ellipse', { hollow: true, line: { width: 0.01, color: '#0000ff' } })
    expect(at(50, 50)[3]).toBe(0)
    expect(at(50, 5)).toEqual([0, 0, 255, 255])
    for (const [x, y] of [[50, -2], [50, 102], [-2, 50], [102, 50]]) expect(at(x, y)[3]).toBe(0)
  })
})

describe('a shape in an automatic Reel', () => {
  const words = text('words', { text: 'Bakso', durationMs: 4000, style: { ...textStyle, box: softBox() } })
  const at = (overlays: Overlay[]) => {
    const canvas = createCanvas(270, 480)
    const project = doc({ clips: [clip('sky', { media: { kind: 'color', color: '#ffffff' } })], texts: [words], overlays })
    drawFrame(canvas.getContext('2d') as never, project, 1000, { picture: () => null, fontFamily: (name: string) => name } as never)
    return (x: number, y: number) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data]
  }
  const yellow = [255, 212, 59, 255]
  const plate = (extra: Partial<Overlay> = {}) => ({ ...newShape('rect', '9:16', 0), enter: 'none' as const, ...extra })
  const y = Math.round(words.transform.y * 480)

  it('keeps its colour where the picture behind the words is dimmed, and dims it no further', () => {
    const [without, shown] = [at([]), at([plate()])]
    expect(without(2, y)[0]).toBeLessThan(200)
    expect(shown(2, y)).toEqual(without(2, y))
    expect(shown(72, y)).toEqual(yellow)
  })

  it('stays under a picture that covers it', () => {
    const picture = { ...plate({ id: 'later', width: 1, height: 1 }), media: { kind: 'color' as const, color: '#00ff00' }, shape: undefined }
    expect(at([plate(), picture])(72, y)[0]).toBeLessThan(20)
    // One at another time leaves it as it was.
    expect(at([plate(), { ...picture, startMs: 3000, durationMs: 900 }])(72, y)).toEqual(yellow)
  })
})

describe('sizeBy', () => {
  it('leaves the opposite side where it is', () => {
    const box = { width: 100, height: 40, scale: 2, rotation: 0 }
    expect(sizeBy(box, 'width', 1, 20, 7, 1)).toEqual({ size: 60, dx: 10, dy: 0 })
    expect(sizeBy(box, 'width', -1, 20, 7, 1)).toEqual({ size: 40, dx: 10, dy: 0 })
    // Turned a quarter, its width lies along y.
    const turned = sizeBy({ ...box, rotation: 90 }, 'width', 1, 0, 20, 1)
    expect(turned.size).toBeCloseTo(60)
    expect([turned.dx, turned.dy].map(Math.round).map(Math.abs)).toEqual([0, 10])
    expect(sizeBy(box, 'height', 1, 0, -500, 4)).toMatchObject({ size: 2, dy: -18 })
  })
})
