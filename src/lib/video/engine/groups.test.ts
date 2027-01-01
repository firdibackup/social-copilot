import { describe, expect, it } from 'vitest'
import { emptyDoc } from '../defaults'
import type { TextItem, VideoDoc } from '../doc'
import { duplicateMany } from './arrange'
import { group, ungroup, withGroups } from './groups'

const text = (id: string, startMs: number) => ({ id, startMs, durationMs: 1000, text: id }) as TextItem
const doc = (): VideoDoc => ({ ...emptyDoc(), texts: [text('a', 0), text('b', 2000), text('c', 4000)] })

describe('groups', () => {
  it('picks the whole group when one of its items is picked, and lets go again', () => {
    const grouped = group(doc(), ['a', 'b'], 'g')!
    expect([...withGroups(grouped, ['a'])].sort()).toEqual(['a', 'b'])
    expect(withGroups(grouped, ['c'])).toEqual(['c'])
    expect(withGroups(ungroup(grouped, ['a', 'b'])!, ['a'])).toEqual(['a'])
  })

  it('makes no group of one item, or of a group that is already one', () => {
    expect(group(doc(), ['a'], 'g')).toBeNull()
    expect(group(group(doc(), ['a', 'b'], 'g')!, ['a', 'b'], 'h')).toBeNull()
  })

  it('gives copies a group of their own', () => {
    let next = 0
    const made = duplicateMany(group(doc(), ['a', 'b'], 'g')!, ['a', 'b'], () => `n${next++}`)
    expect(withGroups(made.doc, ['a']).length).toBe(2)
    expect([...withGroups(made.doc, [made.ids[0]])].sort()).toEqual([...made.ids].sort())
  })
})
