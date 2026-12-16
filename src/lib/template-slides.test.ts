import { describe, expect, it } from 'vitest'
import type { TextNode } from './design-doc'
import type { TextPiece } from './design-canvas'
import { parseLayerDoc } from './layer-doc'
import { TEMPLATE_SETS } from '@/content/templates'
import { templatePageLayers } from './template-slides'

const PHOTO = '22222222-2222-4222-8222-222222222222'
/** One piece per paragraph, as textPieces gives for single-style paragraphs. */
const pieces = (node: TextNode): TextPiece[] => node.content.map((paragraph, index) => ({
  text: paragraph.runs.map(run => run.text).join(''), style: paragraph.runs[0].style, align: paragraph.style.align,
  lineHeight: paragraph.style.lineHeight, x: 0, y: index * 80, w: node.box.width, h: 80,
}))

describe('templatePageLayers', () => {
  it('turns every page of every template set into a valid slide doc', () => {
    for (const set of TEMPLATE_SETS) for (const page of set.doc.pages) {
      const doc = templatePageLayers(page, pieces, () => PHOTO)
      expect(parseLayerDoc(doc), `${set.slug} ${page.name}`).toEqual({ doc })
    }
  })

  it('keeps photo slots as frames with their picture and effects, text fields and see-through colours', () => {
    const set = TEMPLATE_SETS.find(item => item.slug === 'kabar-terkini')!
    const page = set.doc.pages[0]
    const doc = templatePageLayers(page, pieces, id => set.photos[id] ? PHOTO : undefined)
    const slot = page.children.find(node => node.data?.carousely?.role === 'photo')!
    const frame = doc.layers.find(layer => layer.id === slot.id)
    expect(frame).toMatchObject({ kind: 'frame', assetId: PHOTO, effects: slot.effects })
    const title = page.children.find((node): node is TextNode => node.type === 'text' && node.data?.carousely?.field !== undefined)!
    expect(doc.layers.find(layer => layer.id === title.id)).toMatchObject({ kind: 'text', field: title.data?.carousely?.field })
    const empty = templatePageLayers(page, pieces, () => undefined)
    expect(empty.layers.find(layer => layer.id === slot.id)).not.toHaveProperty('assetId')
  })

  it('makes a cutout an ordinary picture, or nothing without one, and keeps drawn paths', () => {
    const set = TEMPLATE_SETS.find(item => item.slug === 'griya-hijau')!
    const pages = set.doc.pages.map(page => ({ page, doc: templatePageLayers(page, pieces, () => PHOTO), empty: templatePageLayers(page, pieces, () => undefined) }))
    const { page, doc, empty } = pages.find(({ page }) => page.children.some(node => node.data?.carousely?.role === 'cutout'))!
    const cutout = page.children.find(node => node.data?.carousely?.role === 'cutout')!
    expect(doc.layers.find(layer => layer.id === cutout.id)).toMatchObject({ kind: 'image', assetId: PHOTO })
    expect(empty.layers.some(layer => layer.id === cutout.id)).toBe(false)
    const path = TEMPLATE_SETS.flatMap(item => item.doc.pages).flatMap(item => item.children.map(node => ({ item, node })))
      .find(({ node }) => node.type === 'shape' && node.kind === 'path')!
    expect(templatePageLayers(path.item, pieces, () => undefined).layers.find(layer => layer.id === path.node.id)).toMatchObject({ kind: 'path' })
  })

  it('converts the design gradient angle to the slide convention and a see-through fill to a flat gradient', () => {
    const page = { id: 'p', name: 'p', width: 1080, height: 1350, background: { type: 'none' as const }, children: [
      { id: '33333333-3333-4333-8333-333333333333', name: 'a', type: 'shape' as const, kind: 'rect' as const, cornerRadius: 0, opacity: 1,
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, size: { width: 100, height: 100 },
        fill: { type: 'gradient' as const, kind: 'linear' as const, angle: 90, stops: [
          { offset: 0, color: { srgb: { r: 0, g: 0, b: 0, a: 0 } } }, { offset: 1, color: { srgb: { r: 0, g: 0, b: 0, a: 0.8 } } }] } },
      { id: '44444444-4444-4444-8444-444444444444', name: 'b', type: 'shape' as const, kind: 'ellipse' as const, cornerRadius: 0, opacity: 1,
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, size: { width: 100, height: 100 },
        fill: { type: 'solid' as const, color: { srgb: { r: 1, g: 1, b: 1, a: 0.3 } } } },
    ] }
    const [shade, dot] = templatePageLayers(page, pieces, () => undefined).layers
    // Design 90° points down; the slide's CSS angle for down is 180°.
    expect(shade).toMatchObject({ gradient: { kind: 'linear', angle: 180, stops: [{ alpha: 0 }, { alpha: 0.8 }] } })
    expect(dot).toMatchObject({ color: '#FFFFFF', gradient: { stops: [{ color: '#FFFFFF', alpha: 0.3 }, { color: '#FFFFFF', alpha: 0.3 }] } })
  })
})
