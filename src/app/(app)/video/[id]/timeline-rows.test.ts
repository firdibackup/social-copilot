import { expect, it } from 'vitest'
import { clip, doc, text } from '@/lib/video/engine/test-doc'
import { shelfAt, shelves } from './timeline-rows'

const made = doc({ clips: [clip('a', { credit: 'Foto: Budi' })], texts: [text('back'), text('front'), text('c', { text: 'Foto: Budi' })] })

it('shows the front on top, the credit over the layers, and a row for subtitles that are still to come', () => {
  expect(shelves(made).rows.map(({ ids, at }) => [ids.join(), at])).toEqual([['', null], ['c', null], ['front', 1], ['back', 0]])
  expect(shelves(doc()).rows.map(({ kind }) => kind)).toEqual(['captions', 'text'])
})

it('finds the layer under the pointer, and past both ends', () => {
  const { rows, height } = shelves(made)
  const front = rows[2]
  expect(shelfAt(rows, front.top + front.height / 2)).toEqual({ at: 1, share: 0.5 })
  expect(shelfAt(rows, 0)).toEqual({ at: 2, share: 0 })
  expect(shelfAt(rows, height + 40)).toEqual({ at: -1, share: 0 })
})
