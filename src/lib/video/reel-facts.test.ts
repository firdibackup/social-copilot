import { describe, expect, it } from 'vitest'
import { claimedAmounts, halfChanges, hiddenChanges, isSilence, namesOwner, strangeAmounts, strangeNames, unknownNumbers } from './reel-facts'

const story = {
  title: 'Tarif ojek online berubah', summary: 'Aturan baru berlaku 1 Januari.', date: '27 Desember 2026', source: 'Berita Uji',
  article: 'Menteri Rini Astuti menyebut tarif di Jakarta turun dari Rp12.100 menjadi Rp11.400. Di Bali naik 2,5 persen. Biayanya 3,5 sampai 4 juta rupiah untuk dua belas kota.',
}

describe('a script held against its story', () => {
  it('finds every number and name the news does not have, by value and not by its digits', () => {
    expect(strangeAmounts('Rp 12100, 2.5%, 3,5 juta, 12 kota', story)).toEqual([])
    expect(strangeAmounts('121 ribu, 25%, 2,5 juta', story)).toEqual(['121 ribu', '25%', '2,5 juta'])
    expect(strangeNames('Menurut Rini Astuti di Jakarta', story)).toEqual([])
    expect(strangeNames('Menurut Budi di Surabaya', story)).toEqual(['Budi', 'Surabaya'])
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

  it('tells a claim from a fact', () => {
    const news = { ...story, source: 'detikTravel', article: 'Data SiteMinder menyebut tarif hotel turun 8 persen. Pajak hotel tetap 10 persen. Menurut survei LSI, 62,5 persen warga setuju.' }
    expect(claimedAmounts('Tarifnya turun 8 persen, pajaknya 10 persen', news)).toEqual(['8 persen'])
    expect(namesOwner('Menurut detikTravel, tarifnya turun 8 persen', 'SiteMinder', news)).toBe(false)
    expect(namesOwner('Menurut detikTravel, tarifnya turun 8 persen', undefined, news)).toBe(false)
    expect(namesOwner('Data SiteMinder bilang turun 8 persen', 'SiteMinder', news)).toBe(true)
  })

  it('finds numbers the story never gives, and talk about what it leaves out', () => {
    expect(unknownNumbers('Tarifnya Rp12.100, naik 99 persen di 3 kota', story)).toEqual(['99'])
    expect(isSilence('Beritanya belum menyebut harganya.', story)).toBe(true)
    expect(isSilence('Tarifnya turun di Jakarta.', story)).toBe(false)
  })
})
