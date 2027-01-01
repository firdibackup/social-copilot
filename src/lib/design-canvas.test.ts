import { describe, expect, it } from 'vitest'
import { drawDesignPage, fadeAlpha, fadeGeometry, hugShapes, layoutDesignText } from './design-canvas'
import { gradientGeometry } from './gradients'
import { migrateLayerDoc, type DesignPage, type ShapeNode, type TextNode } from './design-doc'
import type { LayerDoc } from './layer-doc'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const legacy: LayerDoc = { v: 1, width: 1080, height: 1350, layers: [{
  id: 't', kind: 'text', text: 'One two three', x: 0, y: 0, w: 80, h: 100, font: 'Inter', size: 20,
  weight: 700, color: '#000000', align: 'left', lineHeight: 1.2,
}] }
const text = () => migrateLayerDoc(legacy, { id: id(1), pageId: id(2), nodeIds: [id(3)] }, id(4)).pages[0].children[0] as TextNode
const context = () => ({ font: '', letterSpacing: '', measureText(this: { font: string; letterSpacing: string }, value: string) {
  const size = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 20)
  return { width: Array.from(value).length * (size / 2 + parseFloat(this.letterSpacing || '0')), fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2 }
} }) as unknown as CanvasRenderingContext2D

describe('design text layout', () => {
  it('wraps words and preserves intentional blank lines', () => {
    const node = text()
    node.content[0].runs[0].text = 'One two\n\nthree'
    const lines = layoutDesignText(context(), node, name => name)
    expect(lines.map(line => line.segments.map(part => part.text).join(''))).toEqual(['One two', '', 'three'])
    expect(lines[0]).toMatchObject({ width: 70, height: 24, ascent: 16, descent: 4 })
  })
  it('keeps rich text styles and uses the tallest run for the baseline', () => {
    const node = text()
    const style = node.content[0].runs[0].style
    node.box.width = 300
    node.content[0].runs = [{ text: 'Hello ', style }, { text: 'world', style: { ...style, fontSize: 40, underline: true } }]
    const [line] = layoutDesignText(context(), node, name => name)
    expect(line.segments.map(part => part.text)).toEqual(['Hello ', 'world'])
    expect(line).toMatchObject({ width: 160, height: 48, ascent: 32, descent: 8 })
  })
  it('applies uppercase and letter spacing and breaks long words by Unicode codepoint', () => {
    const node = text()
    node.content[0].runs[0].text = 'abcd🙂'
    node.content[0].runs[0].style = { ...node.content[0].runs[0].style, case: 'upper', letterSpacing: 10 }
    node.box.width = 36
    expect(layoutDesignText(context(), node, name => name).map(line => line.segments.map(part => part.text).join(''))).toEqual(['ABC', 'D🙂'])
  })
})

/** A 2D context that records every call; gradients record their colour stops. */
function recordingContext() {
  const calls: unknown[][] = []
  const state: Record<string, unknown> = { globalAlpha: 1 }
  const gradient = (name: string, args: number[]) => {
    const stops: [number, string][] = []
    calls.push(['gradient', name, ...args])
    return { name, args, stops, addColorStop: (offset: number, color: string) => { stops.push([offset, color]) } }
  }
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key]
      if (key === 'createLinearGradient') return (...args: number[]) => gradient('linear', args)
      if (key === 'createRadialGradient') return (...args: number[]) => gradient('radial', args)
      if (key === 'measureText') return () => ({ width: 10, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 })
      if (key === 'fill' || key === 'fillText') return (...args: unknown[]) => { calls.push([key, target.fillStyle, ...args]) }
      return (...args: unknown[]) => { calls.push([key, ...args]) }
    },
    set(target, key: string, value) { target[key] = value; return true },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls }
}

describe('design fade', () => {
  const near = (value: number, want: number) => expect(Math.abs(value - want)).toBeLessThan(1e-9)

  it('keeps the start side opaque and the end side transparent, for every direction', () => {
    const w = 200, h = 100
    const cases = [
      { angle: 90, start: [w / 2, 0], end: [w / 2, h] },   // Bawah: fades out towards the bottom
      { angle: 270, start: [w / 2, h], end: [w / 2, 0] },  // Atas
      { angle: 0, start: [0, h / 2], end: [w, h / 2] },    // Kanan
      { angle: 180, start: [w, h / 2], end: [0, h / 2] },  // Kiri
    ]
    for (const { angle, start, end } of cases) {
      const fade = { type: 'linear' as const, angle, start: 0.3, end: 0.8 }
      near(fadeAlpha(fade, w, h, start[0], start[1]), 1)
      near(fadeAlpha(fade, w, h, end[0], end[1]), 0)
      const at = (f: number) => [start[0] + (end[0] - start[0]) * f, start[1] + (end[1] - start[1]) * f]
      near(fadeAlpha(fade, w, h, ...at(0.3) as [number, number]), 1)
      near(fadeAlpha(fade, w, h, ...at(0.55) as [number, number]), 0.5)
      near(fadeAlpha(fade, w, h, ...at(0.8) as [number, number]), 0)
    }
  })

  it('lays a linear fade on the Paint gradient line, cut to start..end', () => {
    const points = (fade: Parameters<typeof fadeGeometry>[0]) => {
      const g = fadeGeometry(fade, 200, 100)
      return g.kind === 'linear' && [g.x0, g.y0, g.x1, g.y1].map(n => Math.round(n * 1e9) / 1e9 + 0)
    }
    expect(points({ type: 'linear', angle: 90, start: 0.25, end: 0.75 })).toEqual([100, 25, 100, 75])
    expect(points({ type: 'linear', angle: 0, start: 0, end: 1 })).toEqual([0, 50, 200, 50])
  })

  it('runs a radial fade from the centre to the farthest corner, ignoring the angle', () => {
    const fade = { type: 'radial' as const, angle: 33, start: 0.5, end: 1 }
    const r = Math.hypot(200, 100) / 2
    expect(fadeGeometry(fade, 200, 100)).toEqual({ kind: 'radial', cx: 100, cy: 50, r0: r / 2, r1: r })
    near(fadeAlpha(fade, 200, 100, 100, 50), 1)
    near(fadeAlpha(fade, 200, 100, 0, 0), 0)
    near(fadeAlpha(fade, 200, 100, 100 + r * 0.75, 50), 0.5)
  })
})

describe('design crop and gradients', () => {
  const base = id(4)
  const asset = '11111111-1111-4111-8111-111111111111'
  const images = new Map([[base, { image: { tag: 'base' } as unknown as CanvasImageSource, width: 1080, height: 1350 }],
    [asset, { image: { tag: 'photo' } as unknown as CanvasImageSource, width: 400, height: 200 }]])
  const draw = (layers: LayerDoc['layers']) => {
    const doc = migrateLayerDoc({ v: 1, width: 1080, height: 1350, layers }, { id: id(1), pageId: id(2),
      nodeIds: layers.map((_, n) => id(10 + n)) }, base)
    const recorder = recordingContext()
    drawDesignPage(recorder.ctx, doc.pages[0], images, (name) => name)
    return recorder.calls
  }

  it('draws an image crop (source fractions) stretched into the box, like layer-canvas', () => {
    const calls = draw([{ id: 'i', kind: 'image', assetId: asset, role: 'upload', x: 10, y: 20, w: 300, h: 50, crop: { x: 0.25, y: 0.5, w: 0.5, h: 0.5 } }])
    const photo = calls.filter((call) => call[0] === 'drawImage').at(-1)
    expect(photo).toEqual(['drawImage', images.get(asset)!.image, 100, 100, 200, 100, 0, 0, 300, 50])
  })

  it('mirrors a flipped image inside its own box', () => {
    const calls = draw([{ id: 'i', kind: 'image', assetId: asset, role: 'upload', x: 10, y: 20, w: 300, h: 50, flipX: true }])
    const at = calls.findLastIndex((call) => call[0] === 'drawImage')
    expect(calls.slice(at - 2, at + 2)).toEqual([['translate', 300, 0], ['scale', -1, 1],
      ['drawImage', images.get(asset)!.image, 0, 0, 400, 200, 0, 0, 300, 50], ['restore']])
    const plain = draw([{ id: 'i', kind: 'image', assetId: asset, role: 'upload', x: 10, y: 20, w: 300, h: 50 }])
    expect(plain.filter((call) => call[0] === 'scale' && call[1] === -1)).toEqual([])
  })

  it('adds a node blur to an image adjustment instead of replacing it', () => {
    const doc = migrateLayerDoc({ v: 1, width: 1080, height: 1350, layers: [{ id: 'i', kind: 'image', assetId: asset, role: 'upload',
      x: 0, y: 0, w: 300, h: 50, adjust: { brightness: 10, contrast: 0, saturation: 0, blur: 0 } }] }, { id: id(1), pageId: id(2), nodeIds: [id(10)] }, base)
    const node = doc.pages[0].children[0]
    node.effects = [{ kind: 'blur', radius: 6 }]
    const recorder = recordingContext()
    let filter: unknown
    const ctx = new Proxy(recorder.ctx, { get: (target, key) => key === 'drawImage'
      ? (...args: unknown[]) => { if (args[0] === images.get(asset)!.image) filter = target.filter; recorder.calls.push(['drawImage', ...args]) }
      : Reflect.get(target, key) }) as CanvasRenderingContext2D
    drawDesignPage(ctx, doc.pages[0], images, (name) => name)
    expect(filter).toBe('blur(6px) brightness(1.1)')
  })

  it('blurs the backdrop inside the shape outline before filling it', () => {
    const doc = migrateLayerDoc({ v: 1, width: 1080, height: 1350, layers: [{ id: 's', kind: 'shape', shape: 'pill', x: 10, y: 20,
      w: 200, h: 100, color: '#ffffff', radius: 12, strokeColor: '#000000', strokeWidth: 0 }] }, { id: id(1), pageId: id(2), nodeIds: [id(10)] }, base)
    doc.pages[0].children[0].effects = [{ kind: 'backdropBlur', radius: 20 }]
    const recorder = recordingContext()
    ;(recorder.ctx as unknown as Record<string, unknown>).canvas = { tag: 'canvas' }
    drawDesignPage(recorder.ctx, doc.pages[0], images, (name) => name)
    const names = recorder.calls.map((call) => call[0])
    const backdrop = recorder.calls.findIndex((call) => call[0] === 'drawImage' && (call[1] as { tag?: string }).tag === 'canvas')
    expect(backdrop).toBeGreaterThan(-1)
    expect(names.lastIndexOf('clip', backdrop)).toBeGreaterThan(names.lastIndexOf('beginPath', backdrop))
    expect(names.indexOf('fill', backdrop)).toBeGreaterThan(backdrop)
  })

  it('lays a layer gradient out exactly as layer-canvas does, for every angle and radial', () => {
    for (const angle of [0, 45, 90, 135, 180, 225, 270, 315, -30]) {
      for (const kind of ['linear', 'radial'] as const) {
        const box = { x: 10, y: 20, w: 200, h: 100 }
        const gradient = { kind, angle, stops: [{ offset: 0, color: '#FF0000', alpha: 1 }, { offset: 1, color: '#0000FF', alpha: 0.3 }] }
        const calls = draw([{ id: 's', kind: 'shape', shape: 'rect', ...box, color: '#123456', radius: 0, strokeColor: '#000000',
          strokeWidth: 0, gradient }])
        const created = calls.find((call) => call[0] === 'gradient')!
        // layer-canvas: in canvas px over the box; design-canvas: in the node's local frame (origin at the box corner).
        const expected = gradientGeometry(gradient, { ...box, x: 0, y: 0 })
        const numbers = (created.slice(2) as number[]).map((n) => Math.round(n * 1e6) / 1e6 + 0)
        const want = expected.kind === 'linear' ? [expected.x0, expected.y0, expected.x1, expected.y1]
          : [expected.cx, expected.cy, 0, expected.cx, expected.cy, expected.r]
        expect([created[1], ...numbers], `${kind} ${angle}`).toEqual([kind, ...want.map((n) => Math.round(n * 1e6) / 1e6 + 0)])
        const fill = calls.find((call) => call[0] === 'fill')![1] as { stops: [number, string][] }
        expect(fill.stops).toEqual([[0, 'rgba(255,0,0,1)'], [1, 'rgba(0,0,255,0.3)']])
      }
    }
  })
})

describe('hugShapes', () => {
  // The fake context draws every character half its size wide: 'abc' at 100 px is 150.
  const shape = (over: Partial<ShapeNode>): ShapeNode => ({
    ...structuredClone(text()), type: 'shape', id: id(9), shape: 'rect', cornerRadius: 0, fill: { type: 'solid', color: { srgb: { r: 1, g: 1, b: 0, a: 1 } } }, strokes: [],
    data: { carousely: { hug: { textId: id(3) } } }, ...over,
  } as unknown as ShapeNode)
  const headline = (paragraphs: string[], align: 'left' | 'center' = 'left'): TextNode => {
    const node = text()
    const base = node.content[0]
    return { ...node, transform: { ...node.transform, x: 80, y: 100 }, size: { width: 900, height: 200 },
      box: { ...node.box, width: 900, height: 200, verticalAlign: 'bottom' },
      content: paragraphs.map(words => ({ style: { ...base.style, align, lineHeight: 1 }, runs: [{ text: words, style: { ...base.runs[0].style, fontSize: 100 } }] })) }
  }
  const hugged = (node: TextNode, over: Partial<ShapeNode>) => {
    const box = shape(over)
    const page = { id: id(2), width: 1080, height: 1350, children: [box, node] } as unknown as DesignPage
    return hugShapes(context(), page, name => name).children[0] as ShapeNode
  }
  const marker = { transform: { ...text().transform, x: 64, y: 196 }, size: { width: 900, height: 100 } }

  it('fits a highlight to the last paragraph only, with the room it was designed with', () => {
    expect(hugged(headline(['a long first line', 'abc']), marker)).toMatchObject({ transform: { x: 64 }, size: { width: 150 + 32, height: 100 } })
  })
  it('centres on centred words and gives round ends more room', () => {
    const square = hugged(headline(['first', 'abcd'], 'center'), marker)
    const round = hugged(headline(['first', 'abcd'], 'center'), { ...marker, cornerRadius: 50 })
    expect(square.transform.x + square.size.width / 2).toBeCloseTo(530)
    expect(round.transform.x + round.size.width / 2).toBeCloseTo(530)
    expect(round.size.width).toBeGreaterThan(square.size.width)
  })
  it('hides a highlight without a last line of its own, or without words', () => {
    expect(hugged(headline(['only one line']), marker).hidden).toBe(true)
    expect(hugged(headline(['first', ' ']), marker).hidden).toBe(true)
  })
  it('leaves shapes that hug nothing as they are', () => {
    const plain = shape({ ...marker, data: undefined } as Partial<ShapeNode>)
    const page = { id: id(2), width: 1080, height: 1350, children: [plain, headline(['a', 'b'])] } as unknown as DesignPage
    expect(hugShapes(context(), page, name => name).children[0]).toBe(plain)
  })
})
