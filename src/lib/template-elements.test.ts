import { describe, expect, it } from 'vitest'
import { templateSet } from '@/content/templates'
import { walkNodes } from './design-doc'
import { elementSpots, fitElement, parseElementPlan, placeElements } from './template-elements'
import { placePagePhotos } from './template-photos'

const full = async () => ({ x: 0, y: 0, width: 1, height: 1 })

describe('content-specific transparent elements', () => {
  it('finds replaceable pictures on actual template pages', async () => {
    const set = templateSet('griya-hijau')!
    const spots = await elementSpots(set, [0, 1, 1, 2], full)
    expect(spots.length).toBeGreaterThan(0)
    expect(new Set(spots.map(s => s.key)).size).toBe(spots.length)
    expect(spots.some(s => s.page === 2)).toBe(true)
  })

  it('replaces the existing element and removes the old overlapping members', async () => {
    const set = templateSet('griya-hijau')!
    const spots = await elementSpots(set, [0], full)
    const spot = spots[0]
    const source = { ...set.doc, pages: [set.doc.pages[0]] }
    const original = JSON.stringify(source)
    const placed = placeElements(source, [{ spot, object: 'payment terminal', picture: { assetId: 'replacement', width: 400, height: 600 } }])
    const result = placePagePhotos(placed.doc, placed.pictures)
    const nodes = walkNodes(result.pages[0].children)
    for (const id of spot.ids) {
      const node = nodes.find(n => n.id === id)
      if (spot.places.some(p => p.id === id)) {
        expect(node?.name).toBe('Elemen: payment terminal')
        expect(node?.type === 'shape' && node.fill).toEqual({ type: 'image', assetId: 'replacement', fit: 'contain' })
      } else expect(node).toBeUndefined()
    }
    expect(JSON.stringify(source)).toBe(original)
  })

  it('removes the demo when replacement generation fails', async () => {
    const set = templateSet('griya-hijau')!
    const spots = await elementSpots(set, [0], full)
    const result = placeElements({ ...set.doc, pages: [set.doc.pages[0]] }, spots.map(spot => ({ spot, object: '', picture: null })))
    const ids = new Set(walkNodes(result.doc.pages[0].children).map(n => n.id))
    for (const spot of spots) for (const id of spot.ids) expect(ids.has(id)).toBe(false)
    expect(result.pictures).toEqual([{}])
  })

  it('ignores unknown IDs and incomplete AI answers', async () => {
    const spots = await elementSpots(templateSet('griya-hijau')!, [0], full)
    const result = parseElementPlan(JSON.stringify({ sensitif: true, elemen: [
      { id: 'unknown', benda: 'house' },
      { id: spots[0].key, pertahankan: false, benda: 'credit card', emoji: ['Credit Card', 'credit card', '../x'] },
    ] }), spots)
    expect(Object.keys(result.choices)).toEqual([spots[0].key])
    expect(result.sensitive).toBe(true)
    expect(result.choices[spots[0].key].emoji).toEqual(['credit-card', 'x'])
    expect(parseElementPlan('{"elemen": []}', spots).choices).toEqual({})
  })

  it('does not cover text even when only a small safe area remains', () => {
    const box = fitElement({ x: 40, y: 40, width: 500, height: 700 }, 1, { width: 1080, height: 1350 }, true,
      [{ x: 40, y: 40, width: 500, height: 600 }])
    expect(box.y).toBeGreaterThanOrEqual(664)
    expect(box.width).toBeGreaterThan(0)
  })

  it('leaves no picture when text occupies the entire available area', () => {
    const box = fitElement({ x: 40, y: 40, width: 500, height: 700 }, 1, { width: 1080, height: 1350 }, true,
      [{ x: 0, y: 0, width: 1080, height: 1350 }])
    expect(box.width * box.height).toBe(0)
  })
})

it('keeps small replacement icons clear of the slide text too', () => {
  const box = fitElement({ x: 40, y: 40, width: 200, height: 200 }, 1, { width: 1080, height: 1350 }, false,
    [{ x: 40, y: 40, width: 200, height: 100 }])
  expect(box.y).toBeGreaterThanOrEqual(164)
})
