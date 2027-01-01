import { describe, expect, it } from 'vitest'
import type { Overlay, VideoDoc } from '../doc'
import { parseVideoDoc } from '../validate'
import { combine, takeApart } from './components'
import { around, CAPTIONS_ID, drawOrder, hasLayer, isLayered, lanes, moveLane, moveToSpot, shift, spotFor, type Shift } from './layers'
import { clip, doc, text, transform } from './test-doc'

const overlay = (id: string, startMs = 0, durationMs = 2000): Overlay => ({
  id, media: { kind: 'color', color: '#225588' }, startMs, durationMs, trimStartMs: 0, volume: 0, transform, keyframes: [], enter: 'none', exit: 'none',
  width: 0.4, height: 0.2, fit: 'cover', focus: { x: 0.5, y: 0.5 }, look: { filter: 'none', brightness: 0, contrast: 0, saturation: 0 }, flipX: false, radius: 0,
} as Overlay)
const words = [{ text: 'halo', startMs: 0, endMs: 1500 }]
const full = (over: Partial<VideoDoc> = {}): VideoDoc => {
  const base = doc({ clips: [clip('a', { credit: 'Foto: Budi' })], overlays: [overlay('o1'), overlay('o2')], texts: [text('t'), text('c', { text: 'Foto: Budi' })], ...over })
  return { ...base, captions: { ...base.captions, on: true, words } as VideoDoc['captions'] }
}
/** Back to front, by id. */
const order = (value: VideoDoc) => drawOrder(value).map(({ id }) => id).join(' ')
const rows = (value: VideoDoc) => lanes(value).map(({ ids }) => ids.join('+')).join(' | ')

describe('drawOrder', () => {
  it('is the order of always in a project nobody layered', () => {
    expect(order(full())).toBe('o1 o2 t captions c')
    expect(isLayered(full())).toBe(false)
  })

  it('follows the layers, puts a new item over them and the credit in front of all', () => {
    const moved = moveLane(full(), 2, 0)
    expect(order(moved)).toBe('t o1 o2 captions c')
    expect(isLayered(moved)).toBe(true)
    expect(order({ ...moved, overlays: [...moved.overlays, overlay('new')] })).toBe('t o1 o2 new captions c')
  })

  it('is read back from a saved project, and a layer that is no number is refused', () => {
    const moved = moveLane(full(), 3, 0)
    expect(order(parseVideoDoc(JSON.parse(JSON.stringify(moved))))).toBe('captions o1 o2 t c')
    const broken = { ...moved, captions: { ...moved.captions, layer: '2' } }
    expect(() => parseVideoDoc(JSON.parse(JSON.stringify(broken)))).toThrow()
  })
})

describe('lanes', () => {
  it('shares a row between items of one kind that never show together', () => {
    expect(rows(full({ overlays: [overlay('o1'), overlay('o2', 2000), overlay('o3', 1000)] }))).toBe('o1+o2 | o3 | t | captions | c')
  })

  it('has no row for subtitles without words', () => {
    expect(rows(doc({ texts: [text('t')] }))).toBe('t')
    expect(hasLayer(doc({ texts: [text('t')] }), [CAPTIONS_ID])).toBe(false)
    expect(hasLayer(full(), [CAPTIONS_ID])).toBe(true)
    expect(hasLayer(full(), ['a', 'c'])).toBe(false)
  })
})

describe('dropping', () => {
  it('gives an item the gap it is dropped in, and nothing where it already is', () => {
    const before = full()
    expect(spotFor(before, 'o1', 2, 0.1)).toEqual({ gap: 3 })
    expect(order(moveToSpot(before, 'o1', { gap: 3 }))).toBe('o2 t o1 captions c')
    expect(spotFor(before, 'o1', 0, 0.5)).toBeNull()
    expect(spotFor(before, 'o1', 1, 0.9)).toBeNull()
    expect(spotFor(before, 'c', 0, 0.5)).toBeNull()
  })

  it('joins a row of its own kind with room, never one that is taken', () => {
    const before = full({ overlays: [overlay('o1'), overlay('o2'), overlay('o3', 2000)] })
    expect(rows(before)).toBe('o1+o3 | o2 | t | captions | c')
    expect(spotFor(before, 'o3', 1, 0.5)).toEqual({ onto: 1 })
    expect(rows(moveToSpot(before, 'o3', { onto: 1 }))).toBe('o1 | o2+o3 | t | captions | c')
    expect(spotFor(before, 'o2', 0, 0.6)).toEqual({ gap: 0 })
    expect(spotFor(before, 'o3', 2, 0.5)).toEqual({ gap: 2 })
  })

  it('takes past the ends as the front and the back', () => {
    expect(spotFor(full(), 't', 4, 0)).toEqual({ gap: 4 })
    expect(spotFor(full(), 't', -1, 0)).toEqual({ gap: 0 })
    expect(order(moveToSpot(full(), 't', { gap: 4 }))).toBe('o1 o2 captions t c')
  })

  it('moves a row and leaves the project alone when it stays', () => {
    const before = full()
    expect(moveLane(before, 1, 1)).toBe(before)
    expect(moveLane(before, 1, 2)).toBe(before)
    expect(order(moveLane(before, 0, 99))).toBe('o2 t captions o1 c')
  })
})

describe('shift', () => {
  const to = (value: VideoDoc, where: Shift, ...ids: string[]) => shift(value, ids, where)

  it('goes to the front, the back and one step', () => {
    expect(order(to(full(), 'front', 'o1'))).toBe('o2 t captions o1 c')
    expect(order(to(full(), 'back', 't'))).toBe('t o1 o2 captions c')
    expect(order(to(full(), 'forward', 'o1'))).toBe('o2 o1 t captions c')
    expect(order(to(full(), 'backward', CAPTIONS_ID))).toBe('o1 o2 captions t c')
  })

  it('steps past what shows at the same time, not past what never meets it', () => {
    const apart = full({ overlays: [overlay('o1', 5000), overlay('o2', 4000, 2000), overlay('o3', 0)], texts: [text('t', { startMs: 0 })] })
    expect(order(to(apart, 'forward', 'o3'))).toBe('o1 o2 t o3 captions')
  })

  it('keeps the order among several, and is the same project at the end', () => {
    const front = to(full(), 'front', 'o1', 't')
    expect(order(front)).toBe('o2 captions o1 t c')
    expect(to(front, 'front', 'o1', 't')).toBe(front)
    expect(to(full(), 'back', 'o1')).toEqual(full())
    expect(to(full(), 'front', 'a')).toEqual(full())
  })
})

it('lists what shows with an item, the front first', () => {
  expect(around(full({ overlays: [overlay('o1'), overlay('late', 9000)] }), 'o1').map(({ id }) => id)).toEqual(['c', CAPTIONS_ID, 't', 'o1'])
  expect(around(full(), 'gone')).toEqual([])
})

it('keeps what lies over what when items are put together and taken apart', () => {
  const layered = shift(full(), ['t'], 'back')
  expect(order(layered)).toBe('t o1 o2 captions c')
  const one = combine(layered, ['t', 'o1'], 'Isi', 'k')
  if (typeof one === 'string') throw new Error(one)
  expect(order(one)).toBe('k o2 captions c')
  let n = 0
  const apart = takeApart(one, 'k', () => `n${++n}`, 9 / 16)!
  const kinds = drawOrder(apart.doc).map(({ kind }) => kind).join(' ')
  expect(kinds).toBe('text overlay overlay captions credit')
})
