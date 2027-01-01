/**
 * Copywriting rules for carousels, distilled from the owner's carousel knowledge base so posts aren't generic.
 * Kept short on purpose: it goes into every carousel request. The brand kit's voice wins over any wording here.
 */
import { DEFAULT_DENSITY, type TextDensity } from './density-options'
import { HOOK_MAX, HOOK_PATTERNS, hookGuide, slideGuide, type HookTemplate } from './hook-guide'

export const HOOK_ARCHETYPES = {
  authority: 'Otoritas: buka dari pengalaman atau hasil nyata yang tertulis di topik atau fakta brand.',
  polarizing: 'Konfrontatif: pendapat tegas yang menantang anggapan pembaca tentang masalahnya.',
  story: 'Cerita: buka dengan pelajaran yang didapat dengan cara sulit, membuat penasaran kelanjutannya.',
  curiosity: 'Penasaran: buka celah informasi, misalnya alasan sebenarnya kenapa banyak orang gagal di topik ini.',
  contrarian: 'Kebalikan: solusinya ternyata lebih sederhana atau berlawanan dengan yang umum dikira.',
} as const

/** Auto lets the writer choose by topic, audience and available evidence within the same request. */
export type HookArchetype = keyof typeof HOOK_ARCHETYPES | 'auto'

/** The register testers asked for: not document-stiff, not chat-casual. The brand's own voice still sets sapaan. */
export const VOICE_RULE =
  'Gaya bahasa semi-formal yang mengalir, seperti praktisi yang menjelaskan ke klien atau rekan kerja: kalimat aktif dan pendek, kata sehari-hari yang tetap sopan. Hindari bahasa kaku khas dokumen (merupakan, adalah sebuah, dalam rangka, guna, sebagaimana, hal ini, oleh karena itu, dapat dilakukan) dan hindari bahasa terlalu santai (gue/lo, wkwk, slang, singkatan chat, emoji berlebihan). Sapaan dan tingkat formalitas mengikuti gaya bahasa brand: brand formal tetap dibuat luwes, brand santai tetap rapi.'

/**
 * From the owner's carousel playbook (formula-caurosel-v1, 10 Dec): the parts the guide did not hold yet. Instagram
 * shows slide 2 to people who skipped slide 1, and a slide that stands alone is the one people share.
 */
export const SECOND_HOOK_RULE =
  'Slide 2 adalah hook kedua: Instagram bisa menampilkan slide 2 kepada orang yang melewati slide 1. Judul slide 2 harus tetap dipahami dan tetap menarik tanpa slide 1: sebut subjeknya dan buka dengan hal paling mengejutkan atau paling berguna dari isi, bukan pembuka seperti "Pertama", "Ini dia", "Jadi begini", atau lanjutan kalimat cover. Uji tangkapan layar untuk semua slide isi: kalau satu slide di-screenshot dan dibagikan sendirian ke story, judulnya tetap kalimat utuh yang benar dan berguna.'

/** The playbook's first step: decide what the post is for, then let the carousel type and the CTA follow it. */
export const GOAL_RULE =
  'Tujuan dulu: sebelum menulis, tentukan satu tujuan post (disimpan, dibagikan, dikomentari, DM, atau kunjungan/pembelian) dan satu jenis carousel yang paling cocok dengan tujuan itu: panduan langkah, kurasi pilihan, perbandingan, mitos dan fakta, sebelum dan sesudah, atau cerita. Konten untuk menjangkau orang baru membahas masalah luas audiens dan ditutup ajakan simpan atau bagikan; konten untuk calon pembeli membahas satu masalah sempit yang memang dijawab fakta brand dan ditutup satu ajakan DM atau kunjungan dengan alasan yang jelas. Jangan tulis tujuan atau jenisnya di slide.'

/**
 * The channel's rule "AI never makes up a number or a quote" (owner, 2026-12-21): set 3 tests showed the writer adding
 * up a trip's costs (Rp1,4 juta over a Rp1,1 juta breakdown), inventing a price per person and trimming a quote.
 * DERIVED_NUMBER_RULE and VERBATIM_QUOTE_RULE are the parts the news Boost writer shares.
 */
export const DERIVED_NUMBER_RULE =
  'Jangan menghitung angka baru dari angka itu: total atau jumlah (juga jumlah orang, misalnya 5 pemain + 1 cadangan tetap ditulis begitu, bukan "6 orang"), selisih (juga lama waktu atau jumlah hari di antara dua jam atau tanggal), hasil bagi atau kali, harga setelah diskon, atau biaya per orang, per hari, atau per bulan. Kalau pembaca perlu menghitung, sebut angka aslinya dan cara menghitungnya tanpa menulis hasilnya.'

export const NUMBER_RULE =
  `Angka: harga, biaya, tarif, jadwal, jarak, skor, jumlah, dan persentase tentang topik ini hanya yang tertulis di ide, arahan, atau fakta brand, ditulis persis. ${DERIVED_NUMBER_RULE} Jangan mengarang harga, biaya, atau angka contoh tentang topik ini. Pengetahuan umum yang pasti benar boleh, ditulis sebagai perkiraan ("sekitar", "umumnya") dan tidak terdengar seperti jaminan hasil.`

export const VERBATIM_QUOTE_RULE =
  'Jangan memotong di tengah kalimat, meringkas, atau memparafrasekan isi tanda kutip; kalau terlalu panjang, ambil satu atau beberapa kalimat utuhnya apa adanya.'

export const QUOTE_RULE =
  `Kutipan: ucapan seseorang hanya bila ada di ide, arahan, atau fakta brand, disalin persis kata demi kata di dalam tanda kutip, dengan nama orangnya bila disebut. ${VERBATIM_QUOTE_RULE} Jangan mengarang kutipan atau testimoni.`

/** Hooks came out as generic yes/no questions ("Mencari hunian di X?"); this asks for a concrete promise. */
export const HOOK_QUALITY_RULE =
  'Hook harus menampilkan satu hal nyata yang membuat orang berhenti menggulir: benda, kalimat persis, angka, adegan, atau kontras yang benar-benar dibahas di isi. Ujiannya: kalau hook itu masih cocok dipasang di brand lain, atau hanya menyebut kategori ("3 kesalahan…", "tips…", "cara memilih…"), tulis ulang. Hindari pertanyaan ya/tidak dan keluhan umum ("Mencari rumah?", "Bingung mulai dari mana?"). Pernyataan tegas, kutipan, atau perintah kecil lebih kuat daripada pertanyaan. Tulis 3 calon hook dengan mekanisme berbeda, lalu pakai yang paling tajam.'

/**
 * Ideas came out as the brand's feature list (PARKSPRING test, 8 Nov): every pillar as a catalogue, the same
 * format five times, the strongest fact (flood-free, real promo numbers) unused.
 */
export const IDEA_QUALITY_RULE =
  'Kualitas ide: mulai dari sudut pandang audiens (masalah, kekhawatiran, pertanyaan, atau keinginan mereka), bukan daftar fitur brand. Prioritaskan fakta brand yang paling kuat dan paling membedakan (angka, hasil, harga, promo, keunggulan yang tidak dimiliki pesaing) sebagai hook. Variasikan format antar ide, mis. checklist, perbandingan, mitos vs fakta, simulasi biaya atau angka, tanya jawab, sebelum–sesudah, cerita keseharian; jangan dua ide dengan format yang sama dalam satu daftar. Kata atau frasa khas brand dipakai sesekali sebagai warna, bukan wajib di setiap hook atau CTA.'

/**
 * A blind comparison with a plain listicle (ChatGPT, owner's account, 25 Nov) preferred our script but named two
 * weaknesses twice: it answered "why does X fail" with three causes and left out one every reader expects
 * (protein), and its CTA slide jumped from the lesson to a brand slogan ("DM 'Best Bro'") without saying what the
 * reader gets.
 */
export const COVERAGE_RULE =
  'Cakupan janji hook: kalau hook atau ide menjanjikan penyebab, kesalahan, alasan, atau cara ("kenapa X gagal", "yang bikin…", "cara…"), sebelum memilih jumlah slide daftarkan dulu faktor utama yang pasti dicari pembaca untuk topik itu menurut pengetahuan umum yang pasti benar. Faktor yang paling diharapkan pembaca wajib dibahas, satu slide per faktor, walau jumlah slide jadi 6 atau 7; jangan berhenti di tiga poin hanya supaya pendek. Pembaca tidak boleh selesai membaca sambil bertanya "lho, yang itu kok tidak dibahas?". Faktor tambahan yang kecil atau butuh klaim tanpa dasar tetap dibuang. Menambah faktor tidak boleh membuat slide lebih padat atau menghilangkan contoh: tiap slide faktor tetap satu masalah, satu alasan singkat, dan satu contoh pemakaian ("misalnya …", tanpa angka baru) atau satu tindakan yang bisa langsung dicoba.'

export const CTA_BRIDGE_RULE =
  'Slide CTA tidak boleh melompat dari pelajaran ke promosi. Judulnya ajakan itu; body-nya satu kalimat yang menyambung ke isi post (apa yang sekarang bisa dicoba atau dicek pembaca) dan menyebut dengan jelas apa yang didapat dari ajakan tersebut. Kata kunci DM, nama program, atau slogan brand hanya dipakai kalau kalimatnya menjelaskan apa isinya dan hubungannya dengan topik ini; kalau fakta brand tidak menjelaskannya, pilih ajakan lain yang cocok (simpan untuk dicoba, kirim ke teman, komentar) daripada menyuruh DM tanpa alasan.'

/**
 * Giggle Hoppers, 25 Nov: five ideas scored 5–7 of 10 from a strict outside editor. All five introduced the
 * brand (a promo, a feature, the location, the activities, an event), none gave a parent something to keep, one
 * derived a sum the facts contradict, and one promoted an event three months past.
 */
export const IDEA_VALUE_RULE =
  'Nilai simpan: minimal 2 dari 3 ide harus menyangkut satu keputusan, biaya, risiko, atau kebiasaan nyata audiens, di wilayah kategori dan aktivitas brand. Isi adalah jawaban yang sungguh membantu mereka, dari bahan, fakta brand, dan pengetahuan umum yang pasti benar, dan tetap berguna walau pembaca belum pernah datang atau membeli. Uji sepele: kalau isinya hanya mengemas hal yang semua orang sudah lakukan tanpa diberi tahu (minum, istirahat, foto, mengobrol) atau tips umum yang bisa dipasang di akun mana pun, buang ide itu dan cari masalah yang jawabannya belum jelas bagi pembaca. Jangan menjanjikan hasil pada orang ("anak jadi tenang", "pasti betah") dan jangan mengotakkan orang; pakai "coba", "bisa", "biasanya membantu". Ide yang isinya memperkenalkan fasilitas, lokasi, layanan, atau aktivitas satu per satu bukan ide yang layak. Paling banyak 1 dari 3 ide yang intinya harga atau promo. Ide promo pun berangkat dari situasi pembaca (mis. biaya main tiap weekend, mau main rame-rame): hook menyebut situasi itu dan boleh memuat angka akhirnya, slide isi menyebut untuk siapa paket itu paling pas dengan satu contoh pemakaian berlabel "misalnya", dan nama brand beserta syarat persis seperti di fakta ada di slide CTA; tiap fakta muncul satu kali. Tanpa kalimat mendesak ("amankan sekarang", "sebelum habis"): batas yang tertulis di fakta cukup disebut sekali sebagai syarat.'

/** Shared by the idea list and a single script: where the brand goes, and whether the slides answer the hook. */
export const BRAND_PLACEMENT_RULE =
  'Letak brand di konten tips atau edukasi: brand tidak dihitung sebagai salah satu tips atau cara, dan info tiket, harga, alamat, atau slogan tidak disisipkan di slide tips. Brand muncul satu kali di slide CTA: satu kalimat yang menghubungkan masalah di hook dengan satu fakta brand yang memang menjawab masalah itu, lalu satu ajakan. Kalau hook menyebut jumlah ("4 cara"), keempatnya adalah cara yang berdiri sendiri.'

export const HOOK_PAYOFF_RULE =
  'Uji janji hook: baca hook, lalu judul tiap slide isi. Tiap judul harus menjadi jawaban langsung atas pertanyaan atau janji hook itu. Hook bertanya "ke mana?" berarti isi menjawab ke mana; hook menjanjikan "cara main bareng" berarti tiap slide adalah satu cara bermain bersama, bukan topik sebelahnya (komunikasi, foto, persiapan). Kalau isi yang bagus ternyata menjawab pertanyaan lain, ganti hook-nya supaya cocok dengan isi.'

/** The idea writer grades itself the way the outside editor did, before it answers. */
export const IDEA_EDITOR_PASS =
  'Sebelum menjawab, nilai tiap ide 1–10 sebagai editor konten yang ketat: hook membuat pembaca merasa "ini soal aku" dan berdiri di atas fakta, bukan kalimat karangan; isi sungguh menjawab hook itu; tiap slide membawa hal baru yang belum jelas bagi pembaca; tidak terasa katalog, iklan, atau tips sepele; kalimatnya seperti orang mengobrol, tanpa pola yang berulang; CTA lanjutan alami dari isi. Tulis ulang ide yang nilainya di bawah 8, lalu keluarkan hanya JSON akhir tanpa nilai.'

/** Boost's scripts start from something that happened; an idea list written from the brand alone had nothing to say. */
export const IDEA_MATERIAL_RULE =
  'Bahan: minimal 2 dari 3 ide berdiri di atas satu fakta konkret (angka, perubahan, aturan, tenggat, temuan) dari Bahan atau fakta brand, dan fakta itu menjadi inti hook dan isinya, bukan tempelan. Pilih fakta yang dampaknya terasa oleh audiens brand ini, lalu jelaskan artinya bagi mereka dan apa yang bisa mereka lakukan. Topik tiap ide tetap di bidang brand: tanpa nama brand pun orang tahu ini akun jenis apa. Bahan yang di luar bidang itu (mis. upah atau tarif bus untuk kedai kopi), sudah usang, atau berasal dari situs usaha sejenis atau toko dilewati: jangan memaksa berita menjadi cocok. Satu masalah nyata yang bisa dicek pembaca sendiri, dengan jawaban yang pasti benar, lebih baik daripada berita yang dipaksakan. Angka, nama, tanggal, dan tempat ditulis persis seperti di bahan, tanpa membulatkan atau menyimpulkan lebih jauh; jangan menyebut merek atau usaha lain. Waktu ditulis dengan tanggal atau bulannya, bukan "hari ini", "kemarin", atau "minggu ini". Berita duka, musibah, kejahatan, SARA, dan politik tidak dipakai. Untuk ide dari Bahan, isi "fakta" dengan satu kalimat fakta yang dipakai dan "sumber" dengan nomornya (mis. "S2"), dan body slide terakhir diakhiri baris "Sumber: " dengan nama situsnya. Untuk ide tanpa Bahan, keduanya null.'

/** Boost's hook patterns with its test. It wins over the general hook rules, whose examples led to made-up quotes. */
export const IDEA_HOOK_RULE = [
  `Hook ide: untuk tiap ide, tulis dulu 5 kandidat di "hook_kandidat", masing-masing dengan pola berbeda dari daftar di bawah, dari fakta atau taruhan paling kuat di ide itu (angka, perubahan, tenggat, uang, atau dampak ke pembaca). Pakai yang paling membuat pembaca merasa "ini soal aku" dan ingin tahu lanjutannya. Maksimal 12 kata dan ${HOOK_MAX} karakter, kalimat utuh.`,
  ...HOOK_PATTERNS.map((pattern) => `  · ${pattern}`),
  '  · [Situasi yang bisa dicek pembaca sendiri]? [Artinya, atau akibatnya].',
  '  · Awas, [hal yang biasa kamu lakukan] bisa [akibat konkret]! (hanya kalau akibat itu tertulis di bahan atau pasti benar)',
  '  Hook lemah (jangan): kalimat kutipan seolah diucapkan pembaca atau pelanggan, adegan karangan, judul topik, pertanyaan umum tanpa fakta ("Bingung pilih …?"), atau kalimat yang bisa dipasang di brand lain. Jangan memakai kata "Gila", "Geger", "Heboh", "Wajib tahu", "Viral", atau huruf kapital semua. Yang dijanjikan hook harus terjawab di slide 2. Pola tanpa angka dipakai kalau tidak ada angka asli; jangan mengarang angka supaya pas dengan pola.',
].join('\n')

export const FACT_USE_RULE =
  'Pemakaian fakta: pakai angka persis seperti tertulis. Kalau angka di fakta tidak cocok satu sama lain saat dihitung (mis. harga satuan dikali jumlah tidak sama dengan total yang tertulis), jangan menurunkan hitungan baru dari angka itu dan jangan menampilkan keduanya sebagai satu perhitungan: sebut angka yang paling jelas saja. Jangan menyimpulkan apa yang termasuk dalam harga atau tiket, apa yang bisa dibawa pulang, atau apa yang gratis kecuali fakta menyebutnya. Acara, lomba, atau promo yang tanggalnya sudah lewat dari tanggal hari ini tidak boleh dijadikan ide ajakan ikut; lewati saja.'

export const COVER_RULE =
  'Hook slide 1: satu hook 5–12 kata yang langsung dipahami tanpa konteks lain: sebut subjeknya (produk, tempat, atau topik) bersama masalah, manfaat, kontras, atau pertanyaan spesifik yang memberi alasan untuk menggeser. Jangan pangkas hook sampai tinggal kata sifat atau daftar kata tanpa subjek (mis. "Aman, aktif, dan berkumpul"). Bukan sekadar judul topik. Tambahkan subheading satu kalimat pendek (maksimal 14 kata) yang memberi konteks atau membuka rasa penasaran ke slide 2; kosongkan hanya jika hook sudah lengkap konteksnya. Subheading tidak boleh mengulang hook, membocorkan seluruh jawaban, menjadi CTA generik, atau membuat klaim baru. Tanpa paragraf penjelasan, bullet, contoh, tips, atau CTA. Aturan ini berlaku pada semua pilihan kepadatan teks.'

const INNER_SLIDE: Record<TextDensity, string> = {
  padat:
    'Tulis padat: subjudul lalu 2–3 poin sangat singkat (masing-masing beberapa kata), tanpa kalimat penjelasan dan tanpa singkatan, dan tetap masuk akal kalau dibaca sendirian.',
  ringkas:
    'Tulis ringkas: subjudul, satu kalimat penjelasan ATAU 2–3 poin singkat, tanpa singkatan, dan tetap masuk akal kalau dibaca sendirian.',
  seimbang:
    'Tulis seimbang: subjudul, 1–2 kalimat penjelasan ATAU 2–4 poin atau contoh konkret, tanpa singkatan, dan tetap masuk akal kalau dibaca sendirian.',
  lengkap:
    'Jelaskan sampai pembaca benar-benar paham: subjudul lalu 2–3 kalimat lengkap atau 3–5 poin, tanpa singkatan, dan tetap masuk akal kalau dibaca sendirian.',
}

const DENSITY_RULE: Record<TextDensity, string> = {
  padat:
    'Kepadatan teks: padat. Judul dan poin kunci saja, sekitar 60–120 karakter. Jangan tulis kalimat penjelasan.',
  ringkas:
    'Kepadatan teks: ringkas. Judul dan satu kalimat atau beberapa poin pendek, sekitar 120–200 karakter.',
  seimbang:
    'Kepadatan teks: seimbang. Judul dan 1–2 kalimat atau beberapa poin konkret, sekitar 180–250 karakter. Tanpa baris Tips.',
  lengkap:
    'Kepadatan teks: lengkap, tidak dipadatkan. Teks di gambar boleh memuat penjelasan utuh, contoh, dan tips, sampai batas karakter slide.',
}

/** Density controls explanations, never the carousel's cover or closing action. */
export const densityRule = (density: TextDensity, scope: 'carousel' | 'single' = 'carousel') =>
  `${scope === 'carousel' ? 'Berlaku hanya untuk slide isi; cover dan CTA mengikuti aturan perannya, bukan target panjang ini.' : 'Berlaku untuk teks pada satu gambar ini.'} ${DENSITY_RULE[density]}`

/** A single post's density is only a default: text the owner already wrote for the image is never shortened. */
export const singleDensityRule = (density: TextDensity) =>
  `Kalau topik sudah memuat teks yang harus tampil di gambar, salin semuanya dan abaikan target panjang ini. Kalau belum, tulis teksnya sendiri: ${DENSITY_RULE[density]}`

/** A useful narrative for every supported slide count; short carousels merge roles instead of adding filler. */
export function carouselStructure(slides: number): string {
  if (slides <= 1) return 'satu gambar: hook sebagai judul, lalu isi inti yang langsung bermanfaat'
  if (slides === 2) return 'slide 1 = Hook; slide 2 = Value + CTA'
  if (slides === 3) return 'slide 1 = Hook; slide 2 = Value; slide 3 = CTA'
  return `slide 1 = Hook; slide 2–${slides - 1} = Value (poin berbeda yang langsung membayar hook); slide ${slides} = CTA`
}

/** The rules for a carousel, with the hook archetype this post uses and how much text its slides carry. */
export function carouselGuide(hook: HookArchetype = 'auto', density: TextDensity = DEFAULT_DENSITY, slides?: number, hooks: HookTemplate[] = []): string {
  return [
    'Panduan carousel (wajib):',
    `- ${COVER_RULE}`,
    hookGuide(hooks),
    slideGuide(),
    `- ${HOOK_QUALITY_RULE}`,
    `- ${GOAL_RULE}`,
    ...(hook === 'auto' ? [] : [`- Arah struktur yang diminta: ${HOOK_ARCHETYPES[hook]} Gunakan hanya jika sesuai konteks dan bukti; gaya bahasa tetap mengikuti brand.`]),
    ...(slides ? [`- Struktur ${slides} slide: ${carouselStructure(slides)}.`] : []),
    '- Peran struktur: Bridge menghubungkan hook ke konteks dan menjelaskan mengapa topik penting; Problem menunjukkan masalah, penyebab, atau dampak; Reframe memberi cara pandang baru; Value membayar janji hook dengan langkah, poin, atau framework yang dapat dipakai; Proof memakai contoh, demonstrasi, data, before/after, atau pengalaman yang benar-benar tersedia; Recap merangkum inti; CTA meminta tepat satu tindakan.',
    '- Isi yang singkat tidak perlu dipanjangkan: kalau poin berbeda habis, gabungkan peran dan pakai slide lebih sedikit, bukan mengulang poin dengan kata lain.',
    '- Uji manfaat setiap kalimat: hapus nasihat yang sudah jelas seperti "sesuaikan dengan kebutuhan", "pilih sesuai rencana", "atur waktunya", atau "mulai dari waktu tersedia" kecuali diikuti cara memilih yang konkret. Dua fasilitas tidak otomatis perlu dua slide: satukan bila hanya menjelaskan fungsi. Tambah slide hanya untuk keputusan, langkah, atau bukti yang berbeda.',
    '- Hook menjanjikan manfaat editorial yang benar-benar diberikan isi (mis. cara memilih kegiatan atau hal yang dicek saat survei), bukan janji hasil produk. CTA harus menyebut tindakan dan objek konkret; "kenali fasilitas" saja belum cukup.',
    '- Jangan buat slide yang hanya menyebut daftar kriteria, pertanyaan, atau poin yang baru dijawab di slide berikutnya: gabungkan pertanyaan dan jawabannya di satu slide.',
    '- Jangan memaksakan peran yang tidak mendapat slide sendiri. Jika dua peran digabung, satu slide harus menjalankan keduanya secara ringkas. Jangan menambah klaim atau filler hanya untuk memenuhi struktur.',
    '- Hook membahas masalah, situasi, atau keputusan pembaca, bukan memperkenalkan brand: "X, Y, Z: [brand] punya panduannya", "Kenali [layanan] kami", atau pengumuman produk bukan hook. Sebut nama brand atau produk di hook hanya kalau pembaca memang mencarinya.',
    '- Sebelum menulis slide isi, daftarkan dulu informasi BARU yang akan dibawa tiap slide (satu klaim + satu alasan, contoh pemakaian, atau langkah). Slide yang informasinya sudah ada di slide lain dibuang, bukan dipoles ulang. Tiap slide isi wajib memuat satu "karena", "artinya", "misalnya" (dalam bahasa konten), atau langkah yang bisa dicoba, bukan hanya label atau definisi.',
    '- Jumlah slide: 4–5 sebagai default. Pakai 6 atau lebih hanya kalau ada minimal 4 poin berbeda yang masing-masing punya fakta atau penjelasan sendiri. Slide tambahan yang mengulang poin sebelumnya, memuat promosi akun, atau menumpuk kredensial lebih buruk daripada carousel pendek.',
    `- ${COVERAGE_RULE}`,
    `- ${HOOK_PAYOFF_RULE}`,
    `- ${BRAND_PLACEMENT_RULE}`,
    '- Jangan membuat generalisasi tanpa dasar ("paling sering", "kebanyakan orang", "banyak pemula", "terbukti"). Alasan dan penjelasan harus pengetahuan umum yang pasti benar, bukan klaim tentang audiens atau hasil yang tidak ada di fakta.',
    '- Kalau suara brand memakai pengalaman pribadi atau cerita ("aku", "penulis"), pakai sudut itu di hook hanya dengan kejadian yang tertulis di fakta brand; kalau tidak ada, pakai sapaan ke pembaca. Jangan menyebut akun dari sudut orang ketiga.',
    '- CTA harus menyambung ke janji post ini: kalau isinya soal outfit, CTA tidak boleh melompat ke topik lain. Jangan memakai "follow untuk tips lainnya" atau CTA brand yang tidak berkaitan dengan isi slide.',
    '- Hook menyisakan satu hal untuk slide 2: jangan ucapkan seluruh kesimpulan atau seluruh perbedaan di hook. Slide 2 membuka bagian yang ditahan itu, lalu slide berikutnya menambah penjelasan, bukan mengulangnya.',
    '- Isi slide menjawab "kenapa" atau "bagaimana", bukan hanya "apa": pakai alasan, mekanisme, contoh angka, atau langkah, termasuk pengetahuan umum yang pasti benar. Angka atau frasa kunci dari hook cukup muncul sekali lagi sebagai bukti, bukan di setiap slide. Poin yang hanya mengulang judulnya ("Slime — bermain dengan slime", "Elevasi 3 meter / Di atas permukaan tanah") dilarang.',
    '- Kalau fakta brand tentang topik ini sedikit, buat carousel lebih pendek (3–4 slide) dan isi dengan penjelasan umum yang pasti benar atau contoh pemakaian berlabel "misalnya" tanpa angka baru. Jangan mengisi slide dengan pengulangan fakta yang sama.',
    '- Tulis untuk pembaca, bukan untuk pengelola akun: jangan sebut "caption", "fakta brand", "riset", "referensi", atau "tercantum di promo" di teks slide.',
    '- CTA mengikuti tujuan post dan wajib berbeda antar ide: jangan menutup banyak slide dengan "Simpan … untuk …". Pilih tindakan yang paling dekat dengan hasil bisnis (survei, tanya lewat DM dengan kata kunci, simpan checklist, coba langsung) dan tulis alasannya dalam satu kalimat.',
    '- Slide 2 mulai membayar janji hook tanpa basa-basi. Hook menyebut "5 cara" berarti Value harus memberikan 5 cara lengkap.',
    `- ${SECOND_HOOK_RULE}`,
    '- Janji hook wajib dibuktikan secara konkret: "bandingkan A dan B" berarti ada slide perbandingan berdampingan dengan kriteria yang sama (mis. waktu, biaya, risiko); "apa artinya" berarti ada jawaban nyata, bukan ajakan untuk memikirkannya.',
    '- Untuk topik fasilitas atau produk, jangan membagi isi menjadi satu slide per nama fasilitas lalu menjelaskan fungsi yang sudah jelas. Susun sebagai skenario penggunaan konkret: siapa melakukan apa, kapan, dan bagaimana memulainya. Contoh skenario adalah usulan ("coba", "misalnya"), bukan janji hasil atau testimoni. Jika audiens keluarga muda, hadirkan aktivitas bersama pasangan atau anak, dengan pendampingan anak; batas usia atau larangan memakai alat hanya disebut jika ada di fakta sumber. Detail yang belum diketahui dilewati saja, bukan diganti nasihat untuk bertanya atau mengecek.',
    '- Tiap slide isi membawa informasi baru yang belum ada di slide lain: jangan ulangi poin, manfaat, atau kalimat yang sama dengan kata berbeda. Hindari poin kosong seperti "pertimbangkan kenyamanan" atau "pikirkan kebutuhan Anda"; ganti dengan fakta, angka, contoh, atau langkah yang bisa langsung dipakai. Nasihat seperti "tanyakan rinciannya", "cek saat survei", "catat", atau "cocokkan dengan kebutuhan" juga poin kosong: paling banyak satu kalimat seperti itu per carousel, kecuali topiknya memang checklist. Isi nilainya dari fakta brand ditambah pengetahuan umum yang pasti benar (mis. arti istilah, cara menghitung, cara melakukan kegiatan umum), tanpa klaim baru tentang brand atau janji hasil kesehatan.',
    '- Jaga cakupan fakta saat menjelaskan manfaat: ketinggian bangunan tidak membuktikan ketinggian jalan akses atau perjalanan bebas genangan; nama promo tidak membuktikan semua komponen biaya ditanggung. Pisahkan fakta tertulis, hitungan yang dapat diturunkan, dan contoh bersyarat. Pada pembiayaan, sisa harga setelah DP bukan otomatis plafon KPR yang disetujui bank; sebut sebagai sisa harga, atau beri syarat eksplisit jika seluruh sisa diasumsikan dibiayai dalam simulasi; hapus akibat yang membutuhkan fakta tambahan, bukan menyamarkannya dengan kata bisa.',
    '- Cocokkan semua angka dan kata bilangan di judul maupun body (mis. tiga, keempatnya, kelimanya) dengan item berbeda yang benar-benar disebut, bukan jumlah slide atau kelompok promo. Kalau pengelompokannya ambigu, hilangkan totalnya. Kalau fakta untuk salah satu poin tidak ada, kurangi angkanya atau hapus angka dari hook, jangan mengarang.',
    `- Tiap slide isi berisi satu hal yang bisa langsung dipakai pembaca (langkah konkret, contoh kalimat, checklist, angka dari topik), bukan sekadar nama konsep. ${INNER_SLIDE[density]}`,
    slides === 2
      ? '- Carousel 2 slide: slide 2 adalah Value + CTA; jawaban atau isi wajib membayar hook, lalu boleh ditutup satu ajakan singkat.'
      : `- Slide CTA: tepat satu ajakan singkat yang paling cocok dengan topik (follow, simpan, bagikan, komentar, atau link di bio), bukan gabungan. Tidak perlu paragraf, daftar contoh, atau tips untuk memenuhi kepadatan. ${CTA_BRIDGE_RULE}`,
    '- Hindari isi generik: kalau slide tetap masuk akal untuk topik lain, tulis ulang lebih spesifik. Jangan pakai frasa kosong seperti "game changer", "next level", "ubah segalanya", "solusi yang berhasil". Jangan ulangi pola kalimat yang sama di slide berbeda.',
    '- Pakai satu gaya sapaan secara konsisten, mengikuti gaya bahasa brand kalau ada.',
    '- Caption mendukung slide, bukan menyalin semua isinya.',
    '- Sebelum menjawab, periksa: cover memakai hook 5–12 kata yang menampilkan satu benda, kalimat, angka, atau adegan nyata, menyebut subjeknya, dan sesuai suara brand; subheading hanya ada bila membantu dan tetap pendek; isi membayar janji hook dan mengikuti kepadatan; tidak ada klaim tanpa bukti. Tulis ulang bagian yang belum memenuhi, lalu keluarkan hanya JSON akhir tanpa hasil pemeriksaan.',
  ].join('\n')
}

/**
 * Two worked before/after scripts: rules alone left scripts stiff and feature-listy (PARKSPRING tests, 21 Nov).
 * Fictional brands on purpose, so no fact leaks into a real account; the model copies the moves, not the words.
 */
export const SCRIPT_EXAMPLES = [
  'Contoh editorial (brand fiktif; tiru penalarannya, jangan pindahkan fakta atau kalimat ke akun lain):',
  'Fakta contoh: perumahan memiliki taman bermain dan jalur sepeda di dalam cluster. Tidak ada informasi bangku, keamanan, jarak antarfasilitas, atau pengawasan anak.',
  'Lemah: "Fasilitas Lengkap untuk Keluarga" / "Ada taman bermain dan jalur sepeda sebagai pilihan aktivitas." Hanya katalog; pembaca belum mendapat cara memilih.',

  'Skenario memakai kata coba, bisa, atau misalnya: bukan testimoni penghuni, jaminan hasil, atau klaim semua kegiatan dapat dilakukan bersamaan. Jangan menambah fasilitas demi cerita.',

  'Ukuran layak: setelah membaca, audiens mendapat keputusan, langkah, pembeda, atau gambaran kegiatan yang tidak sudah habis dijelaskan di cover. CTA melanjutkan manfaat itu, bukan sekadar "kenali produk". Sesuaikan bentuk dengan fakta dan tujuan; jangan memaksakan pola contoh ke semua topik.',
].join('\n')
