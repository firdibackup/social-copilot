import { createCanvas } from '@napi-rs/canvas'
import { describe, expect, it } from 'vitest'
import { SHAPE_KINDS, type ShapeKind } from '../shape-paths'
import { emptyDoc } from './defaults'
import { drawShape } from './engine/shape'
import { sizeBy } from './engine/drag'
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
