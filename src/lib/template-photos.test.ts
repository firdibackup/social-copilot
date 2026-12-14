import { describe, expect, it } from 'vitest'
import type { DesignDoc } from './design-doc'
import { pickSlotPhotos } from './template-photos'

const text = (id: string, words: string) => ({ id, type: 'text', content: [{ runs: [{ text: words }] }] })
const slot = (id: string, kind = 'rect') => ({ id, type: 'shape', kind, data: { carousely: { role: 'photo' } } })
// Only what the pick reads: pages, their nodes, text runs and photo roles.
const doc = (...pages: unknown[][]) => ({ pages: pages.map((children) => ({ children })) }) as unknown as DesignDoc

describe('pickSlotPhotos', () => {
  const photos = [
    { id: 'interior', tags: ['interior', 'kafe'], product: null },
    { id: 'croissant', tags: ['croissant', 'roti'], product: 'Croissant mentega' },
    { id: 'eskopi', tags: ['kopi', 'es'], product: 'Es kopi gula aren' },
  ]

  it("gives each slot the photo that matches its page's words, each photo once", () => {
    const filled = doc(
      [slot('a'), text('t1', 'Es kopi gula aren yang pas')],
      [text('t2', 'Croissant hangat tiap pagi'), slot('b')],
      [slot('c'), slot('line', 'line')],
    )
    expect(pickSlotPhotos(filled, photos, 'Menu sarapan')).toEqual({ a: 'eskopi', b: 'croissant', c: 'interior' })
  })

  it('takes the newest when nothing matches, and leaves slots empty when the photos run out', () => {
    const filled = doc([slot('a'), slot('b')], [slot('c')])
    expect(pickSlotPhotos(filled, photos.slice(0, 2), '')).toEqual({ a: 'interior', b: 'croissant' })
    expect(pickSlotPhotos(filled, [], 'kopi')).toEqual({})
  })

  it('falls back to the whole script when the page has no matching words', () => {
    const filled = doc([slot('a'), text('t', 'Judul')])
    expect(pickSlotPhotos(filled, photos, 'Cerita croissant kami')).toEqual({ a: 'croissant' })
  })
})
