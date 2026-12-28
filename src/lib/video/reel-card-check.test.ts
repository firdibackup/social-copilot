import { describe, expect, it } from 'vitest'
import { cardFor, claimedAmounts, exactOnCard, halfChanges, hiddenChanges, namesOwner, noChangeOnCard, ownedCard, parseCard, partsOf, strangeAmounts, strangeNames, strangeOnCard, unsaidOnCard } from './reel-card-check'
import type { ReelCard } from './reel-cards'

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

  it('compares like with like, and keeps the news\'s own doubt about a number', () => {
    expect(parseCard({ jenis: 'perbandingan', baris: [{ label: 'Laporan', dari: '17.39 WIB', jadi: '400 lebih' }] })).toBeNull()
    const news = { ...story, article: 'Transaksinya dulu 10 sehari, sekarang lebih dari 100 sehari. Ada sekitar 120 meteor, dan 63 robot.' }
    const row = (to: string) => ({ kind: 'perbandingan' as const, rows: [{ label: 'Transaksi', from: '10', to, direction: 'naik' as const }] })
    expect(exactOnCard(row('100'), news)).toEqual(['lebih dari 100'])
    expect(exactOnCard(row('100+'), news)).toEqual([])
    expect(exactOnCard({ kind: 'angka', value: '120 meteor', label: 'sekitar 120 meteor per jam' }, news)).toEqual([])
    expect(exactOnCard({ kind: 'angka', value: '63 robot', label: 'buatannya' }, news)).toEqual([])
    expect(noChangeOnCard(row('100+'), news)).toBe(false)
    expect(noChangeOnCard({ kind: 'perbandingan', rows: [{ label: 'Riasan', from: 'Rp35 ribu', to: 'Rp70 ribu', direction: 'naik' }] }, { ...story, article: 'Riasan simpel Rp35 ribu, bentuk bintang Rp70 ribu.' })).toBe(true)
    expect(halfChanges('Laporannya naik jadi lebih dari 400.', story)).toEqual(['"lebih dari 400" tanpa nilai awalnya'])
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

  it('never lets one group\'s fare pass for everybody\'s', () => {
    const fares = { ...story, article: 'Untuk 5 kilometer, ongkosnya turun dari Rp12.100 menjadi Rp11.400. Untuk 10 kilometer, ongkosnya naik dari Rp23.000 menjadi Rp26.000.\n\nPotongan aplikator turun dari 20 persen menjadi 8 persen.' }
    expect(hiddenChanges('Tarif penumpang turun Rp12.100 Rp11.400', fares)).toEqual(['dari Rp23.000 jadi Rp26.000'])
    expect(hiddenChanges('Jarak dekat turun Rp12.100 Rp11.400', fares)).toEqual([])
    expect(hiddenChanges('Tarif Rp12.100 Rp11.400 lalu Rp23.000 Rp26.000', fares)).toEqual([])
    expect(hiddenChanges('Potongan 20 persen jadi 8 persen', fares)).toEqual([])
  })

  it('tells a claim from a fact, and puts its owner on every kind of card', () => {
    const news = { ...story, source: 'detikTravel', article: 'Data SiteMinder menyebut tarif hotel turun 8 persen. Pajak hotel tetap 10 persen. Menurut survei LSI, 62,5 persen warga setuju.' }
    expect(claimedAmounts('Tarifnya turun 8 persen, pajaknya 10 persen', news)).toEqual(['8 persen'])
    expect(namesOwner('Menurut detikTravel, tarifnya turun 8 persen', 'SiteMinder', news)).toBe(false)
    expect(namesOwner('Menurut detikTravel, tarifnya turun 8 persen', undefined, news)).toBe(false)
    expect(namesOwner('Data SiteMinder bilang turun 8 persen', 'SiteMinder', news)).toBe(true)
    for (const card of [{ kind: 'angka', value: '8 persen', label: 'penurunan tarif' }, { kind: 'kalimat', text: 'Tarif turun 8 persen', accent: '8 persen' }, { kind: 'perbandingan', rows: [{ label: 'Tarif', from: '1', to: '2', direction: 'naik' }] }] satisfies ReelCard[]) {
      expect(partsOf(ownedCard(card, 'SiteMinder', 'id')!).join(' ')).toContain('menurut SiteMinder')
    }
    expect(ownedCard({ kind: 'daftar', title: 'Tiga puluh huruf untuk judulnya', items: ['a', 'b'] }, 'Asosiasi Hotel Indonesia', 'id')).toBeNull()
  })

  it('finds a big number the scene itself does not say', () => {
    const line = { voice: 'Harganya naik Rp2.000 dalam beberapa pekan.', onScreen: 'Naik Rp2.000' }
    expect(unsaidOnCard({ kind: 'angka', value: 'Rp40.000', label: 'nasi rames kepala kakap' }, line)).toEqual(['40.000'])
    expect(unsaidOnCard({ kind: 'angka', value: '2 ribu', label: 'kenaikannya' }, line)).toEqual([])
    expect(unsaidOnCard({ kind: 'daftar', title: 'Harga', items: ['Rames Rp40.000', 'Limpa Rp22.000'] }, line)).toEqual([])
    expect(unsaidOnCard({ kind: 'perbandingan', rows: [{ label: 'Tarif', from: 'Rp12.100', to: 'Rp11.400', direction: 'turun' }] }, { voice: 'Tarifnya turun dari Rp12.100 jadi Rp11.400.', onScreen: '' })).toEqual([])
  })

  it('always has a card for a scene, of another kind than the one next to it', () => {
    const scene = { voice: 'Aturan baru berlaku 1 Januari di Jakarta.', onScreen: 'Berlaku 1 Januari', card: { kind: 'angka' as const, value: '2,5%', label: 'Bali' } }
    expect(cardFor(scene, [null]).kind).toBe('angka')
    expect(cardFor(scene, [scene.card])).toMatchObject({ kind: 'kalimat', text: 'Berlaku 1 Januari' })
    expect(cardFor({ ...scene, card: undefined }, [{ kind: 'kalimat', text: 'x', accent: 'x' }]).kind).toBe('nama')
  })
})
