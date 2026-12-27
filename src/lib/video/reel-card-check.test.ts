import { describe, expect, it } from 'vitest'
import { cardFor, halfChanges, parseCard, strangeAmounts, strangeNames, strangeOnCard } from './reel-card-check'

const story = {
  title: 'Tarif ojek online berubah', summary: 'Aturan baru berlaku 1 Januari.', date: '27 Desember 2026', source: 'Berita Uji',
  article: 'Menteri Rini Astuti menyebut tarif di Jakarta turun dari Rp12.100 menjadi Rp11.400. Di Bali naik 2,5 persen. Biayanya 3,5 sampai 4 juta rupiah untuk dua belas kota.',
}

describe('the cards of a reel', () => {
  it('reads the five kinds, and nothing that would not fit or says nothing', () => {
    expect(parseCard({ jenis: 'angka', nilai: '2,5%', keterangan: 'Kenaikan di Bali' })).toEqual({ kind: 'angka', value: '2,5%', label: 'Kenaikan di Bali' })
    // The arrow follows the numbers, whatever the writer says.
    expect(parseCard({ jenis: 'perbandingan', baris: [{ label: 'Jakarta', dari: 'Rp12.100', jadi: 'Rp11.400', arah: 'naik' }] })).toEqual({ kind: 'perbandingan', rows: [{ label: 'Jakarta', from: 'Rp12.100', to: 'Rp11.400', direction: 'turun' }] })
    expect(parseCard({ jenis: 'daftar', judul: 'Caranya', butir: ['Buka situsnya', 'Isi NIK'] })).toEqual({ kind: 'daftar', title: 'Caranya', items: ['Buka situsnya', 'Isi NIK'] })
    expect(parseCard({ jenis: 'kalimat', teks: 'Naik 2,5% di Bali', sorot: 'tidak ada' })).toEqual({ kind: 'kalimat', text: 'Naik 2,5% di Bali', accent: '2,5%' })
    for (const bad of [null, {}, { jenis: 'angka', nilai: 'banyak', keterangan: 'x' }, { jenis: 'daftar', judul: 'Satu', butir: ['saja'] }, { jenis: 'nama', nama: 'x'.repeat(40), keterangan: 'y' }]) expect(parseCard(bad)).toBeNull()
  })

  it('finds every number and name the news does not have, by value and not by its digits', () => {
    expect(strangeAmounts('Rp 12100, 2.5%, 3,5 juta, 12 kota', story)).toEqual([])
    expect(strangeAmounts('121 ribu, 25%, 2,5 juta', story)).toEqual(['121 ribu', '25%', '2,5 juta'])
    expect(strangeNames('Menurut Rini Astuti di Jakarta', story)).toEqual([])
    expect(strangeNames('Menurut Budi di Surabaya', story)).toEqual(['Budi', 'Surabaya'])
    expect(strangeOnCard({ kind: 'nama', name: 'Budi', note: 'Menteri' }, story)).toEqual(['Budi'])
    expect(strangeOnCard({ kind: 'daftar', title: '3 langkah', items: ['a', 'b', 'c'] }, story)).toEqual([])
  })

  it('wants to know where a changed number came from', () => {
    expect(halfChanges('Di Jakarta tarifnya jadi Rp11.400.', story)).toEqual(['tulis "dari Rp12.100 jadi Rp11.400"'])
    expect(halfChanges('Di Jakarta turun dari Rp12.100 jadi Rp11.400.', story)).toEqual([])
    expect(halfChanges('Berlaku di dua belas kota.', story)).toEqual([])
  })

  it('always has a card for a scene, of another kind than the one next to it', () => {
    const scene = { voice: 'Aturan baru berlaku 1 Januari di Jakarta.', onScreen: 'Berlaku 1 Januari', card: { kind: 'angka' as const, value: '2,5%', label: 'Bali' } }
    expect(cardFor(scene, [null]).kind).toBe('angka')
    expect(cardFor(scene, [scene.card])).toMatchObject({ kind: 'kalimat', text: 'Berlaku 1 Januari' })
    expect(cardFor({ ...scene, card: undefined }, [{ kind: 'kalimat', text: 'x', accent: 'x' }]).kind).toBe('nama')
  })
})
