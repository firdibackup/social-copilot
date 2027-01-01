import { SET_3_BRIEFS } from './template-set-3'
import { SET_4_BRIEFS } from './template-set-4'

/**
 * How the AI writes each template's boxes (Writing Partner, 14 Dec 2026): a rule for every set, then the set's own.
 * Appended to the fill request after the list of boxes (buildTemplateFillMessages).
 */
export const TEMPLATE_FILL_GENERAL = "Judul maksimal sekitar 8 kata; kalau tidak muat, ringkas kalimatnya, jangan potong di tengah. Jangan mengulang judul di isi. Ramalan atau pendapat seseorang harus menyebut siapa yang mengatakannya, di judul atau baris di bawahnya. Di slide penutup, kalimatmu harus mengarah ke tombol yang sudah ada dan tidak menambah ajakan kedua."

export const TEMPLATE_FILL_BRIEFS: Readonly<Record<string, string>> = {
  'kabar-terkini': "Label cover 1–2 kata (misalnya \"Info terbaru\"). Judul cover faktual. Baris di bawahnya berisi waktu atau tempat dari bahan; kalau tidak ada, ringkasan singkat. Penutup: satu kesimpulan yang bisa langsung dipakai pembaca.",
  'angka-bicara': "Kotak angka hanya berisi angkanya (misalnya 68% atau 1.200), sisanya ditulis di kotak penjelasan. Kalau tidak ada angka di bahan, tulis [angka kamu]. Sumber angka: nama media dari bahan. Penutup: pertanyaan, karena tombolnya \"Jawab di komentar\".",
  'daftar-rapi': "Jumlah langkah di cover harus sama dengan jumlah slide langkah. Nomor dua digit berurutan: 01, 02, 03. \"Tips:\" berisi satu tips praktis, bukan pengulangan isi. Ajakan bagikan ditulis umum, tanpa menyebut kopi.",
  'etalase-produk': "Harga hanya dari bahan; kalau tidak ada, tulis [harga kamu]. Poin diawali \"• \", tanpa klaim kesehatan atau \"paling\". Alamat dan jam buka kalau tidak ada: [alamat] · [jam buka]. Penutup mengarah ke tombol \"Pesan via DM\".",
  'label-tegas': "Label huruf besar 1 kata (misalnya PROMO, SYARAT). Jangan mengarang diskon, tanggal, atau syarat. Penutup: satu ajakan saja; keterangan di bawahnya bukan ajakan kedua.",
  'kutipan-tokoh': "Jangan membuat atau mengubah isi kutipan. Kalau kutipan atau nama tidak ada di bahan, tulis [kutipan] dan [nama]. Penutup 1–3 kata, karena tombolnya \"Tulis pendapatmu di komentar\".",
  'editorial-serif': "Judul cover 2 baris, baris kedua penekanan. Isi 2–3 kalimat pendek. Untuk ucapan hari besar, jangan sisipkan jualan di judul. Penutup: kalimat hangat dan ajakan singkat (misalnya \"SIMPAN DULU\").",
  'foto-belah': "Angka di cover sama dengan jumlah slide cara. Penanda poin: \"Cara 1\", \"Cara 2\". Tanpa klaim kesehatan. Penutup: pertanyaan, karena tombolnya \"Simpan post ini\".",
  'kartu-kaca': "Label 1 kata. Isi 1–2 kalimat pendek karena kotaknya kecil. Jangan menyebut lokasi atau alamat kalau bahannya bukan soal tempat.",
  'sorot-malam': "Label huruf besar. Judul 2 baris, baris kedua penekanan. Penutup: pertanyaan, karena tombolnya \"Ceritakan di komentar\".",
  ...SET_3_BRIEFS, ...SET_4_BRIEFS,
}
