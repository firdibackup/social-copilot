import { describe, expect, it } from 'vitest'
import type { DesignDoc } from './design-doc'
import { templateSet } from '@/content/templates'
import { coverTakesPhoto, pickSlotPhotos, settledSlotPhotos } from './template-photos'

const text = (id: string, words: string) => ({ id, type: 'text', content: [{ runs: [{ text: words }] }] })
const slot = (id: string, kind = 'rect') => ({ id, type: 'shape', kind, data: { carousely: { role: 'photo' } } })
// Only what the pick reads: pages, their nodes, text runs and photo roles.
const doc = (...pages: unknown[][]) => ({ pages: pages.map((children) => ({ children })) }) as unknown as DesignDoc

describe('settledSlotPhotos', () => {
  const photos = (by: 'owner' | 'auto', ...ids: string[]) => ({ photos: { by, list: ids.map((id) => ({ id, use: 'original' as const })) } })

  it("puts a slide's own photos in its page's places, and leaves a page without a choice open", () => {
    const script = [photos('owner', 'a', 'b'), photos('auto', 'c'), photos('auto'), photos('owner'), {}]
    expect(settledSlotPhotos(script, [['s1'], ['s2', 's3'], ['s4'], ['s5'], ['s6']])).toEqual([{ s1: 'a' }, { s2: 'c' }, null, {}, null])
  })
})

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
      [slot('c'), slot('line', 'line'), text('t3', 'Suasana kafe yang tenang')],
    )
    expect(pickSlotPhotos(filled, photos, 'Menu sarapan')).toEqual([{ a: 'eskopi' }, { b: 'croissant' }, { c: 'interior' }])
  })

  it('leaves a slot empty rather than use a photo that matches nothing, or once the photos run out', () => {
    const news = doc([slot('a'), text('t', 'WhatsApp sempat gangguan pagi ini')])
    expect(pickSlotPhotos(news, photos, 'Pengguna WhatsApp tidak bisa kirim pesan')).toEqual([{}])
    const kopi = doc([slot('a'), slot('b'), text('t', 'kopi')])
    expect(pickSlotPhotos(kopi, photos, '')).toEqual([{ a: 'eskopi' }])
    expect(pickSlotPhotos(kopi, [], 'kopi')).toEqual([{}])
  })

  it('takes a photo for a described picture only when it shows what the owner described', () => {
    const page = doc([slot('a'), text('t', 'Es kopi gula aren')])
    expect(pickSlotPhotos(page, photos, 'kopi', ['kucing putih menatap cangkir kopi di meja'])).toEqual([{}])
    expect(pickSlotPhotos(page, photos, 'kopi', ['foto es kopi gula aren'])).toEqual([{ a: 'eskopi' }])
  })

  it('gives a repeated page (same slot ids) its own photo', () => {
    const repeated = doc([slot('a'), text('t', 'Es kopi')], [slot('a'), text('t', 'Croissant')])
    expect(pickSlotPhotos(repeated, photos, '')).toEqual([{ a: 'eskopi' }, { a: 'croissant' }])
  })

  it("follows the owner's picture instruction over the page's words, and leaves the slot empty when no photo fits it", () => {
    const filled = doc([slot('a'), text('t', 'Es kopi')], [slot('b'), text('t', 'Es kopi')])
    expect(pickSlotPhotos(filled, photos, 'kopi', ['Croissant mentega di meja', 'Gunung bersalju'])).toEqual([{ a: 'croissant' }, {}])
  })

  it('falls back to the whole script when the page has no matching words', () => {
    const filled = doc([slot('a'), text('t', 'Judul')])
    expect(pickSlotPhotos(filled, photos, 'Cerita croissant kami')).toEqual([{ a: 'croissant' }])
  })
})

describe('coverTakesPhoto', () => {
  it('is for a cover with a real photo area, not a small portrait or words only', () => {
    expect(['kabar-terkini', 'kartu-kaca', 'daftar-rapi', 'kutipan-tokoh', 'angka-bicara'].filter((slug) => coverTakesPhoto(templateSet(slug)!.doc)))
      .toEqual(['kabar-terkini', 'kartu-kaca', 'daftar-rapi'])
  })
})
