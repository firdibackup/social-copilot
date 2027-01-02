import { describe, expect, it } from 'vitest'
import { ideaRequest } from './idea-request'

// Typed the way owners type, slips included (Writing Partner's list of 2 Jan 2027, and some of our own).
const IDEAS = [
  'cari 10 ide konten',
  'berikan ide 10 konten',
  'kasih ide postingan dong',
  'cri ide konten kopi senja',
  'bantuin cari ide konten buat minggu ini',
  'ada ide gak buat konten kopi?',
  'kasi aku 5 ide posting buat besok',
  'bikinin ide2 konten dong',
  'ide konten apa ya yg bagus buat cafe',
  'bingung mau posting apa hari ini',
  'apa yg lagi tren di ig skrg',
  'rekomendasi topik konten buat cafe',
  'brainstorm konten ramadan',
  'susunin content pillar kopi senja',
  'minta 7 ide konten buat seminggu',
  'idee postingan promo akhir bln dong',
  'tolong cariin ide konten yg lagi viral',
  'lihat konten saya yg paling ramai terus kasih ide baru',
  '10 ide konten',
  'kasih tau ide konten dong',
  'mau bikin konten apa ya hari ini',
  'tolong riset tren konten minggu ini',
  'carikan topik yang lagi rame',
  'kasih ide dong',
  'Tolong buatkan 5 ide konten untuk cafe',
  '10 ide konten untuk cafe',
  '5 ide konten yang bikin toko ramai',
  '7 ide caption jualan kopi',
  '10 content ideas for a cafe',
  'halo mimo, aku butuh ide konten minggu ini',
  'give me 10 content ideas',
  'any post ideas for my cafe?',
  'I need ideas for my next posts',
  'what should I post today?',
  // Let through in the QA of 2 Jan 2027
  'minta rekomendasi konten buat warung kopi',
  'carikan aku ide buat jualan minggu ini',
  'apa ya yang bagus diposting?',
  'cari ide buat jualan',
  'ide konten buat warung kopi',
  'content ideas for a cafe',
  'saran postingan dong',
  'konten apa yang cocok buat cafe',
  'give me ideas for my shop',
]
const COMPETITORS = [
  'riset kompetitor saya',
  'riset akun @kopikenangan',
  'pelajari akun kompetitor sebelah',
  'analisa saingan saya dong',
  'tolong cek ig saingan',
  'cari tau kompetitor saya',
  'research my competitors',
]
const TOPICS = [
  '10 ide menu sarapan',
  '5 ide kado ulang tahun',
  'cara riset pasar untuk pemula',
  'ide jualan modal kecil',
  'rekomendasi kopi untuk pemula',
  'tips konten yang bagus untuk UMKM',
  'rekomendasi 5 tempat ngopi di Jogja',
  'apa itu cold brew',
  'apa yang membuat kopi pahit',
  '3 cara seduh kopi dirumah',
  '5 kesalahan saat nyeduh kopi',
  'menu baru kopi senja, kopi gula aren',
  'promo bli 2 gratis 1 sampe minggu ini',
  'perbedaan robusta dan arabika',
  '7 ide hampers lebaran',
  '3 ide dekorasi meja kasir cafe kecil',
  '5 ide hadiah buat pelanggan setia',
  '10 ide minuman segar buat siang hari',
  'cara cari ide konten buat pemula',
  'tips 10 ide konten untuk cafe',
  'kenapa 10 ide konten lebih baik dari 1',
  'tips riset kompetitor untuk warung kopi',
  'riset pasar sebelum buka cafe',
  'kenapa kopi arabika lebih mahal',
  'resep es kopi susu ala kopi senja',
  'jam buka kopi senja pas libur tahun baru',
  'tren kopi 2027',
  '5 ide usaha rumahan modal kecil',
  'hari kopi internasional, kopi senja bagi bagi kopi gratis',
  'cari ide konten itu susah? Ini 5 caranya',
  'Stop cari ide konten dari nol',
  'Kehabisan ide konten? Coba 5 cara ini',
  'buatkan carousel 10 ide konten untuk cafe',
  'riset kompetitor sebelum buka cafe',
  'kasih ide menu sarapan dong',
  'apa yang lagi tren di dunia kopi',
  'buatkan konten tentang barista',
  'punya ide konten tapi tidak sempat bikin',
  'ide konten bukan masalah utama jualanmu',
  'cari inspirasi ruang tamu minimalis',
  'cek kompetitor atau cek harga? mana duluan',
  'mau posting tapi takut jelek',
  'Cari kopi susu? Ke Kopi Senja aja',
  'bikin post promo beli 2 gratis 1',
  '10 breakfast menu ideas',
  '5 birthday gift ideas',
  'how to do market research for beginners',
  'how to find content ideas',
  '',
]

describe('ideaRequest', () => {
  it.each(IDEAS)('offers Mimo Chat for ideas: %s', (text) => expect(ideaRequest(text)).toBe('ideas'))
  it.each(COMPETITORS)('offers Mimo Chat for a look at others: %s', (text) => expect(ideaRequest(text)).toBe('competitors'))
  it.each(TOPICS)('lets a topic through: %s', (text) => expect(ideaRequest(text)).toBeNull())

  it('reads capitals, punctuation and spaces as the same words', () => {
    expect(ideaRequest('  CARI 10 Ide   Konten!! ')).toBe('ideas')
  })

  it('never stops a pasted script or a long brief', () => {
    expect(ideaRequest('cari ide konten\nSlide 1 — Cover\nKopi pagi')).toBeNull()
    expect(ideaRequest(`cari ide konten ${'kopi '.repeat(40)}`)).toBeNull()
  })
})
