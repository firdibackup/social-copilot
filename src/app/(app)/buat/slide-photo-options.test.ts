import { describe, expect, it } from 'vitest'
import { TEMPLATE_SETS } from '@/content/templates'
import type { Asset } from '@/lib/assets'
import type { ScriptSlide } from '@/lib/script-options'
import { findPhotos, libraryGroups, photoName, photoPlaces, settlePhotos, withShownPhotos } from './slide-photo-options'

const asset = (id: string, title: string | null, tags: string[], over: Partial<Asset> = {}) => ({
  id, url: '', width: 1, height: 1, tags, isActive: true, origin: 'upload', groupId: title, ...(title && { group: { title, category: 'product' } }), ...over,
}) as Asset
const library = [asset('kopi', 'Es Kopi Susu', ['gelas']), asset('roti', null, ['roti bakar']), asset('logo', 'Logo', ['kopi'], { group: { title: 'Logo', category: 'logo' } }),
  asset('jeda', 'Kopi Tubruk', ['kopi'], { isActive: false }), asset('ai', 'Slide lama', ['kopi'], { origin: 'ai' })]
const slide = (title: string, over: Partial<ScriptSlide> = {}): ScriptSlide => ({ label: '', title, body: '', ...over })

describe('foto slide di kartu', () => {
  it('hanya memilih sendiri dari foto yang juga dipakai server', () => {
    expect(libraryGroups(library).flatMap((group) => group.photos.map((photo) => photo.id))).toEqual(['kopi'])
  })
  it('memberi setiap slide keadaan foto dan membiarkan yang sudah punya', () => {
    const own = slide('Roti', { photos: { by: 'owner', list: [] } })
    const shown = withShownPhotos([slide('Segar di siang hari', { visual: 'Segelas es kopi susu' }), own], libraryGroups(library), 'Es kopi susu')
    expect(shown[0].photos).toEqual({ by: 'auto', list: [{ id: 'kopi', use: 'original' }] })
    expect(shown[1]).toBe(own)
  })
  it('mengirim persis yang terlihat, tanpa foto yang terhapus', () => {
    const sent = settlePhotos([slide('a', { photos: { by: 'auto', list: [{ id: 'kopi', use: 'original' }, { id: 'hilang', use: 'original' }] } })], (id) => id === 'kopi')
    expect(sent[0].photos).toEqual({ by: 'owner', list: [{ id: 'kopi', use: 'original' }] })
  })
  it('mencari di nama kelompok dan tag', () => {
    expect(findPhotos(library, 'KOPI susu', null).map((found) => photoName(found))).toEqual(['Es Kopi Susu'])
    expect(findPhotos(library, 'bakar', null).map((found) => photoName(found))).toEqual(['roti bakar'])
    expect(findPhotos(library, 'teh', null)).toEqual([])
    expect(findPhotos(library, '', 'ai').map((found) => found.id)).toEqual(['ai'])
    // A finished slide is not one of the owner's photos.
    expect(findPhotos(library, '', null).map((found) => found.id)).not.toContain('ai')
  })
  it('membedakan foto-foto dari satu kelompok dengan tagnya', () => {
    const menu = [asset('a', 'Kopi', ['kopi', 'es kopi susu']), asset('b', 'Kopi', ['seduh manual']), asset('c', 'Kopi', []), asset('d', 'Roti', ['roti bakar'])]
    expect(menu.map((item) => photoName(item, libraryGroups(menu)))).toEqual(['Kopi, es kopi susu', 'Kopi, seduh manual', 'Kopi', 'Roti'])
  })
  it('menghitung tempat foto per slide untuk tiap template, slide kosong dilewati', () => {
    const slides = [slide('Satu', { body: 'x' }), slide(''), slide('Dua', { body: 'y' }), slide('Tiga', { body: 'z' })]
    for (const set of TEMPLATE_SETS) {
      const places = photoPlaces(slides, set)
      expect(places).toHaveLength(4)
      expect(places[1]).toBeUndefined()
      expect(places.filter((count) => typeof count === 'number')).toHaveLength(3)
    }
  })
})
