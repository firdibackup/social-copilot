import { describe, expect, it } from 'vitest'
import type { Asset } from '@/lib/assets'
import { calledPhotos, photoCallAt, slideCalled } from './photo-call'
import { libraryGroups } from './slide-photo-options'

const at = (text: string) => photoCallAt(text, text.length)
const asset = (id: string, title: string, tags: string[], origin = 'upload') =>
  ({ id, tags, origin, isActive: true, groupId: title, group: { title, category: 'product' } }) as unknown as Asset

describe('calling a photo with @', () => {
  it('starts at the beginning of a line or after a space, and nowhere else', () => {
    expect(at('@')).toEqual({ start: 0, query: '' })
    expect(at('pakai @es kopi')).toEqual({ start: 6, query: 'es kopi' })
    expect(at('baris satu\n@gel')).toEqual({ start: 11, query: 'gel' })
    expect(at('halo@contoh.test')).toBeNull()
    expect(at('@ lalu')).toBeNull()
    expect(at('@kopi\nbaris lain')).toBeNull()
  })

  it('reads only up to the cursor', () => {
    expect(photoCallAt('@gel di meja', 4)).toEqual({ start: 0, query: 'gel' })
  })

  it('puts the photo that fits the slide first and leaves finished slides out', () => {
    const library = [asset('hitam', 'Kopi hitam', ['cangkir']), asset('susu', 'Es kopi susu', ['gelas', 'es']), asset('jadi', 'Es kopi susu', ['gelas'], 'ai')]
    const slide = { label: '', title: 'Es kopi susu dalam gelas', body: '' }
    expect(calledPhotos(slide, library, libraryGroups(library), '')).toMatchObject({ best: 'susu', photos: [{ id: 'susu' }, { id: 'hitam' }] })
    expect(calledPhotos(slide, library, libraryGroups(library), 'cang').photos.map((photo) => photo.id)).toEqual(['hitam'])
  })

  it('takes the slide a message names, else the touched one, else the first', () => {
    expect(slideCalled('ganti foto slide 3 pakai @', 0, 5)).toBe(2)
    expect(slideCalled('slide 9 pakai @', 1, 5)).toBe(1)
    expect(slideCalled('pakai @', null, 5)).toBe(0)
  })
})
