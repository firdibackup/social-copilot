/**
 * Does the text in Buat's topic box ask for ideas or research instead of being a topic? Buat spends quota on one post,
 * so such a request is offered Mimo Chat first. Rules only, no AI. A doubtful text is a request (CEO after QA, 2 Jan
 * 2027): a needless offer costs one tap, a missed one costs quota.
 */
export type IdeaRequest = 'ideas' | 'competitors'

/** A request is a short message; a brief or a pasted script may mention ideas anywhere. */
const LONGEST = 160

const words = (...list: string[]) => `(?:${list.join('|')})`
const NUMBER = '\\d+'
/** What people put before the request itself. */
const OPENING = `(?:${words(
  'halo', 'hai', 'hi', 'hello', 'hey', 'mimo', 'min', 'kak', 'tolong', 'tlg', 'tolongin', 'please', 'pls', 'coba', 'bantu', 'bantuin', 'help', 'bisa', 'boleh', 'can', 'could', 'you',
  'aku', 'saya', 'gue', 'gw', 'kami', 'kita', 'i', 'me', 'lagi', 'mau', 'pengen', 'pengin', 'ingin', 'dong', 'yuk', 'ayo',
)} )*`
const ASK = words(
  'cari', 'cri', 'cariin', 'carikan', 'nyari', 'mencari', 'kasih', 'kasi', 'ksh', 'kasihin', 'berikan', 'beri', 'bagi', 'minta', 'mnta', 'butuh', 'perlu', 'bikin', 'bikinin', 'bikinkan', 'buat', 'buatin', 'buatkan',
  'susun', 'susunin', 'susunkan', 'rekomendasi', 'rekomendasiin', 'rekomendasikan', 'saran', 'saranin', 'sarankan', 'usul', 'usulan', 'usulkan', 'ada', 'mau', 'pengen',
  'give', 'find', 'get', 'suggest', 'need', 'want', 'show', 'any', 'list', 'generate', 'recommend',
)
/** Words that may stand between the request and what is asked for. */
const BETWEEN = `(?:${words(
  NUMBER, 'aku', 'saya', 'gue', 'gw', 'kita', 'kami', 'dong', 'ya', 'beberapa', 'banyak', 'contoh', 'daftar', 'list', 'lagi', 'baru', 'tau', 'tahu', 'satu', 'dua', 'tiga', 'lima', 'sepuluh',
  'me', 'us', 'some', 'a', 'few', 'of', 'new', 'fresh', 'good', 'more', 'ten', 'five', 'my',
)} )*`
const IDEA = words('ide', 'idee', 'ide2', 'ide ide', 'ide2an', 'inspirasi', 'topik', 'tema')
const CONTENT = words('konten', 'kontn', 'content', 'posting', 'postingan', 'post', 'feed', 'feeds', 'reels', 'carousel', 'ngonten')
const IDEA_TO_CONTENT = `(?:${words(NUMBER, 'baru', 'gak', 'ga', 'nggak', 'ngga', 'dong', 'buat', 'untuk', 'utk', 'bikin')} )*`
const CONTENT_IDEAS_EN = '(?:(?:instagram|ig|social media|content|post|posts|carousel|reels?|feed) )+ideas?'
const ADVICE = words('rekomendasi', 'rekomendasiin', 'rekomendasikan', 'rekomen', 'saran', 'saranin', 'sarankan', 'usul', 'usulan', 'usulkan', 'referensi', 'recommend', 'suggest')
const POSTED = words('diposting', 'diposting(?:in|kan)', 'dipost', 'diupload', 'diunggah', 'dikontenin', '(?:di(?:bikin|buat|jadikan|jadiin)|jadi) (?:konten|postingan)')
const IDEAS_FOR_CONTENT_EN = 'ideas? for (?:my |our )?(?:next )?(?:instagram|ig|content|posts?|carousels?|feed)'

/** A text that teaches or tells something is a topic, whatever it is about: "cara cari ide konten". */
const TEACHES = new RegExp(`^(?:${NUMBER} )?${words(
  'cara', 'tips', 'trik', 'panduan', 'langkah', 'kesalahan', 'alasan', 'kenapa', 'mengapa', 'pentingnya', 'manfaat', 'bedanya', 'perbedaan', 'apa itu', 'apa bedanya', 'rahasia', 'stop', 'jangan',
  'how', 'why', 'what is', 'what are', 'ways', 'steps', 'mistakes', 'reasons', 'the', 'stop', "don't",
)}\\b`)
/** "Buatkan carousel 10 ide konten" says what to make. */
const MAKES_ONE = new RegExp(`^${OPENING}(?:buat|buatin|buatkan|bikin|bikinin|bikinkan|make|create) (?:1 |satu |sebuah |a |an |one )?(?:konten|carousel|postingan|posting|post|slide)\\b(?! apa)`)
/** "Cari ide konten itu susah? Ini caranya" goes on as an article does. */
const TELLS = /\b(itu|ini|susah|sulit|caranya|begini|ternyata|bukan|is hard|are not|aren't|here's|here is)\b/

const ASKS_IDEAS = [
  // cari 10 ide konten, kasih ide postingan dong, ada ide gak buat konten kopi, rekomendasi topik konten
  `^${OPENING}${ASK} ${BETWEEN}${IDEA} ${IDEA_TO_CONTENT}${CONTENT}\\b`,
  // kasih ide dong, minta 5 ide buat besok: nothing says what the ideas are of
  `^${OPENING}${ASK} ${BETWEEN}ide(?: (?:baru|dong|donk|ya|lagi))*(?: (?:buat|untuk) (?:hari ini|besok|minggu ini|minggu depan|bulan ini|bulan depan))?(?: (?:dong|donk|ya))*$`,
  // cari ide buat jualan, carikan aku ide untuk toko minggu ini; "kasih ide menu sarapan" says what it is about
  `^${OPENING}${ASK} ${BETWEEN}${words('ide', 'idee', 'ide2', 'inspirasi')} (?:buat|untuk|utk) `,
  `^${OPENING}${ASK} ${BETWEEN}ideas? for `,
  // 10 ide konten, ide konten buat warung kopi, 7 ide caption jualan, whatever follows
  `^(?:${NUMBER} )?${IDEA} ${IDEA_TO_CONTENT}(?:${CONTENT}|caption)\\b`,
  `^(?:${NUMBER} )?(?:${CONTENT_IDEAS_EN}|${IDEAS_FOR_CONTENT_EN}|caption ideas)\\b`,
  // minta rekomendasi konten buat warung kopi, saran postingan dong
  `^${OPENING}(?:${ASK} )?${BETWEEN}${ADVICE} ${BETWEEN}${CONTENT}\\b`,
  // cari konten buat minggu ini
  `^${OPENING}${words('cari', 'cariin', 'carikan', 'nyari', 'mencari', 'find')} ${BETWEEN}${CONTENT}\\b`,
  // apa ya yang bagus diposting, konten apa yang cocok buat cafe
  `^${OPENING}apa\\b.* ${POSTED}\\b`,
  `^${OPENING}${CONTENT} (?:apa|apaan)\\b`,
  // carikan topik yang lagi rame, riset tren konten minggu ini
  `^${OPENING}${ASK} ${BETWEEN}(?:ide|topik|tema) (?:yg|yang) (?:lagi |sedang )?(?:tren|trend|trending|viral|rame|ramai)\\b`,
  `^${OPENING}(?:riset|cari|cek) (?:tren|trend) (?:${CONTENT}|ig|instagram|tiktok)\\b`,
  // bingung mau posting apa hari ini
  `\\b(?:mau|harus|enaknya|bagusnya|baiknya) (?:posting|post|upload|unggah|ngonten|(?:bikin|buat) (?:konten|postingan)) apa\\b`,
  // apa yg lagi tren di ig skrg
  `^${OPENING}apa (?:aja |saja |sih )?(?:yg|yang) (?:lagi |sedang )?(?:tren|trend|trending|viral|rame|ramai)\\b.*\\b(?:ig|instagram|tiktok|sosmed|medsos)\\b`,
  `^${OPENING}(?:brainstorm|brainstorming)(?: ide)? ${CONTENT}\\b`,
  `^${OPENING}${ASK} ${BETWEEN}(?:content pillars?|pilar konten|kalender konten|rencana konten|strategi konten|content calendar|content plan)\\b`,
  // lihat konten saya yg paling ramai terus kasih ide baru
  `^${OPENING}(?:lihat|liat|cek|analisa|analisis) (?:konten|postingan|akun|insight) (?:saya|aku|gue|gw|kami|kita)\\b.*\\bide\\b`,
  `^${OPENING}${ASK} ${BETWEEN}(?:${CONTENT_IDEAS_EN}|${IDEAS_FOR_CONTENT_EN})\\b`,
  '\\bwhat (?:should|can|do) (?:i|we) post\\b',
  "^what(?:'s| is) trending on (?:ig|instagram|tiktok)\\b",
].map((source) => new RegExp(source))

const LOOK_INTO = words('cari tau', 'cari tahu', 'riset', 'risetin', 'pelajari', 'pelajarin', 'analisa', 'analisain', 'analisis', 'cek', 'cekin', 'lihat', 'liat', 'intip', 'pantau', 'kepoin', 'bandingkan', 'research', 'analyze', 'analyse', 'check', 'study', 'spy on')
const RIVAL = '(?:kompetitor|kompetitorku|competitor|competitors|saingan|sainganku|pesaing|pesaingku)'
const ASKS_COMPETITORS = [
  // riset kompetitor saya, analisa saingan saya dong; "riset kompetitor sebelum buka cafe" is a topic
  `^${OPENING}${LOOK_INTO} (?:akun |ig |instagram |konten |my |our )*${RIVAL}(?: (?:saya|aku|gue|gw|kami|kita|sebelah|terdekat|dong|donk|ya|accounts?)\\b.*)?$`,
  // riset akun @kopikenangan
  `^${OPENING}${LOOK_INTO} (?:akun |ig |instagram |konten |kompetitor |saingan )*@[\\w.]+`,
].map((source) => new RegExp(source))

export function ideaRequest(text: string): IdeaRequest | null {
  const trimmed = text.trim()
  if (trimmed.length > LONGEST || trimmed.includes('\n')) return null
  const plain = trimmed.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}@'._]+/gu, ' ').replace(/[._]+(?= |$)/g, '').trim()
  if (TEACHES.test(plain) || MAKES_ONE.test(plain)) return null
  if (ASKS_COMPETITORS.some((rule) => rule.test(plain))) return 'competitors'
  return !TELLS.test(plain.replace(/\b(hari|minggu|bulan|tahun) ini\b/g, '$1')) && ASKS_IDEAS.some((rule) => rule.test(plain)) ? 'ideas' : null
}
