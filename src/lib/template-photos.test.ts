import { describe, expect, it } from 'vitest'
import { walkNodes, type DesignDoc } from './design-doc'
import { TEMPLATE_SETS, templateSet } from '@/content/templates'
import { withoutPhotos } from './empty-photo'
import { coverTakesPhoto, fillSpots, photoSpots, pickSlotPhotos, placeOwnPhotos, settledPhotos } from './template-photos'

const text = (id: string, words: string) => ({ id, type: 'text', content: [{ runs: [{ text: words }] }] })
const slot = (id: string, kind = 'rect') => ({ id, type: 'shape', kind, size: { width: 100, height: 100 }, data: { carousely: { role: 'photo' } } })
// Only what the pick reads: pages, their nodes, text runs and photo roles.
const doc = (...pages: unknown[][]) => ({ pages: pages.map((children) => ({ width: 1080, height: 1350, children })) }) as unknown as DesignDoc

describe('settledPhotos', () => {
  const photos = (by: 'owner' | 'auto', ...ids: string[]) => ({ photos: { by, list: ids.map((id) => ({ id, use: 'original' as const })) } })

  it("gives a slide's own photos, and leaves a page without a choice open", () => {
    expect([photos('owner', 'a', 'b'), photos('auto', 'c'), photos('auto'), photos('owner'), {}].map(settledPhotos)).toEqual([['a', 'b'], ['c'], null, [], null])
  })
})

describe('every photo spot of every template', () => {
  const pages = TEMPLATE_SETS.flatMap((set) => set.doc.pages.map((page, index) => ({ name: `${set.slug} ${index + 1}`, page, spots: photoSpots(set.doc, index), fills: (doc: Pick<DesignDoc, 'pages'>) =>
    walkNodes(doc.pages[0].children).filter((node) => node.type === 'shape' && node.data?.carousely?.role === 'photo').map((node) => node.type === 'shape' ? node.fill : null) })))

  it.each(pages.filter(({ spots }) => spots.places.length > 0))('$name: one photo leaves none empty, and the first is on the main one', ({ page, spots, fills }) => {
    for (const photos of [['a'], ['a', 'b'], ['a', 'b', 'c']]) {
      const own = fillSpots(spots, photos)
      const filled = fills(placeOwnPhotos({ pages: [page], assets: [], fonts: [] } as unknown as DesignDoc, own))
      expect(filled).toHaveLength(spots.places.length + spots.echoes.length)
      expect(filled.every((fill) => fill?.type === 'image')).toBe(true)
      expect(own[spots.places[0]]).toBe('a')
      expect(spots.echoes.map((id) => own[id])).toEqual(spots.echoes.map(() => 'a'))
    }
  })

  it.each(pages.filter(({ spots }) => spots.places.length > 0))('$name: without a photo no empty slot is left', ({ page, fills }) => {
    const before = fills({ pages: [page] })
    for (const fill of fills({ pages: [withoutPhotos(page)] })) {
      expect(fill?.type).toBe('solid')
      expect(before).not.toContainEqual(fill)
    }
  })

  it('a page left without a photo keeps one calm colour: no bright patch under the shade, no grey glass', () => {
    const shown = (slug: string, page: number) => {
      const empty = withoutPhotos(templateSet(slug)!.doc.pages[page])
      return walkNodes(empty.children).flatMap((node) => node.type === 'shape' && node.fill.type === 'solid' && node.size.width >= empty.width / 2 ? [node.fill.color.srgb] : [])
    }
    for (const page of [1, 3]) for (const { r } of shown('kotak-kuning', page).slice(0, 1)) expect(r).toBeLessThan(0.1)
    expect(shown('kartu-kaca', 1).filter(({ r, a }) => r === 1 && a < 1)).toEqual([])
  })

  it('the first photo goes to the sharp picture, not to the blurred one behind it', () => {
    const named = (slug: string, page: number) => {
      const { doc } = templateSet(slug)!
      const name = (id: string) => walkNodes(doc.pages[page].children).find((node) => node.id === id)!.name
      const { places, echoes } = photoSpots(doc, page)
      return { places: places.map(name), echoes: echoes.map(name) }
    }
    expect(named('kartu-kaca', 0)).toEqual({ places: ['Foto'], echoes: ['Latar blur'] })
    expect(named('sorot-navy', 0)).toEqual({ places: ['Foto: panggung'], echoes: ['Foto: sorot'] })
    expect(named('garis-jingga', 3)).toEqual({ places: ['Foto: unit a', 'Foto: unit b'], echoes: [] })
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

  it('leaves a slot empty rather than use a photo that matches nothing, and repeats the one it has', () => {
    const news = doc([slot('a'), text('t', 'WhatsApp sempat gangguan pagi ini')])
    expect(pickSlotPhotos(news, photos, 'Pengguna WhatsApp tidak bisa kirim pesan')).toEqual([{}])
    const kopi = doc([slot('a'), slot('b'), text('t', 'kopi')])
    expect(pickSlotPhotos(kopi, photos, '')).toEqual([{ a: 'eskopi', b: 'eskopi' }])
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
