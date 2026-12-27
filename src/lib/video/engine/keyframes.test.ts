import { describe, expect, it } from 'vitest'
import { itemState, keyframed } from './anim'
import { clearPoints, easeAt, MAX_KEYFRAMES, pointPosition, propState, setEase, setTransform, togglePoint } from './keyframes'
import { text, transform } from './test-doc'

const item = text('a', { durationMs: 4000 })

describe('keyframes', () => {
  it('a change without points holds for the whole item', () => {
    const moved = setTransform(item, { x: 0.2 }, 1500)!
    expect(moved.transform.x).toBe(0.2)
    expect(moved.keyframes).toEqual([])
  })

  it('a change on an item with points writes a point', () => {
    const start = togglePoint(item, 'position', 0)!
    expect(start.keyframes).toEqual([{ atMs: 0, ease: 'inOut', x: 0.5, y: 0.5 }])
    const moved = setTransform(start, { x: 0.8, y: 0.2 }, 2000)!
    expect(moved.keyframes.map((frame) => frame.atMs)).toEqual([0, 2000])
    expect(moved.transform).toBe(start.transform)
    expect(keyframed(moved.transform, moved.keyframes, 1000).x).toBeCloseTo(0.65)
    // Within 50 ms it is the same point.
    expect(setTransform(moved, { x: 0.9 }, 2040)!.keyframes).toHaveLength(2)
    expect(setTransform(moved, { x: 0.9 }, 2060)!.keyframes).toHaveLength(3)
  })

  it('tells each row what it has', () => {
    const one = togglePoint(item, 'scale', 1000)!
    expect(propState(one.keyframes, 'scale', 1000)).toBe('here')
    expect(propState(one.keyframes, 'scale', 2000)).toBe('elsewhere')
    expect(propState(one.keyframes, 'opacity', 1000)).toBe('none')
  })

  it('taking a point out leaves the other properties and nothing jumps', () => {
    let both = togglePoint(item, 'position', 1000)!
    both = setTransform(both, { x: 0.8 }, 1000)!
    both = togglePoint(both, 'opacity', 1000)!
    const without = togglePoint(both, 'position', 1000)!
    expect(without.keyframes).toEqual([{ atMs: 1000, ease: 'inOut', opacity: 1 }])
    expect(without.transform.x).toBe(0.8)
    expect(togglePoint(without, 'opacity', 1000)!.keyframes).toEqual([])
  })

  it('walks the points', () => {
    let three = togglePoint(item, 'position', 0)!
    three = setTransform(three, { x: 0.1 }, 1000)!
    three = setTransform(three, { x: 0.9 }, 3000)!
    expect(pointPosition(three.keyframes, 1020)).toEqual({ index: 1, count: 3, previous: 0, next: 3000 })
    expect(pointPosition(three.keyframes, 2000)).toEqual({ index: -1, count: 3, previous: 1000, next: 3000 })
    expect(pointPosition(three.keyframes, 3000).next).toBeNull()
    expect(easeAt(three.keyframes, 2000)!.atMs).toBe(1000)
    expect(setEase(three, 2000, 'hold').keyframes[1].ease).toBe('hold')
  })

  it('removing all keeps what is on screen', () => {
    let two = togglePoint(item, 'position', 0)!
    two = setTransform(two, { x: 0.9 }, 2000)!
    const still = clearPoints(two, 2000)
    expect(still.keyframes).toEqual([])
    expect(still.transform).toEqual({ ...transform, x: 0.9 })
  })

  it('refuses the 41st point', () => {
    let full = togglePoint(item, 'position', 0)!
    for (let i = 1; i < MAX_KEYFRAMES; i++) full = setTransform(full, { x: 0.5 }, i * 100)!
    expect(full.keyframes).toHaveLength(40)
    expect(setTransform(full, { x: 0.1 }, 3999)).toBeNull()
    expect(setTransform(full, { x: 0.1 }, 100)).not.toBeNull()
  })
})

describe('the way out', () => {
  it.each([['slideUp', 0, -1], ['slideDown', 0, 1], ['slideLeft', -1, 0], ['slideRight', 1, 0]] as const)('%s keeps going its own way', (exit, x, y) => {
    const item = { durationMs: 2000, transform, keyframes: [], enter: exit, exit }
    const entering = itemState(item, 50)
    const leaving = itemState(item, 1950)
    // Coming in it is behind its place, going out ahead of it.
    expect([Math.sign(leaving.x - transform.x), Math.sign(leaving.y - transform.y)]).toEqual([x, y])
    expect([Math.sign(transform.x - entering.x), Math.sign(transform.y - entering.y)]).toEqual([x, y])
  })
})
