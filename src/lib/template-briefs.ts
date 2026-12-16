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
  'griya-hijau': "Untuk properti: jual, beli, sewa, dan urus dokumen. Judul 2 baris pendek. Jangan mengarang harga, luas, lokasi, atau jarak; kalau tidak ada di bahan, tulis [x]. Tanpa janji untung investasi. Daftar layanan 2–3 kata per butir. Penutup: satu ajakan konsultasi.",
  'siasat-merah': "Satu kalimat pelajaran marketing per slide, dibaca berurutan dan tiap slide menyambung ke slide berikutnya. Kotak tulisan tangan hanya berisi kata yang ditekankan (1–2 kata) dan kalimatnya tetap utuh saat dibaca dari kotak atas ke bawah. Angka dan rumus hanya dari bahan; kalau tidak ada, tulis [isi angka]. Penutup: satu ajakan menyimpan.",
  'siasat-merah-sampul': "Satu sampul pembuka: judul yang menjanjikan satu cara atau pelajaran dari bahan. Angka hasil hanya dari bahan; kalau tidak ada, tulis [angka kamu]. Baris kecil: satu ajakan membaca, 2–3 kata.",
  'lime-studio': "Untuk agensi dan jasa kreatif. Judul berupa potongan 1–3 kata per baris. Baris pendukung satu gagasan pendek. Jangan mengarang klien, hasil, atau penghargaan, dan tanpa klaim \"terbaik\". Penutup: satu ajakan ngobrol.",
  'kartu-otomasi': "Untuk aplikasi dan layanan digital: satu manfaat per slide, ditulis dari sisi pengguna. Sebut hanya fitur yang ada di bahan. Jangan mengarang jumlah pengguna, rating, atau penghematan. Tombol 2–3 kata. Penutup: satu ajakan mencoba.",
  'rumah-tab': "Untuk jual atau sewa unit. Harga, tipe, dan waktu tempuh hanya dari bahan; kalau tidak ada, tulis Rp[harga] atau [x] menit. Jangan menulis \"terbatas\" kalau bahannya tidak menyebutnya. Butir fasilitas 2–3 kata. Semua tombol memakai satu ajakan yang sama.",
  'surya-biru': "Untuk produk energi dan teknis, dengan bahasa sehari-hari. Persen hemat, daya, dan garansi hanya dari bahan; kalau tidak ada, tulis [x]%. Jangan menjanjikan listrik gratis atau bebas padam. Lencana ajakan 2 baris, masing-masing 1 kata.",
  'panggung-acara': "Untuk acara. Tanggal, jam, tempat, harga tiket, diskon, dan nama pembicara hanya dari bahan; kalau tidak ada, biarkan dalam kurung seperti [tanggal acara]. Tanggal sama di semua slide. Semua tombol memakai satu ajakan yang sama, misalnya \"Daftar\".",
  'kotak-belajar': "Untuk les, kursus, dan sekolah, dengan nada menenangkan dan tidak menyalahkan anak. Label kecil berurutan: alasan #1, alasan #2. Kotak stabilo berisi 1–2 kata dari judul yang sama dan kalimatnya tetap utuh. Jangan menjanjikan nilai atau kelulusan. Penutup: satu ajakan mendaftar atau bertanya.",
  'jurus-jualan': "Tips jualan langkah demi langkah, dari sudut pandang pelanggan. Kalimat dalam tanda petik adalah isi pikiran pelanggan secara umum, bukan testimoni. Daftar 3 butir, 2–5 kata per butir. Tanpa janji omzet. Baris kemajuan tetap tiga kata yang dipisah tanda |.",
}
