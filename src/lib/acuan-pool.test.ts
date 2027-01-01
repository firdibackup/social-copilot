import { describe, expect, it } from 'vitest'
import { isOldStartingPool, livePool, nextReference, OWN_INSTAGRAM, poolMode, startingPool, type PoolSource } from './acuan-pool'

const source: PoolSource = { ownCarousels: ['c1', 'c2'], groups: ['c1', 'c2', 'upload'], packs: ['pack:A', 'pack:B'] }
const first = () => 0
const last = () => 0.99

describe('acuan pool', () => {
  it('skips entries that are gone, repeats, and Instagram without a carousel', () => {
    expect(livePool(['pack:A', 'gone', 'pack:A', OWN_INSTAGRAM], source)).toEqual(['pack:A', OWN_INSTAGRAM])
    expect(livePool([OWN_INSTAGRAM, 'upload'], { ...source, ownCarousels: [] })).toEqual(['upload'])
  })

  it('gives every post one entry: the first, in turn, or any', () => {
    const pool = ['pack:A', 'upload', 'pack:B']
    expect(nextReference(pool, 'satu', source, 5, last)).toBe('pack:A')
    expect([0, 1, 2, 3].map((turn) => nextReference(pool, 'giliran', source, turn, first))).toEqual(['pack:A', 'upload', 'pack:B', 'pack:A'])
    expect(nextReference(pool, 'acak', source, 0, last)).toBe('pack:B')
  })

  it('turns the own-Instagram entry into one of the carousels, and an empty pool into none', () => {
    expect(nextReference([OWN_INSTAGRAM], 'satu', source, 0, last)).toBe('c2')
    expect(nextReference(['gone'], 'acak', source, 0, first)).toBe('')
  })

  it('starts from the own carousels, else empty for the Carousely pola, never a template pack', () => {
    expect(startingPool(source)).toEqual([OWN_INSTAGRAM])
    expect(startingPool({ ...source, ownCarousels: [] })).toEqual([])
  })

  it('starts over a pool that an older version filled with one pack, but keeps one the owner shaped', () => {
    expect(isOldStartingPool(['pack:A'], 2, false)).toBe(true)
    expect(isOldStartingPool(['pack:A'], 2, true)).toBe(false)
    expect(isOldStartingPool(['pack:A', 'pack:B'], 2, false)).toBe(false)
    expect(isOldStartingPool([OWN_INSTAGRAM], 1, false)).toBe(false)
    expect(isOldStartingPool(['pack:A'], 3, false)).toBe(false)
  })
})

describe('poolMode', () => {
  it('is Satu saja for one entry and Bergiliran for more, until the owner picks one', () => {
    expect(poolMode(null, 0)).toBe('satu')
    expect(poolMode(null, 1)).toBe('satu')
    expect(poolMode(null, 3)).toBe('giliran')
    expect(poolMode('acak', 1)).toBe('acak')
    expect(poolMode('satu', 3)).toBe('satu')
  })
})
