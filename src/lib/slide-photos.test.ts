import { describe, expect, it } from 'vitest'
import {
  ATTACHED_PHOTO, assignPhotos, betterPhoto, carryOwnerPhotos, composeScene, fillPhotoPlaces, listPhotos, matchScriptPhotos, openAutoPhotos, parseScene, photoCodes, photoForScene, photoScore, placeAttachedPhoto,
  readPhotoIds, readScriptPhotos, slidePhotoPlan, usablePhotos, type ScriptPhotos, withAttachment } from './slide-photos'

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const photo = (number: number, ...tags: string[]) => ({ id: id(number), tags })
const villa = {
  id: id(900), title: 'Rumah Villa', photos: [
    photo(1, 'fasad', 'rumah dua lantai'), photo(2, 'fasad', 'garasi'), photo(3, 'kamar anak', 'loft'), photo(4, 'kamar mandi', 'wastafel'), photo(5, 'kamar tidur'), photo(6, 'ruang keluarga', 'dapur'),
  ],
}
const hiro = { id: id(901), title: 'Rumah Hiro', photos: [photo(21, 'fasad', 'pagar')] }
const hiroRooms = { id: id(902), title: 'Interior Hiro', photos: [photo(31, 'ruang keluarga', 'sofa'), photo(32, 'kamar mandi')] }
const groups = [villa, hiro, hiroRooms]
const slide = (scene: string, photoIds: string[] = [], productGroupIds: string[] = []) => ({ scene, photoIds, productGroupIds })
const assign = (slides: ReturnType<typeof slide>[], topic = 'Kenapa tipe Villa?', from = groups) => assignPhotos(slides, from, topic, () => '').map((item) => item.photoIds)

describe('the photos in a stored scene', () => {
  it('come back as they went in, and a scene without any stays as it is', () => {
    expect(parseScene(composeScene('The front of the house.\nAt dusk.', [id(1), id(2)]))).toEqual({ scene: 'The front of the house.\nAt dusk.', photoIds: [id(1), id(2)] })
    expect(composeScene('A calculator', [])).toBe('A calculator')
    expect(parseScene('A calculator')).toEqual({ scene: 'A calculator', photoIds: [] })
  })
})

describe('photoScore and photoForScene', () => {
  it('match an Indonesian tag with an English scene', () => {
    expect(photoScore(['kamar mandi'], 'A clean bathroom with a washbasin')).toBeGreaterThanOrEqual(10)
    expect(photoScore(['kamar mandi'], 'A calculator on a desk')).toBe(0)
    expect(photoForScene(villa.photos, "A child's bedroom with a loft bed", 4)?.id).toBe(id(3))
  })
  it('take turns when nothing fits better, and take nothing from nothing', () => {
    expect(photoForScene([photo(1), photo(2)], 'Anything', 1)?.id).toBe(id(2))
    expect(photoForScene([], 'Anything', 1)).toBeNull()
  })
})

describe('the codes a writer picks by', () => {
  it('number every photo of every group and read back, without what was made up', () => {
    expect(listPhotos(groups, hiro.id)).toEqual([{ id: 'F7', tag: 'fasad, pagar' }])
    expect(readPhotoIds(['f7', 'F99', id(4), 'F7', 3], groups)).toEqual([id(21), id(4)])
    expect(readPhotoIds('F1', groups)).toEqual([id(1)])
    expect(readPhotoIds(undefined, groups)).toEqual([])
    expect(photoCodes(groups, [id(21)])).toEqual(['F7'])
  })
})

describe('assignPhotos', () => {
  it("keeps the writer's picks and takes each slide's group from them", () => {
    const [first] = assignPhotos([slide('The facade', [id(1)], [hiro.id])], groups, '', () => '')
    expect(first).toEqual({ scene: 'The facade', photoIds: [id(1)], productGroupIds: [villa.id] })
  })
  it('gives a slide with a product but no photo the one its scene shows', () => {
    expect(assign([slide('A neat bathroom', [], [villa.id])])).toEqual([[id(4)]])
  })
  it('never leaves a house or a room without a real photo (owner, 2 Jan 2027)', () => {
    expect(assign([
      slide('The facade of the house', [id(1)]), slide("A child's bedroom"), slide('A bathroom'), slide('A couple at the front door of their house'), slide('A cosy corner of the home'),
    ])).toEqual([[id(1)], [id(3)], [id(4)], [id(2)], [id(5)]])
  })
  it('leaves an object to the image model', () => {
    expect(assign([slide('The facade', [id(1)]), slide('A calculator and a pen')])).toEqual([[id(1)], []])
  })
  it('swaps a repeated photo for an unused one of the same thing, else keeps it', () => {
    expect(assign([slide('Facade', [id(1)]), slide('Facade again', [id(1)])])).toEqual([[id(1)], [id(2)]])
    expect(assign([slide('Bathroom', [id(4)]), slide('Bathroom again', [id(4)])])).toEqual([[id(4)], [id(4)]])
  })
  it('shows the same room again rather than another one', () => {
    expect(assign([slide('Bathroom', [id(4)]), slide('The bathroom from the door')])).toEqual([[id(4)], [id(4)]])
  })
  it('stays with the main house and its own interior photos', () => {
    expect(assign([slide('The facade', [id(21)]), slide('The living room'), slide("A child's bedroom in the house")], 'Tipe Hiro')).toEqual([[id(21)], [id(31)], [id(21)]])
  })
  it('finds the house by the topic when the writer picked none', () => {
    expect(assign([slide('The facade of a house')], 'Kenapa tipe Hiro?')).toEqual([[id(21)]])
  })
  it('does nothing without photos', () => {
    expect(assign([slide('A house')], 'Rumah', [])).toEqual([[]])
  })
})

describe("the photos on a script's slides", () => {
  const text = (title: string, visual = '', photos?: ScriptPhotos) => ({ title, body: '', visual, ...(photos && { photos }) })
  const auto = (...ids: string[]): ScriptPhotos => ({ by: 'auto', list: ids.map((one) => ({ id: one, use: 'original' })) })
  const picked = (...ids: string[]): ScriptPhotos => ({ ...auto(...ids), by: 'owner' })
  const ids = (slides: { photos?: ScriptPhotos }[]) => slides.map((one) => one.photos?.list.map((photo) => photo.id) ?? null)

  it('are chosen by what each slide shows, without one where nothing fits', () => {
    const slides = matchScriptPhotos([text('Kamar anak luas', 'Kamar anak dengan loft'), text('Hitung cicilan', 'Kalkulator di meja')], groups, 'Rumah Villa', { written: true })
    expect(ids(slides)).toEqual([[id(3)], []])
    expect(slides[0].photos?.by).toBe('auto')
  })

  it("stay with the owner's pick, also an emptied slide and a rewritten text", () => {
    const slides = [text('Kamar mandi', 'Wastafel', picked(id(1))), text('Kamar anak', 'Loft', picked())]
    expect(matchScriptPhotos(openAutoPhotos(slides), groups, 'Rumah Villa')).toEqual(slides)
    expect(matchScriptPhotos(slides, groups, 'Rumah Villa', { written: true })).toEqual(slides)
  })

  it('never swap by themselves: a better one is offered', () => {
    const slide = text('Kamar mandi', 'Kamar mandi dengan wastafel', auto(id(3)))
    expect(matchScriptPhotos([slide], [villa], 'Rumah Villa')).toEqual([slide])
    expect(betterPhoto(slide, [villa], new Set([id(3)]))).toBe(id(4))
    expect(betterPhoto(slide, [villa], new Set([id(3), id(4), id(5)]))).toBeNull()
    expect(betterPhoto({ ...slide, photos: picked(id(3)) }, [villa], new Set())).toBeNull()
    expect(betterPhoto({ ...slide, photos: picked() }, [villa], new Set())).toBeNull()
    expect(betterPhoto({ ...slide, photos: auto(ATTACHED_PHOTO) }, [villa], new Set())).toBeNull()
  })

  it('are offered to a slide without one only when they clearly fit', () => {
    const coffee = [{ id: 'g', title: 'Es Kopi Susu', photos: [{ id: id(1), tags: ['es kopi susu'] }] }]
    expect(betterPhoto(text('Es kopi susu segar', '', auto()), coffee, new Set())).toBe(id(1))
    expect(betterPhoto(text('Cara memilih kopi', '', auto()), coffee, new Set())).toBeNull()
  })

  it('are chosen again when the whole script is new', () => {
    const slides = [text('Kamar mandi', 'Kamar mandi dengan wastafel', auto(id(3)))]
    expect(ids(matchScriptPhotos(openAutoPhotos(slides), [villa], 'Rumah Villa'))).toEqual([[id(4)]])
  })

  it("keep the owner's picks when the script is written anew with fewer or other slides", () => {
    const before = [text('Pembuka', '', picked(id(1))), text('Tengah'), text('Ajakan', '', picked(id(2)))]
    expect(ids(carryOwnerPhotos(before, [text('Pembuka baru'), text('Ajakan')]))).toEqual([[id(1)], [id(2)]])
  })

  it("are open again when an automatic one was deleted; the owner's pick is never traded for another", () => {
    const own = text('Rumah', '', picked(id(1), id(77)))
    const slides = usablePhotos([own, text('Rumah', '', auto(id(77))), text('Rumah', '', auto(id(77), id(2)))], groups)
    expect(slides[0]).toEqual(own)
    expect(slides[1].photos).toBeUndefined()
    expect(slides[2].photos).toEqual(auto(id(2)))
    // Posts without a product keep only what the owner picked.
    expect(usablePhotos([own, text('Rumah', '', auto(id(1)))], []).map((one) => one.photos)).toEqual([own.photos, undefined])
  })

  it('give an attached picture to the first slide the owner left open, once', () => {
    const slides = placeAttachedPhoto([text('Pembuka', '', picked(id(1))), text('Isi', '', auto(id(2))), text('Ajakan')])
    expect(ids(slides)).toEqual([[id(1)], [ATTACHED_PHOTO], null])
    expect(placeAttachedPhoto(slides)).toBe(slides)
  })

  it('carry how a photo is used to the image, with the note for the AI', () => {
    const plan = slidePhotoPlan({ by: 'owner', list: [{ id: id(1), use: 'original' }, { id: id(2), use: 'ai', note: 'Dari sudut samping' }] })
    expect(plan).toEqual({ photoIds: [id(1), id(2)], photoChanges: { [id(2)]: 'Dari sudut samping' } })
    expect(parseScene(composeScene('Halaman depan', plan.photoIds, plan.photoChanges))).toEqual({ scene: 'Halaman depan', ...plan })
  })

  it('are read from storage in their own shape only', () => {
    const list = [{ id: id(1), use: 'ai', note: 'Malam', secret: 1 }, { id: 'x', use: 'original' }, { id: id(2), use: 'lain' }]
    expect(readScriptPhotos({ by: 'owner', list })?.list[0]).toEqual({ id: id(1), use: 'ai', note: 'Malam' })
    expect(readScriptPhotos({ by: 'owner', list })?.list.map((one) => one.id)).not.toContain('x')
    expect(readScriptPhotos(undefined)).toBeUndefined()
    expect(readScriptPhotos({ by: 'robot', list })).toBeUndefined()
  })
})

describe('withAttachment', () => {
  const slides = [
    { title: 'Sampul', photos: { by: 'auto' as const, list: [{ id: 'a', use: 'original' as const }] } },
    { title: 'Isi', photos: { by: 'auto' as const, list: [] } },
  ]
  it('puts a picture that is shown on a slide, and takes it off every slide for any other use', () => {
    const shown = withAttachment(slides, true)
    expect(shown.flatMap((slide) => slide.photos!.list.map((photo) => photo.id))).toContain('attachment')
    const read = withAttachment(shown, false)
    expect(read.flatMap((slide) => slide.photos!.list.map((photo) => photo.id))).not.toContain('attachment')
    expect(withAttachment(read, false)).toBe(read)
  })
})

describe('fillPhotoPlaces', () => {
  const library = [
    { id: 'beras', tags: ['beras'], title: 'Beras' },
    { id: 'kopi', tags: ['kopi susu'], title: 'Kopi' },
    { id: 'biji', tags: ['biji kopi'], title: 'Kopi' },
    { id: 'roti', tags: ['roti'], title: 'Roti kedai' },
  ]
  const slide = (by: 'owner' | 'auto', ...ids: string[]) => ({ photos: { by, list: ids.map((id) => ({ id, use: 'original' as const })) } })
  const filled = (slides: Parameters<typeof fillPhotoPlaces>[0], places: number[]) =>
    fillPhotoPlaces(slides, places, library, 'kedai').map((item) => item.photos?.list.map((photo) => photo.id))

  it('menambah foto lain yang sejenis di tempat kedua, tanpa mengulang foto slide lain', () => {
    expect(filled([slide('auto', 'kopi')], [2])).toEqual([['kopi', 'biji']])
    expect(filled([slide('auto', 'kopi'), slide('auto', 'biji')], [2, 1])).toEqual([['kopi', 'roti'], ['biji']])
  })
  it('membiarkan pilihan pemilik, slide tanpa foto, dan slide yang fotonya cukup', () => {
    expect(filled([slide('owner', 'kopi'), slide('auto'), slide('auto', 'roti')], [2, 2, 1])).toEqual([['kopi'], [], ['roti']])
  })
  it('tidak memakai foto yang tidak nyambung', () => {
    expect(fillPhotoPlaces([slide('auto', 'kopi')], [2], [library[0], library[1]], 'kedai')[0].photos?.list).toHaveLength(1)
  })
})
