import { expect, it } from 'vitest'
import { snapPoints } from './edit'
import { toggleMarker } from './markers'
import { clip, doc } from './test-doc'

it('puts a marker, sticks to it, and takes it away again', () => {
  const first = toggleMarker(doc({ clips: [clip('a')] }), 900.4)
  const both = toggleMarker(first.doc, 300)
  expect([both.added, both.doc.markers]).toEqual([true, [300, 900]])
  expect(snapPoints(both.doc)).toEqual(expect.arrayContaining([300, 900]))
  expect(toggleMarker(both.doc, 910)).toMatchObject({ added: false, doc: { markers: [300] } })
})

it('stops at the most a video can hold', () => {
  const full = doc({ clips: [clip('a')], markers: Array.from({ length: 240 }, (_, i) => i * 100) })
  expect(toggleMarker(full, 30_000)).toEqual({ doc: full, added: null })
})
