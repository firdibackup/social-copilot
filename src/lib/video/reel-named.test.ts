import { describe, expect, it } from 'vitest'
import { forgedIn } from './reel-drawings'
import { readNamed, saysName, standsFor } from './reel-named'

describe('named things', () => {
  it('finds a name as whole words, whatever its accents and capitals', () => {
    expect(saysName('Pasar Ikan TENGGIRI, Jakarta', { names: ['ikan tenggiri'] })).toBe(true)
    expect(saysName('Café Noir', { names: ['cafe noir'] })).toBe(true)
    expect(saysName('subtitles', { names: ['BTS'] })).toBe(false)
  })

  it('never takes one kind for another, and another event only under words that do not name it', () => {
    const fish = { names: ['tenggiri'], kind: 'jenis' as const }
    const concert = { names: ['BTS'], kind: 'acara' as const }
    expect([standsFor(null, '', ''), standsFor(fish, 'Tenggiri papan', ''), standsFor(fish, 'Ikan kembung', '')]).toEqual(['exact', 'exact', 'no'])
    expect([standsFor(concert, 'Army di konser BTS', 'Konser BTS'), standsFor(concert, 'Football match', 'Hotel penuh'), standsFor(concert, 'Football match', 'Konser BTS')]).toEqual(['exact', 'general', 'no'])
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
