// Dibuat oleh impor set 3 dari Shared/carousely/desain/template-set-3 (Design Agent, 21 Des 2026). Jangan diedit tangan: jalankan ulang impornya.
import type { DesignDoc } from '@/lib/design-doc'
import beritaBola from './berita-bola.json'
import arenaLime from './arena-lime.json'
import klubBara from './klub-bara.json'
import lariPagi from './lari-pagi.json'
import gymBaja from './gym-baja.json'
import lagaEsport from './laga-esport.json'
import profilJuara from './profil-juara.json'
import kabarKilat from './kabar-kilat.json'
import koranPagi from './koran-pagi.json'
import sorotNavy from './sorot-navy.json'
import dataBicara from './data-bicara.json'
import kabarKota from './kabar-kota.json'
import teknoRilis from './tekno-rilis.json'
import pasarHariIni from './pasar-hari-ini.json'
import lensaJelajah from './lensa-jelajah.json'

/** AI-made demo photos of set 3 (fictional people, no logos or text), JPEG in public/templates/demo. */
export const SET_3_PHOTOS = ["berita-bola-stadion", "berita-bola-latihan-band", "berita-bola-bola-band", "berita-bola-tribun", "berita-bola-kerucut", "arena-lime-sampul", "arena-lime-raket", "arena-lime-pelatih", "arena-lime-bola", "arena-lime-latihan-pasangan", "arena-lime-bola-tanah", "klub-bara-pelatih", "klub-bara-latihan", "klub-bara-turnamen", "klub-bara-gedung-band", "klub-bara-bola-band", "klub-bara-pemain-sore", "lari-pagi-pelari", "lari-pagi-sepatu", "lari-pagi-kaki", "gym-baja-angkat", "gym-baja-dumbel", "gym-baja-beban-dekat", "gym-baja-dumbel-dekat", "laga-esport-panggung", "laga-esport-setup", "laga-esport-pemain-meja", "laga-esport-mouse-dekat", "profil-juara-atlet", "profil-juara-pelari-potret", "profil-juara-atlet-dekat", "kabar-kilat-mikrofon", "kabar-kilat-kota", "kabar-kilat-jalan-basah", "kabar-kilat-mik-dekat", "koran-pagi-kota-band", "koran-pagi-gedung-band", "koran-pagi-plaza", "koran-pagi-rangka", "sorot-navy-sorot", "sorot-navy-panggung", "sorot-navy-podcast", "kabar-kota-jalan", "kabar-kota-pasar-band", "kabar-kota-jalan-motor", "kabar-kota-sayur", "tekno-rilis-perangkat", "tekno-rilis-tangan-ponsel", "tekno-rilis-kerja-laptop", "pasar-hari-ini-meja", "pasar-hari-ini-layar-grafik", "pasar-hari-ini-meja-bawah", "lensa-jelajah-pejalan", "lensa-jelajah-pantai-band", "lensa-jelajah-sawah-band", "lensa-jelajah-bukit-strip", "lensa-jelajah-vila-bukit-band"] as const

/** Set 3: sports, news and other lines of business. */
export const SET_3 = [
  { slug: 'berita-bola', kinds: ["olahraga", "berita"], field: {"id": "Sepak bola", "en": "Football"}, doc: beritaBola as DesignDoc,
    photos: {"3ca857c6-1450-4f33-8a7a-1fa7b579883b": "berita-bola-stadion", "f456b7ce-8d00-4528-bd6a-2193fb9019e3": "berita-bola-latihan-band", "c70880bb-2bdd-42a8-a566-4d2c4e6f207c": "berita-bola-bola-band"},
    fit: {"3": "\\n|\\b(poin|fakta|catatan|hal penting|tiga hal|daftar|points?|facts?|takeaways?|things to know|key notes?)\\b"},
    spare: ["berita-bola-tribun", "berita-bola-kerucut"],
    name: {"id": "Berita bola", "en": "Football news"},
    description: {"id": "Hijau stadion dan kuning dengan foto penuh. Untuk kabar laga, tim, jadwal, dan transfer.", "en": "Stadium green and yellow with full photos. For match reports, team news, fixtures and transfers."} },
  { slug: 'arena-lime', kinds: ["olahraga", "promo"], field: {"id": "Olahraga", "en": "Sports"}, doc: arenaLime as DesignDoc,
    photos: {"6115c743-33b6-4227-9062-0db08beaf35e": "arena-lime-sampul", "a18c337a-5913-46e8-96da-94fb303cee9b": "arena-lime-raket", "7eaf9321-ea07-47de-bafa-23974504a3e7": "arena-lime-pelatih", "47663885-7397-42d4-9344-1fba0c130c03": "arena-lime-bola", "d7739881-5144-410c-a619-cbd5080d0342": "arena-lime-latihan-pasangan"},
    spare: ["arena-lime-bola-tanah"],
    name: {"id": "Arena lime", "en": "Lime arena"},
    description: {"id": "Biru lapangan dengan judul lime tebal dan kartu harga. Untuk kamp, kelas, dan acara olahraga.", "en": "Court blue with bold lime headlines and price cards. For sports camps, classes and events."} },
  { slug: 'klub-bara', kinds: ["olahraga", "promo", "cerita"], field: {"id": "Olahraga", "en": "Sports"}, doc: klubBara as DesignDoc,
    photos: {"650921b0-8c1f-48a9-88e6-8c36869ea92b": "klub-bara-pelatih", "593ba719-c8eb-4d6b-8780-b181aaab0887": "klub-bara-latihan", "adaec8db-8340-4baa-b4da-5db81b7c02ef": "klub-bara-turnamen", "a2e28215-27e7-454e-a004-82a8b9646b64": "klub-bara-gedung-band", "35fc4a2e-ded9-4f95-b961-551257c08f10": "klub-bara-bola-band"},
    spare: ["klub-bara-pemain-sore"],
    name: {"id": "Klub bara", "en": "Ember club"},
    description: {"id": "Oranye dan arang dengan label kotak. Untuk klub olahraga: pelatih, turnamen, kelas, dan harga.", "en": "Orange and charcoal with boxed labels. For sports clubs: coaches, tournaments, classes and prices."} },
  { slug: 'lari-pagi', kinds: ["olahraga", "promo", "tips"], field: {"id": "Olahraga", "en": "Sports"}, doc: lariPagi as DesignDoc,
    photos: {"3cc43cd1-9545-4313-9a86-e7b2a4371de1": "lari-pagi-pelari", "7d186e19-ce8f-4a41-835e-8f3bc4b9821a": "lari-pagi-sepatu"},
    fit: {"2": "\\n|([^,.\\n]+,){2,}|\\b(tips|langkah|persiapan|cara|bawa|siapkan|checklist|steps?|prepare|bring|how to)\\b", "3": "\\b(rute|jalur lari|lintasan|titik kumpul|titik start|peta|putaran|route|course map|meeting point|start line|laps?)\\b"},
    spare: ["lari-pagi-kaki"],
    name: {"id": "Lari pagi", "en": "Morning run"},
    description: {"id": "Krem dan koral dengan angka jarak besar dan peta rute. Untuk acara lari dan komunitas.", "en": "Cream and coral with a big distance number and route map. For running events and clubs."} },
  { slug: 'gym-baja', kinds: ["olahraga", "tips", "promo"], field: {"id": "Olahraga", "en": "Sports"}, doc: gymBaja as DesignDoc,
    photos: {"2746f786-a487-4367-b0fd-77b891d46b85": "gym-baja-angkat", "80e34d6a-a20c-4c32-b9a6-a761d7513aa0": "gym-baja-dumbel", "324d0187-9251-4b9f-a0be-ca5bd40ba0ae": "gym-baja-beban-dekat"},
    spare: ["gym-baja-dumbel-dekat"],
    name: {"id": "Gym baja", "en": "Steel gym"},
    description: {"id": "Hitam dan merah, tegas. Untuk program latihan, jadwal kelas, dan pelatih pribadi.", "en": "Bold black and red. For training programs, class schedules and personal trainers."} },
  { slug: 'laga-esport', kinds: ["olahraga", "promo", "berita"], field: {"id": "Esport", "en": "Esports"}, doc: lagaEsport as DesignDoc,
    photos: {"9dc8d85a-9d2f-4c53-aad2-11399a174a38": "laga-esport-panggung", "e5f2c521-78e0-43d3-9e46-3df8f49df5ac": "laga-esport-setup"},
    fit: {"2": "\\b(jadwal|tanggal|pukul|wib|schedule|fixtures?|date)\\b|\\d{1,2}\\s*(jan|feb|mar|apr|mei|may|jun|jul|agu|aug|sep|okt|oct|nov|des|dec)", "3": "\\b(format|bagan|bracket|sistem gugur|gugur|knockout|perempat final|babak gugur|quarter-?finals?|elimination)\\b"},
    spare: ["laga-esport-pemain-meja", "laga-esport-mouse-dekat"],
    name: {"id": "Laga esport", "en": "Esports match"},
    description: {"id": "Gelap dengan neon sian dan magenta, bagan pertandingan. Untuk turnamen gim.", "en": "Dark with cyan and magenta neon and a bracket. For gaming tournaments."} },
  { slug: 'profil-juara', kinds: ["olahraga", "cerita", "kutipan"], field: {"id": "Olahraga", "en": "Sports"}, doc: profilJuara as DesignDoc,
    photos: {"f521af81-e3ae-4d64-94fc-6a1c8648bba6": "profil-juara-atlet", "59a839e6-2f2f-468a-b77c-bd8e481f7894": "profil-juara-pelari-potret"},
    fit: {"2": "[\"“”]|\\b(ujar|tutur|katanya|wawancara|said|says|interview)\\b", "3": "\\b(19|20)\\d{2}\\b[^\\n]*\\b(19|20)\\d{2}\\b|\\b(lahir|klub|asal|tinggi badan|posisi|nomor andalan|data diri|prestasi|medali|born|club|hometown|height|position|medals?|achievements?|profile)\\b"},
    spare: ["profil-juara-atlet-dekat"],
    name: {"id": "Profil juara", "en": "Champion profile"},
    description: {"id": "Putih hangat dan emas, foto besar. Untuk profil atlet, pelatih, atau sosok.", "en": "Warm white and gold with a large photo. For athlete, coach or people profiles."} },
  { slug: 'kabar-kilat', kinds: ["media", "berita"], field: {"id": "Berita", "en": "News"}, doc: kabarKilat as DesignDoc,
    photos: {"72d6d55c-fe9c-4b29-b99d-13726d642b43": "kabar-kilat-mikrofon", "02e9c289-1945-4f18-8081-0119edacc662": "kabar-kilat-kota"},
    fit: {"2": "[\"“”]|\\b(ujar|tutur|katanya|said|says|told)\\b", "3": "\\d[\\d.,]*\\s*(%|persen|ribu|juta|miliar|triliun|orang|warga|jiwa|unit|kendaraan|rumah|keluarga|kk|titik|posko|kelurahan|kecamatan|desa|km|kilometer|ton|liter|hektare|hari|jalur|kasus|korban|sekolah|lokasi|percent|thousand|million|billion|people|residents|homes|families|cases|victims|schools|sites|days)\\b|\\b(dalam angka|statistik|in numbers|by the numbers)\\b"},
    spare: ["kabar-kilat-jalan-basah", "kabar-kilat-mik-dekat"],
    name: {"id": "Kabar kilat", "en": "News flash"},
    description: {"id": "Putih dan merah dengan label terkini, kronologi, dan kutipan. Untuk berita terbaru.", "en": "White and red with a breaking tag, timeline and quote. For the latest news."} },
  { slug: 'koran-pagi', kinds: ["media", "berita"], field: {"id": "Berita", "en": "News"}, doc: koranPagi as DesignDoc,
    photos: {"a506ea56-c740-4553-85c1-e34e0f4aa222": "koran-pagi-kota-band", "518c5202-e7e6-42f9-b907-702b74aed12d": "koran-pagi-gedung-band"},
    fit: {"3": "\\n|;|\\b(kabar singkat|sekilas|rangkuman|tiga kabar|kabar lain|briefs?|roundup|in brief|other news)\\b"},
    spare: ["koran-pagi-plaza", "koran-pagi-rangka"],
    name: {"id": "Koran pagi", "en": "Morning paper"},
    description: {"id": "Gaya koran: kertas, serif, merah tua. Untuk rangkuman berita harian.", "en": "Newspaper style: paper, serif, deep red. For daily news roundups."} },
  { slug: 'sorot-navy', kinds: ["media", "tips", "kutipan"], field: {"id": "Berita & media", "en": "News & media"}, doc: sorotNavy as DesignDoc,
    photos: {"10870da1-0733-422f-bcce-04d824c9b6a5": "sorot-navy-sorot", "61b62d06-0557-46e7-8817-0c47295de1a2": "sorot-navy-panggung", "b142352f-7032-4661-8543-6c11f93cdb5c": "sorot-navy-panggung", "200a25f3-6d78-480d-8a5f-2acd96e49886": "sorot-navy-podcast", "f6d4ba58-17fd-49ad-a7df-820d89c9491b": "sorot-navy-podcast", "84ff8843-84ec-4c1a-8928-f92b4c22c975": "sorot-navy-sorot", "a94930ef-383f-483c-afb1-218642902132": "sorot-navy-podcast"},
    name: {"id": "Sorot navy", "en": "Navy spotlight"},
    description: {"id": "Kartu navy di atas foto gelap dan judul serif. Untuk narasumber, podcast, dan tips ahli.", "en": "Navy cards over dark photos with serif headlines. For interviews, podcasts and expert tips."} },
  { slug: 'data-bicara', kinds: ["media", "data"], field: {"id": "Berita & media", "en": "News & media"}, doc: dataBicara as DesignDoc,
    photos: {},
    name: {"id": "Data bicara", "en": "Data speaks"},
    description: {"id": "Angka besar, grafik batang, dan linimasa tanpa foto. Untuk berita data dan infografik.", "en": "Big numbers, bar charts and a timeline, no photos. For data stories and infographics."} },
  { slug: 'kabar-kota', kinds: ["media", "berita", "tips"], field: {"id": "Info warga", "en": "Local news"}, doc: kabarKota as DesignDoc,
    photos: {"3feab3d1-643a-4ab4-a5f7-6ce169879760": "kabar-kota-jalan", "db282ce1-7396-4f0b-8968-cf408f875272": "kabar-kota-pasar-band"},
    fit: {"3": "\\b(jadwal|pukul|wib|wita|senin|selasa|rabu|kamis|jumat|sabtu|schedule|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b|\\b\\d{1,2}[.:]\\d{2}\\b"},
    spare: ["kabar-kota-jalan-motor", "kabar-kota-sayur"],
    name: {"id": "Kabar kota", "en": "City news"},
    description: {"id": "Teal dan kuning dengan jadwal dan peta titik. Untuk info warga dan berita lokal.", "en": "Teal and yellow with schedules and a pin map. For community notices and local news."} },
  { slug: 'tekno-rilis', kinds: ["media", "berita", "promo"], field: {"id": "Teknologi", "en": "Tech"}, doc: teknoRilis as DesignDoc,
    photos: {"b9f37c42-51e4-42bf-a805-750bbf8ad169": "tekno-rilis-perangkat", "230b0bcf-4b9d-44b7-96f0-a37dcebd1f23": "tekno-rilis-tangan-ponsel"},
    fit: {"3": "\\b(spesifikasi|spek|specs?|specifications?)\\b|\\d\\s*(mah|mp|gb|tb|hz|ghz|inci|inch|nits|wh)\\b[\\s\\S]*?\\d\\s*(mah|mp|gb|tb|hz|ghz|inci|inch|nits|wh)\\b[\\s\\S]*?\\d\\s*(mah|mp|gb|tb|hz|ghz|inci|inch|nits|wh)\\b"},
    spare: ["tekno-rilis-kerja-laptop"],
    name: {"id": "Tekno rilis", "en": "Tech launch"},
    description: {"id": "Hitam dan hijau asam dengan spesifikasi dan plus minus. Untuk rilis gawai dan produk teknologi.", "en": "Black and acid green with specs and pros and cons. For gadget and tech launches."} },
  { slug: 'pasar-hari-ini', kinds: ["media", "data", "berita"], field: {"id": "Ekonomi", "en": "Markets"}, doc: pasarHariIni as DesignDoc,
    photos: {"3493019a-8097-4ec5-9d20-ffcb75e22711": "pasar-hari-ini-meja"},
    spare: ["pasar-hari-ini-layar-grafik", "pasar-hari-ini-meja-bawah"],
    name: {"id": "Pasar hari ini", "en": "Market today"},
    description: {"id": "Gelap dengan hijau naik dan merah turun. Untuk ringkasan pasar dan ekonomi harian.", "en": "Dark with green gains and red losses. For daily market and economy roundups."} },
  { slug: 'lensa-jelajah', kinds: ["media", "tips", "cerita"], field: {"id": "Wisata", "en": "Travel"}, doc: lensaJelajah as DesignDoc,
    photos: {"d01666df-e250-45d5-a0ba-17d0c96fecc6": "lensa-jelajah-pejalan", "dd3c0b9c-701f-46dd-a92c-cd5e4da7f588": "lensa-jelajah-pantai-band", "08b348da-4425-413f-80c1-687076b156cc": "lensa-jelajah-sawah-band", "a2ba6e05-7675-4c81-93b8-b42c90ffcf3b": "lensa-jelajah-bukit-strip"},
    spare: ["lensa-jelajah-vila-bukit-band"],
    name: {"id": "Lensa jelajah", "en": "Travel lens"},
    description: {"id": "Pasir dan terakota dengan foto perjalanan. Untuk panduan wisata, tempat, dan kuliner.", "en": "Sand and terracotta with travel photos. For trip guides, places and food."} },
] as const
