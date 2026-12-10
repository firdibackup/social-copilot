import { describe, expect, it } from 'vitest'
import { imageFilterCss, isNeutralAdjust, NEUTRAL_ADJUST, parseImageAdjust } from './image-adjust'
import { parseLayerDoc } from './layer-doc'
import { migrateLayerDoc } from './design-doc'

const ASSET = '11111111-1111-4111-8111-111111111111'
const docWith = (adjust: unknown) => ({ v: 1, width: 1080, height: 1350, layers: [
  { id: 'a', kind: 'image', x: 0, y: 0, w: 100, h: 100, assetId: ASSET, role: 'upload', adjust },
] })

describe('image adjustments', () => {
  it('parses valid values and rejects bad ones', () => {
    expect(parseImageAdjust({ brightness: 20, contrast: -10, saturation: 0, blur: 4 })).toEqual({ brightness: 20, contrast: -10, saturation: 0, blur: 4 })
    expect(parseImageAdjust({ brightness: 101, contrast: 0, saturation: 0, blur: 0 })).toBeNull()
    expect(parseImageAdjust({ brightness: 0, contrast: 0, saturation: 0, blur: -1 })).toBeNull()
    expect(parseImageAdjust({ brightness: 0, contrast: 0, saturation: 0 })).toBeNull()
    expect(parseImageAdjust({ brightness: 0, contrast: 0, saturation: 0, blur: 0, hue: 5 })).toBeNull()
  })

  it('builds a canvas filter, none when neutral', () => {
    expect(imageFilterCss(NEUTRAL_ADJUST)).toBe('none')
    expect(isNeutralAdjust(NEUTRAL_ADJUST)).toBe(true)
    expect(imageFilterCss({ brightness: 20, contrast: -50, saturation: 0, blur: 3 }, 2)).toBe('brightness(1.2) contrast(0.5) blur(6px)')
  })

  it('keeps adjustments through the layer doc and into the design image paint', () => {
    const adjust = { brightness: 10, contrast: 0, saturation: -100, blur: 0 }
    const parsed = parseLayerDoc(docWith(adjust))
    expect('doc' in parsed && parsed.doc.layers[0]).toMatchObject({ adjust })
    if (!('doc' in parsed)) return
    const design = migrateLayerDoc(parsed.doc, { id: crypto.randomUUID(), pageId: crypto.randomUUID(), nodeIds: [crypto.randomUUID()] }, ASSET)
    const node = design.pages[0].children.find((n) => n.type === 'image')
    expect(node && 'fill' in node && node.fill).toMatchObject({ type: 'image', adjust })
  })

  it('drops a neutral adjustment and rejects an invalid one', () => {
    const neutral = parseLayerDoc(docWith(NEUTRAL_ADJUST))
    expect('doc' in neutral && 'adjust' in neutral.doc.layers[0]).toBe(false)
    expect('error' in parseLayerDoc(docWith({ brightness: 500, contrast: 0, saturation: 0, blur: 0 }))).toBe(true)
  })
})
