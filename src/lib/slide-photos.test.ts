import { describe, expect, it } from 'vitest'
import { assignPhotos, composeScene, listPhotos, parseScene, photoCodes, photoForScene, photoScore, readPhotoIds } from './slide-photos'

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
