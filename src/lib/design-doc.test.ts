import { describe, expect, it } from 'vitest'
import { designAssetIds, hexColor, migrateLayerDoc, parseDesignDoc, type DesignDoc, type GroupNode, type ShapeNode, type TextNode } from './design-doc'
import type { LayerDoc, TextLayer } from './layer-doc'
import { SHAPE_KINDS } from './shape-paths'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const legacy: LayerDoc = { v: 1, width: 1080, height: 1350, layers: [
  { id: 't1', kind: 'text', text: 'Halo\ndunia', x: 80, y: 120, w: 800, h: 140, font: 'Inter', size: 56,
    weight: 700, color: '#abcdef', align: 'center', lineHeight: 1.25, italic: true, underline: true,
    uppercase: true, letterSpacing: 0.1, shadow: true, opacity: 0.5 },
  { id: 'l2', kind: 'image', assetId: id(7), role: 'logo', x: 100, y: 1100, w: 150, h: 75 },
] }
const identity = { id: id(1), pageId: id(2), nodeIds: [id(3), id(4), id(5)] }
const sample = () => migrateLayerDoc(legacy, identity, id(6), id(8), 'Contoh')

describe('design document migration', () => {
  it('migrates a full legacy page including astral characters without lowering its text budget', () => {
    const text = legacy.layers[0]
    const full = { ...legacy, layers: Array.from({ length: 30 }, (_, index) => ({ ...text, id: `t${index}`, text: '🙂'.repeat(500) })) }
    const doc = migrateLayerDoc(full, { id: id(1), pageId: id(2), nodeIds: Array.from({ length: 30 }, (_, n) => id(100 + n)) }, id(6))
    expect(doc.pages[0].children).toHaveLength(30)
    expect(parseDesignDoc(doc)).toHaveProperty('doc')
  })
  it('preserves legacy layout and actual shadow/spacing units, with stable identities', () => {
    const doc = sample()
    expect(sample()).toEqual(doc)
    expect(parseDesignDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ doc })
    const [original, text, logo] = doc.pages[0].children
    expect(original).toMatchObject({ hidden: true, locked: true, name: 'Gambar asli', fill: { assetId: id(8) } })
    expect(text).toMatchObject({ transform: { x: 80, y: 120 }, opacity: 0.5, effects: [
      { dx: 0, dy: 56 * 0.04, blur: 56 * 0.08, opacity: 0.45 },
    ], content: [{ runs: [{ text: 'Halo\ndunia', style: {
      fontFamily: 'Inter', fontStyle: 'Italic', fontSize: 56, letterSpacing: 10, case: 'upper', underline: true,
      fill: { color: hexColor('#abcdef') },
    } }], style: { align: 'center', lineHeight: 1.25 } }] })
    expect(logo).toMatchObject({ size: { width: 150, height: 75 }, fill: { fit: 'stretch', assetId: id(7) } })
    expect(designAssetIds(doc).sort()).toEqual([id(6), id(7), id(8)].sort())
    expect(legacy.layers[0]).toHaveProperty('color', '#abcdef')
  })

  it('migrates every shape kind, dashes and free paths into valid shape nodes', () => {
    const shapes: LayerDoc['layers'] = SHAPE_KINDS.map((shape, index) => ({ id: `s${index}`, kind: 'shape', shape,
      x: 10, y: 10, w: 200, h: 100, color: '#112233', radius: 4, strokeColor: '#445566', strokeWidth: 3,
      ...(index % 3 === 1 ? { dash: 'dashed' as const } : index % 3 === 2 ? { dash: 'dotted' as const } : {}) }))
    const points = [{ x: 0, y: 0, out: { x: 0.4, y: -0.3 } }, { x: 1, y: 0.2, in: { x: 1.2, y: 0 } }, { x: 0.5, y: 1 }]
    const paths: LayerDoc['layers'] = [
      { id: 'p1', kind: 'path', x: 20, y: 30, w: 300, h: 200, points, closed: true, fill: true, color: '#AA0000',
        strokeColor: '#000000', strokeWidth: 2, dash: 'dotted' },
      { id: 'p2', kind: 'path', x: 20, y: 30, w: 300, h: 200, points, closed: false, fill: false, color: '#AA0000',
        strokeColor: '#000000', strokeWidth: 6 },
    ]
    const chunks = [shapes.slice(0, 20), [...shapes.slice(20), ...paths]]
    for (const layers of chunks) {
      const doc = migrateLayerDoc({ ...legacy, layers }, { id: id(1), pageId: id(2), nodeIds: layers.map((_, n) => id(100 + n)) }, id(6))
      expect(parseDesignDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ doc })
      doc.pages[0].children.forEach((node, index) => {
        const layer = layers[index]
        if (node.type !== 'shape') throw new Error('fixture')
        if (layer.kind === 'shape') {
          expect(node).toMatchObject({ kind: layer.shape, cornerRadius: 4, stroke: { width: 3 } })
          expect(node.stroke?.dash).toBe(layer.dash)
          expect(node.path).toBeUndefined()
        } else if (layer.kind === 'path') {
          expect(node).toMatchObject({ kind: 'path', path: { points, closed: layer.closed }, stroke: { width: layer.strokeWidth } })
          expect(node.fill.type).toBe(layer.fill ? 'solid' : 'none')
          expect(node.stroke?.dash).toBe(layer.dash)
        }
      })
    }
  })

  it('requires path geometry exactly on path nodes', () => {
    const layers: LayerDoc['layers'] = [{ id: 'p1', kind: 'path', x: 20, y: 30, w: 300, h: 200, closed: false, fill: false,
      color: '#AA0000', strokeColor: '#000000', strokeWidth: 2, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }]
    const migrated = () => migrateLayerDoc({ ...legacy, layers }, { id: id(1), pageId: id(2), nodeIds: [id(3)] }, id(6))
    for (const alter of [
      (node: ShapeNode) => { delete node.path },
      (node: ShapeNode) => { node.path = { points: [{ x: 0, y: 0 }], closed: false } },
      (node: ShapeNode) => { node.path!.points[1].x = 5 },
      (node: ShapeNode) => { node.kind = 'rect' },
      (node: ShapeNode) => { node.stroke!.dash = 'long' as never },
    ]) {
      const doc = migrated()
      alter(doc.pages[0].children[0] as ShapeNode)
      expect(parseDesignDoc(doc)).toEqual({ error: 'invalid' })
    }
  })

  it('rejects invalid migration identities rather than dropping layers', () => {
    expect(() => migrateLayerDoc(legacy, { ...identity, nodeIds: [] }, id(6), id(8))).toThrow('invalid_legacy_design')
    expect(() => migrateLayerDoc(legacy, { ...identity, nodeIds: [id(3), id(3), id(5)] }, id(6), id(8))).toThrow('invalid_migrated_design')
  })
})

describe('design effects', () => {
  const shadow = { kind: 'shadow', dx: 0, dy: 4, blur: 8, color: hexColor('#000000'), opacity: 0.4 }
  const blur = { kind: 'blur', radius: 12 }
  const backdrop = { kind: 'backdropBlur', radius: 30 }
  const fade = { kind: 'fade', type: 'linear', angle: 90, start: 0.4, end: 1 }
  const shape = (kind: ShapeNode['kind'], effects: unknown[], closed?: boolean) => {
    const doc = sample()
    doc.pages[0].children.push({ id: id(20), name: 'Kartu', type: 'shape', transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
      size: { width: 200, height: 100 }, opacity: 1, kind, cornerRadius: 0, fill: { type: 'solid', color: hexColor('#ffffff') },
      ...(kind === 'path' ? { path: { points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.5, y: 1 }], closed: closed ?? true } } : {}),
      effects: effects as never })
    return doc
  }
  const withEffects = (effects: unknown[]) => {
    const doc = sample()
    doc.pages[0].children[1].effects = effects as never
    return doc
  }

  it('accepts one effect of each kind, including backdrop blur on closed shapes', () => {
    expect(parseDesignDoc(withEffects([shadow, blur, fade]))).toHaveProperty('doc')
    expect(parseDesignDoc(withEffects([{ ...fade, type: 'radial', start: 0, end: 0.01 }]))).toHaveProperty('doc')
    expect(parseDesignDoc(withEffects([{ ...blur, radius: 0 }, { ...fade, angle: -360 }]))).toHaveProperty('doc')
    for (const kind of ['rect', 'pill', 'ellipse'] as const) expect(parseDesignDoc(shape(kind, [shadow, backdrop, blur, fade]))).toHaveProperty('doc')
    expect(parseDesignDoc(shape('path', [backdrop], true))).toHaveProperty('doc')
  })

  it('rejects malformed effects, out-of-range values and unknown keys', () => {
    for (const effects of [
      [{ ...blur, radius: 101 }], [{ ...blur, radius: -1 }], [{ ...blur, radius: Infinity }], [{ ...blur, radius: '4' }],
      [{ ...blur, extra: 1 }], [{ kind: 'glow', radius: 4 }], [{ kind: 'blur' }],
      [{ ...fade, start: 0.6, end: 0.6 }], [{ ...fade, start: 0.8, end: 0.2 }], [{ ...fade, end: 1.1 }], [{ ...fade, start: -0.1 }],
      [{ ...fade, type: 'conic' }], [{ ...fade, angle: 400 }], [{ ...fade, angle: NaN }], [{ ...fade, color: '#000' }],
      [{ kind: 'fade', type: 'linear', start: 0, end: 1 }], [{ ...shadow, radius: 2 }], 'blur', [null],
    ]) expect(parseDesignDoc(withEffects(effects as unknown[])), JSON.stringify(effects)).toEqual({ error: 'invalid' })
  })

  it('allows at most one effect of each kind', () => {
    for (const effects of [[shadow, shadow], [blur, { ...blur, radius: 2 }], [fade, { ...fade, type: 'radial' }]]) {
      expect(parseDesignDoc(withEffects(effects))).toEqual({ error: 'invalid' })
    }
    expect(parseDesignDoc(shape('rect', [backdrop, backdrop]))).toEqual({ error: 'invalid' })
  })

  it('keeps backdrop blur to closed shapes', () => {
    expect(parseDesignDoc(withEffects([backdrop]))).toEqual({ error: 'invalid' })
    expect(parseDesignDoc(shape('line', [backdrop]))).toEqual({ error: 'invalid' })
    expect(parseDesignDoc(shape('path', [backdrop], false))).toEqual({ error: 'invalid' })
  })
})

describe('design validation', () => {
  it('shares platform caption limits, counting emoji as code points', () => {
    const doc = sample()
    doc.meta.caption = { mode: 'static', value: '🙂'.repeat(2200) }
    expect(parseDesignDoc(doc)).toHaveProperty('doc')
    for (const value of ['🙂'.repeat(2201), '#tag '.repeat(31), '@user '.repeat(21)]) {
      doc.meta.caption = { mode: 'static', value }
      expect(parseDesignDoc(doc)).toHaveProperty('error')
    }
  })
  it('rejects unsupported versions, unknown properties and duplicate IDs', () => {
    expect(parseDesignDoc({ ...sample(), schemaVersion: 2 })).toEqual({ error: 'version' })
    expect(parseDesignDoc({ ...sample(), html: '<script>' })).toEqual({ error: 'invalid' })
    const doc = sample()
    doc.pages[0].children[1].id = doc.pages[0].id
    expect(parseDesignDoc(doc)).toEqual({ error: 'invalid' })
  })

  it('validates AI fields, finite geometry, text bounds and local hug references', () => {
    for (const alter of [
      (doc: DesignDoc) => { doc.pages[0].children[1].transform.x = Infinity },
      (doc: DesignDoc) => { (doc.pages[0].children[1] as TextNode).content[0].runs[0].text = 'x'.repeat(10_001) },
      (doc: DesignDoc) => { doc.pages[0].children[1].data = { carousely: { field: { kind: 'image', mode: 'static' } } } },
      (doc: DesignDoc) => { doc.pages[0].children[1].data = { carousely: { hug: { textId: id(99) } } } },
    ]) {
      const doc = sample()
      alter(doc)
      expect(parseDesignDoc(doc)).toEqual({ error: 'invalid' })
    }
    const doc = sample()
    doc.pages[0].children[1].data = { carousely: { field: { kind: 'text', mode: 'ai', prompt: '', length: 'auto' } } }
    expect(parseDesignDoc(doc)).toHaveProperty('doc')
  })

  it('bounds page count, recursive depth, and total node count per page', () => {
    const doc = sample()
    doc.pages = Array.from({ length: 11 }, (_, n) => ({ ...doc.pages[0], id: id(n + 20), children: [] }))
    expect(parseDesignDoc(doc)).toEqual({ error: 'invalid' })
    const group = (n: number): GroupNode => ({ id: id(n), name: 'Group', type: 'group',
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, size: { width: 100, height: 100 }, opacity: 1, children: [] })
    const deep = sample()
    let root = group(30)
    deep.pages[0].children = [root]
    for (let n = 31; n < 40; n++) { const child = group(n); root.children = [child]; root = child }
    expect(parseDesignDoc(deep)).toEqual({ error: 'invalid' })
    deep.pages[0].children = Array.from({ length: 201 }, (_, n) => group(n + 50))
    expect(parseDesignDoc(deep)).toEqual({ error: 'invalid' })
  })

  it('discovers nested masks, image fills, hidden originals, and fonts for ownership and cleanup', () => {
    const doc = sample()
    const image = doc.pages[0].children[0]
    if (image.type !== 'image') throw new Error('fixture')
    image.fill.maskAssetId = id(9)
    doc.pages[0].children = [{ ...image, id: id(10), type: 'group', children: [image] } as GroupNode]
    doc.assets = []
    doc.fonts = [{ family: 'Inter', assetId: id(11) }]
    expect(designAssetIds(doc).sort()).toEqual([id(6), id(8), id(9), id(11)].sort())
  })
})

describe('crop and gradient migration', () => {
  const gradient = { kind: 'linear' as const, angle: 180, stops: [{ offset: 0, color: '#000000', alpha: 0 }, { offset: 1, color: '#FF8000', alpha: 0.5 }] }
  const layers: LayerDoc['layers'] = [
    { id: 'i1', kind: 'image', assetId: id(7), role: 'upload', x: 0, y: 0, w: 300, h: 100, crop: { x: 0.25, y: 0, w: 0.5, h: 1 } },
    { id: 's1', kind: 'shape', shape: 'ellipse', x: 0, y: 0, w: 100, h: 100, color: '#112233', radius: 0, strokeColor: '#000000',
      strokeWidth: 0, gradient },
    { id: 'p1', kind: 'path', x: 0, y: 0, w: 100, h: 100, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }], closed: true,
      fill: true, color: '#112233', strokeColor: '#000000', strokeWidth: 0, gradient: { ...gradient, kind: 'radial' } },
    { ...(legacy.layers[0] as TextLayer), id: 't2', gradient },
  ]
  const migrate = () => migrateLayerDoc({ ...legacy, layers }, { id: id(1), pageId: id(2), nodeIds: layers.map((_, n) => id(100 + n)) }, id(6))

  it('carries the crop as fractions and gradients with per-stop alpha, through parseDesignDoc', () => {
    const doc = migrate()
    expect(parseDesignDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ doc })
    const [image, shape, path, text] = doc.pages[0].children
    expect(image).toMatchObject({ fill: { type: 'image', fit: 'stretch', crop: { x: 0.25, y: 0, width: 0.5, height: 1 } } })
    const paint = { type: 'gradient', kind: 'linear', angle: 90, stops: [
      { offset: 0, color: { srgb: { r: 0, g: 0, b: 0, a: 0 } } }, { offset: 1, color: { srgb: { r: 1, g: 128 / 255, b: 0, a: 0.5 } } }] }
    expect((shape as ShapeNode).fill).toEqual(paint)
    expect((path as ShapeNode).fill).toMatchObject({ type: 'gradient', kind: 'radial' })
    expect((text as TextNode).content[0].runs[0].style.fill).toEqual(paint)
  })

  it('refuses crops outside the source fractions', () => {
    for (const crop of [{ x: -0.1, y: 0, width: 0.5, height: 1 }, { x: 0.6, y: 0, width: 0.5, height: 1 }, { x: 0, y: 0, width: 2, height: 1 },
      { x: 0, y: 0, width: 0.001, height: 1 }]) {
      const doc = migrate()
      const image = doc.pages[0].children[0]
      if (image.type !== 'image') throw new Error('fixture')
      image.fill.crop = crop
      expect(parseDesignDoc(doc)).toEqual({ error: 'invalid' })
    }
  })
})

describe('frame migration', () => {
  const frame = { id: 'f1', kind: 'frame', shape: 'arch', x: 100, y: 200, w: 300, h: 400, color: '#D9DCE3', radius: 0,
    strokeColor: '#171827', strokeWidth: 4 } as const
  const one = { id: id(1), pageId: id(2), nodeIds: [id(3)] }
  const migrate = (layer: LayerDoc['layers'][number]) =>
    migrateLayerDoc({ v: 1, width: 1080, height: 1350, layers: [layer] }, one, id(6)).pages[0].children[0] as ShapeNode

  it('leaves an empty frame unfilled, keeping only its stroke', () => {
    expect(migrate(frame)).toMatchObject({ type: 'shape', kind: 'arch', name: 'frame', fill: { type: 'none' },
      stroke: { color: hexColor('#171827'), width: 4 }, data: { carousely: { role: 'frame' } } })
  })

  it('fills a frame with its picture, covering it, with the stored crop', () => {
    const node = migrate({ ...frame, assetId: id(9), crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 } })
    expect(node.fill).toEqual({ type: 'image', assetId: id(9), fit: 'cover', crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.6 } })
    expect(designAssetIds(migrateLayerDoc({ v: 1, width: 1080, height: 1350, layers: [{ ...frame, assetId: id(9) }] }, one, id(6)))).toContain(id(9))
  })
})

describe('layer effects in the migrated design', () => {
  it('carries a layer\'s effects to its node and keeps the text shadow toggle beside them', () => {
    const fade = { kind: 'fade' as const, type: 'linear' as const, angle: 90, start: 0.4, end: 1 }
    const legacyDoc = { v: 1 as const, width: 1080, height: 1350, layers: [
      { id: 't1', kind: 'text' as const, x: 0, y: 0, w: 500, h: 100, text: 'Halo', font: 'Inter' as const, size: 50, weight: 700 as const,
        color: '#FFFFFF', align: 'left' as const, lineHeight: 1.2, shadow: true, effects: [{ kind: 'blur' as const, radius: 2 }] },
      { id: 's1', kind: 'shape' as const, shape: 'rect' as const, x: 0, y: 0, w: 100, h: 100, color: '#FFFFFF', radius: 0, strokeColor: '#000000', strokeWidth: 0, effects: [fade] },
    ] }
    const design = migrateLayerDoc(legacyDoc, { id: id(1), pageId: id(2), nodeIds: [id(3), id(4)] }, id(6))
    const [textNode, shapeNode] = design.pages[0].children
    expect(textNode.effects?.map((effect) => effect.kind)).toEqual(['blur', 'shadow'])
    expect(shapeNode.effects).toEqual([fade])
  })
})
