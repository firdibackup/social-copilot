import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '../../messages/en/editor.json'
import id from '../../messages/id/editor.json'
import type { SlidePhoto } from './assets'
import { editedPhoto, layOnBackdrop, photoEditGroups } from './photo-edit'
import { EDIT_KEPT, PHOTO_EDIT_GROUPS, askedEdit, editAllowed, editCodes, editCommand } from './photo-edit-options'
import { shownChanges } from './slide-photos'

vi.mock('./video/cutout', () => ({ cutPhoto: vi.fn(async () => { throw new Error('no_subject') }) }))

const photo: SlidePhoto = { id: 'a', title: 'Kopi', tags: [], width: 10, height: 10, bytes: new Uint8Array([1]), dataUrl: 'data:,' }
afterEach(() => vi.unstubAllEnvs())

describe('photoEditGroups', () => {
  it('is empty until a switch is on, for everyone or for named accounts', () => {
    expect(photoEditGroups('satu')).toEqual([])
    vi.stubEnv('PHOTO_EDIT_SUDUT', 'satu, dua')
    vi.stubEnv('PHOTO_EDIT_LATAR', 'semua')
    expect([photoEditGroups('dua'), photoEditGroups('tiga'), photoEditGroups('')]).toEqual([['sudut', 'latar'], ['latar'], ['latar']])
  })
})

describe('editedPhoto', () => {
  it('leaves the original where the switch is off', async () => {
    expect(await editedPhoto('satu', photo, 'sudut:atas', [])).toBe(photo)
  })
  it('tells the model the command behind the choice, and the owner’s own words only with both groups on', async () => {
    vi.stubEnv('PHOTO_EDIT_SUDUT', 'semua')
    expect((await editedPhoto('satu', photo, 'sudut:atas', [])).change).toBe(editCommand('sudut:atas'))
    expect(await editedPhoto('satu', photo, 'tambahkan uap', [])).toBe(photo)
    vi.stubEnv('PHOTO_EDIT_ELEMEN', 'semua')
    expect((await editedPhoto('satu', photo, 'tambahkan uap', [])).change).toBe('tambahkan uap')
  })
  it('keeps the original when its subject can’t be cut out', async () => {
    vi.stubEnv('PHOTO_EDIT_LATAR', 'semua')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const skipped: string[] = []
    expect(await editedPhoto('satu', photo, 'latar:kayu', skipped)).toEqual({ ...photo, kept: true })
    expect(skipped).toHaveLength(1)
    // The slide says so, and a retry does not read it as the owner's own words.
    const changes = shownChanges({ a: 'latar:kayu', b: 'sudut:atas' }, ['a'])
    expect(changes).toEqual({ a: EDIT_KEPT, b: 'sudut:atas' })
    expect(editAllowed(EDIT_KEPT, ['sudut', 'elemen', 'latar'])).toBe(false)
  })
})

it('lays the subject on the backdrop pixel for pixel, in its own place', async () => {
  const cut = await sharp({ create: { width: 400, height: 500, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: { create: { width: 120, height: 200, channels: 3, background: '#2050c0' } }, left: 140, top: 200 }]).png().toBuffer()
  for (const code of ['latar:kayu', 'latar:kafe', 'latar:polos']) {
    const { bytes, width, height } = await layOnBackdrop(cut, code)
    expect([width, height]).toEqual([400, 500])
    const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number) => [...data.subarray((y * width + x) * info.channels, (y * width + x) * info.channels + 3)]
    at(200, 300).forEach((value, index) => expect(Math.abs(value - [0x20, 0x50, 0xc0][index])).toBeLessThan(6))
    expect(at(20, 20)[0]).toBeGreaterThan(40)
  }
})

describe('askedEdit', () => {
  const all = ['sudut', 'elemen', 'latar'] as const
  it('hears a change of the photo in a picture note, in both languages', () => {
    expect(askedEdit('Gelas kopi dari atas di meja', all)).toBe('sudut')
    expect(askedEdit('Coffee from above', all)).toBe('sudut')
    expect(askedEdit('Kopi, tambahkan es batu', all)).toBe('elemen')
    expect(askedEdit('Ganti latar jadi kayu', all)).toBe('latar')
  })
  it('stays quiet for an ordinary note, and for a group that is off', () => {
    for (const says of ['Barista menuang susu ke gelas', 'Tambahkan teks promo di atas foto', 'Kopi susu di meja kayu', '']) expect(askedEdit(says, all)).toBeNull()
    expect(askedEdit('Gelas kopi dari atas', ['latar'])).toBeNull()
  })
  it('takes unknown words as the owner’s own', () => expect([editAllowed('elemen:emas', ['elemen']), editAllowed('elemen:es', ['elemen'])]).toEqual([false, true]))
})

describe('the names of the changes', () => {
  it.each(Object.entries({ id, en }))('has a button and a tag for every change in %s', (_, texts) => {
    const options: Record<string, Record<string, { label: string; tag: string }>> = texts.slidePhotos.edit.options
    for (const code of PHOTO_EDIT_GROUPS.flatMap(editCodes)) {
      const [group, change] = code.split(':')
      expect(options[group][change], code).toEqual({ label: expect.stringMatching(/\S/), tag: expect.stringMatching(/\S/) })
    }
  })
})
