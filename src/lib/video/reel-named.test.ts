import { describe, expect, it } from 'vitest'
import { forgedIn } from './reel-drawings'
import { otherOccasion, placesIn, readNamed, saysName, showsProduct, standsFor } from './reel-named'

describe('named things', () => {
  it('finds a name as whole words, whatever its accents and capitals', () => {
    expect(saysName('Pasar Ikan TENGGIRI, Jakarta', { names: ['ikan tenggiri'] })).toBe(true)
    expect(saysName('Café Noir', { names: ['cafe noir'] })).toBe(true)
    expect(saysName('subtitles', { names: ['BTS'] })).toBe(false)
  })

  it('never takes one kind for another, and another event only as a general one', () => {
    const fish = { names: ['tenggiri'], kind: 'jenis' as const }
    const concert = { names: ['BTS'], kind: 'acara' as const }
    expect([standsFor(null, ''), standsFor(fish, 'Tenggiri papan'), standsFor(fish, 'Ikan kembung')]).toEqual(['exact', 'exact', 'no'])
    expect([standsFor(concert, 'Army di konser BTS'), standsFor(concert, 'Football match')]).toEqual(['exact', 'general'])
  })

  it('reads what the director names and leaves out half answers', () => {
    expect(readNamed({ nama: ['tenggiri', '', 'x'], jenis: 'jenis' })).toEqual({ names: ['tenggiri'], kind: 'jenis' })
    expect([readNamed(null), readNamed({ nama: 'mural', jenis: 'lain' }), readNamed({ nama: [], jenis: 'karya' })]).toEqual([null, null, null])
  })

  it('never draws a work, nor the real event or place of the news', () => {
    expect(forgedIn({ subject: 'colourful mural', picture: 'On a village wall.' })).toEqual(['mural'])
    expect(forgedIn({ subject: 'stadium', picture: 'Gelora Bung Karno at dusk.' }, { names: ['Gelora Bung Karno'], kind: 'tempat' })).toEqual(['Gelora Bung Karno'])
    expect(forgedIn({ subject: 'tenggiri fillet', picture: 'On ice.' }, { names: ['tenggiri'], kind: 'jenis' })).toEqual([])
  })
})

describe('showsProduct', () => {
  it('wants every word of the name, however its number is spaced', () => {
    expect(showsProduct('Honda CT 125 Hunter Cub.jpg', 'Honda CT125')).toBe(true)
    expect(showsProduct('Honda CT110 trail bike', 'Honda CT125')).toBe(false)
    expect(showsProduct('Yamaha PG-1', 'Honda CT125')).toBe(false)
    expect(showsProduct('Balenciaga bag', 'Balenciaga Le City')).toBe(false)
  })
})

describe('otherOccasion', () => {
  const match = 'Stadion_Utama_Gelora_Bung_Karno,_5_Oktober_2026.jpg Stadion saat final FIFA ASEAN Cup 2026'
  it('keeps a match out of the news of a concert, in the same stadium (QA, 28 Dec 2026)', () => {
    expect(otherOccasion(match, 'BTS menggelar konser di Stadion Utama GBK.')).toBe(true)
    expect(otherOccasion(match, 'Timnas bertanding di Stadion Utama GBK.')).toBe(false)
    expect(otherOccasion('Konser BTS di Seoul', 'Timnas bertanding di GBK.')).toBe(true)
  })
  it('leaves ordinary photos alone', () => {
    expect(['Gelora Bung Karno Stadium at night', 'A cup of coffee', 'Basket of fruit', 'Pasar malam'].filter((title) => otherOccasion(title, 'Harga kopi naik.'))).toEqual([])
  })
})

describe('placesIn', () => {
  it('reads the places the news happens in', () => {
    expect(placesIn('Kebakaran di Pabrik Teh Hitam Kaligua, Brebes, Jawa Tengah. Pada Senin di Indonesia, warga di Pasar minum teh. Harga di pasar naik.'))
      .toEqual(['Kaligua', 'Brebes', 'Jawa Tengah'])
  })
})
