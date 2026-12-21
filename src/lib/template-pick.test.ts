import { describe, expect, it } from 'vitest'
import { TEMPLATE_SETS } from '@/content/templates'
import { FIELD_SETS, ideaShape, newsSource, pickTemplate, SHAPE_SETS, topicField } from './template-pick'

const NEWS = 'Ide ini dari berita detikFood (14 Des 2026): "Indonesia Masuk Top 5". Ringkasan: Indonesia masuk lima besar konsumen kopi Asia.'
const NEWS_FIGURES = 'Ide ini dari berita CNBC Indonesia (14 Des 2026): "Harga beras naik". Ringkasan: Harga beras naik 12% dalam sebulan.'

describe('ideaShape', () => {
  it("reads the idea's wording first, then where it came from", () => {
    expect(ideaShape({ title: '3 cara menjaga rasa es kopi tetap sama' })).toBe('langkah')
    expect(ideaShape({ title: 'Lima kesalahan saat seduh V60' })).toBe('langkah')
    expect(ideaShape({ title: 'Promo gajian: diskon 20% untuk member' })).toBe('promo')
    expect(ideaShape({ title: 'Kata pelanggan', brief: 'Ulasan: “Kopinya pas, tidak terlalu manis untuk pagi hari”' })).toBe('kutipan')
    expect(ideaShape({ title: 'Kopi makin diminati', brief: NEWS })).toBe('berita')
    expect(ideaShape({ title: 'Harga beras naik, ini dampaknya ke warung', brief: NEWS_FIGURES })).toBe('data')
    expect(ideaShape({ title: 'Menu baru minggu ini' })).toBe('langkah')
  })

  it('reads a sales moment by its name: selling, greeting or looking back', () => {
    expect(ideaShape({ title: 'Ucapan hangat untuk ibu', brief: 'Momen jualan: Hari Ibu, 22 Des 2026. Kaitkan dengan produk.' })).toBe('ucapan')
    expect(ideaShape({ title: 'Checkout sekarang', brief: 'Momen jualan: Promo 1.1, 1 Jan 2027. Kaitkan dengan produk.' })).toBe('promo')
    expect(ideaShape({ title: 'Akhir bulan tetap hemat', brief: 'Momen jualan: Gajian Des, 25 Des 2026. Kaitkan dengan produk.' })).toBe('promo')
    expect(ideaShape({ title: 'Setahun bersama pelanggan', brief: 'Momen jualan: Malam Tahun Baru, 31 Des 2026.' })).toBe('kilas')
    expect(ideaShape({ title: 'Merry Christmas', brief: 'Sales moment: Christmas, 25 Dec 2026.' })).toBe('ucapan')
  })
})

describe('pickTemplate', () => {
  it("names a real set for every shape, and the second when the first was just used", () => {
    const slugs = new Set(TEMPLATE_SETS.map((set) => set.slug))
    for (const sets of [...Object.values(SHAPE_SETS), ...Object.values(FIELD_SETS).flatMap((field) => Object.values(field))]) for (const slug of sets) expect(slugs.has(slug), slug).toBe(true)
    expect(pickTemplate({ title: 'Kopi makin diminati', brief: NEWS })).toBe('kabar-terkini')
    expect(pickTemplate({ title: 'Kopi makin diminati', brief: NEWS, lastSlug: 'kabar-terkini' })).toBe('sorot-malam')
    expect(pickTemplate({ title: '3 cara menjaga rasa', lastSlug: 'kabar-terkini' })).toBe('daftar-rapi')
  })
})

describe('newsSource', () => {
  it('names the outlet of a news brief only', () => {
    expect(newsSource(NEWS)).toBe('detikFood')
    expect(newsSource('This idea comes from a CNN Indonesia story (14 Dec 2026): "x". Summary: y')).toBe('CNN Indonesia')
    expect(newsSource('Momen jualan: Hari Ibu, 22 Des 2026.')).toBeNull()
    expect(newsSource('')).toBeNull()
  })
})

describe('topicField', () => {
  it('reads sports wording, Indonesian and English, and nothing else', () => {
    expect(topicField('Jadwal turnamen futsal antarkampus')).toBe('olahraga')
    expect(topicField('Persikota naik ke posisi dua Liga Kota')).toBe('olahraga')
    expect(topicField('5 workout moves for beginners')).toBe('olahraga')
    expect(topicField('3 cara seduh kopi di rumah')).toBeNull()
    expect(topicField('Klub buku bulan ini membaca novel baru')).toBeNull()
    expect(pickTemplate({ title: '3 cara pemanasan sebelum lari pagi' })).toBe('gym-baja')
  })
})
