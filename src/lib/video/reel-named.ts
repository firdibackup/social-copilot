/** What a sentence names that a picture can't be taken for unless something says so: this fish, this concert, this mural. */
export const NAMED_KINDS = ['jenis', 'acara', 'tempat', 'karya'] as const
export interface Named {
  /** Every way it may be written under a picture: "ikan tenggiri", "mackerel", "Scomberomorus commerson". */
  names: string[]
  kind: (typeof NAMED_KINDS)[number]
}

const plain = (text: string) => ` ${text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
/** Whether the text has one of these names as whole words. */
export const saysName = (text: string, { names }: Pick<Named, 'names'>): boolean => names.some((name) => plain(name).trim() !== '' && plain(text).includes(plain(name)))

/**
 * What a picture may be for a scene that names something: 'exact' when its caption or what is legible in it says so.
 * Without that, another kind of fish is never shown, and any other event, place or work only in general, under words on
 * the screen that don't name it.
 */
export function standsFor(named: Named | null, evidence: string, onScreen: string): 'exact' | 'general' | 'no' {
  if (!named || saysName(evidence, named)) return 'exact'
  return named.kind === 'jenis' || saysName(onScreen, named) ? 'no' : 'general'
}

/** What a dish is called by; the word after it says which one: "dimsum mentai", "nasi tempong", "es teler". */
const DISHES = /^(?:nasi|mi|mie|bakmi|bihun|kwetiau|soto|sop|sup|sate|bakso|dimsum|siomay|pempek|ayam|bebek|ikan|gulai|rendang|gudeg|rawon|pecel|bubur|lontong|ketupat|martabak|seblak|sambal|roti|kue|bolu|donat|cake|pizza|burger|kopi|teh|es|jus)$/
/** Words after it that say something about the dish instead of naming another one. */
const TELLS = /^(?:naik|turun|laris|murah|mahal|enak|favorit|baru|ini|itu|dan|atau|di|dari|untuk|dengan|jadi|paling|lebih|makin|tetap|bisa|siap|segar|hangat|panas|manis|legendaris|terlaris|terbaik|terenak|bikin|cocok|buatan|khas|serba|satu|dua|tiga)$/
/** Whether a title names one dish and the source of the picture only something else of that sort: plain dimsum under "Dimsum mentai". */
export function otherDish(onScreen: string, evidence: string): boolean {
  const [dish, which] = plain(onScreen).trim().split(' ')
  if (!which || !DISHES.test(dish) || TELLS.test(which) || /\d/.test(which)) return false
  return saysName(evidence, { names: [dish] }) && !saysName(evidence, { names: [which] })
}

const KEYS = 'di|ke|in|at|near|kabupaten|kota|kecamatan|desa|kelurahan|provinsi|pabrik|pelabuhan|pantai|pasar|stasiun|bandara|kawasan|wilayah'
const RUN = String.raw`\p{Lu}\p{Ll}[\p{L}'-]*(?:[ ]\p{Lu}\p{Ll}[\p{L}'-]*){0,4}`
const PLACES = new RegExp(String.raw`(?<!\p{L})(?:${KEYS.replace(/(?<=^|\|)(\w)/g, (first) => `[${first}${first.toUpperCase()}]`)}) (${RUN}(?:, ${RUN})*)`, 'gu')
/** "Jawa Tengah" is one name; "Pabrik Teh Hitam Kaligua" is told apart by its last word. */
const HALF = /^(?:tengah|barat|timur|utara|selatan|tenggara|pusat|baru|raya|besar|kidul|city|island|street)$/i
const NOWHERE = /^(?:indonesia|utama|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|senin|selasa|rabu|kamis|jumat|sabtu|minggu)$/i

/** The places the news happens in, by the word that tells them apart: "Kaligua", "Brebes", "Jawa Tengah". */
export function placesIn(news: string): string[] {
  const names = [...news.matchAll(PLACES)].flatMap(([, run]) => run.split(', ')).map((run) => {
    const words = run.split(' ')
    return words.slice(HALF.test(words.at(-1)!) ? -2 : -1).join(' ')
  })
  return [...new Set(names)].filter((name) => name.length > 3 && !NOWHERE.test(name) && !HALF.test(name) && !news.includes(` ${name.toLowerCase()}`))
}

/** Whether words on the screen name a place that nothing says this picture was taken in. */
export function namesElsewhere(onScreen: string, evidence: string, places: readonly string[]): boolean {
  const at = (name: string) => plain(onScreen).indexOf(plain(name))
  const [first] = places.filter((name) => at(name) >= 0).sort((a, b) => at(a) - at(b))
  return first !== undefined && !saysName(evidence, { names: [first] })
}

/** Whether the source says this is a picture of exactly this product: every word of its name, however it is spaced ("CT 125"). */
export function showsProduct(evidence: string, product: string): boolean {
  const said = plain(evidence)
  const joined = said.replace(/ /g, '')
  const words = plain(product).trim().split(' ').filter(Boolean)
  return words.length > 0 && words.every((word) => (/\d/.test(word) ? joined.includes(word) : said.includes(` ${word} `)))
}

/** Whether a title on the screen tells anything of its own: a number, or a name the news writes with a capital letter. */
export function tellsFact(title: string, news: string): boolean {
  const small = plain(news.replace(/(?<!\p{L})\p{Lu}[\p{L}\p{N}]*/gu, ' '))
  return /\d/.test(title) || (title.match(/(?<!\p{L})\p{Lu}[\p{L}\p{N}]*/gu) ?? []).some((word) =>
    word.length > 1 && !small.includes(plain(word)) && new RegExp(`[\\p{Ll},] ${word}(?![\\p{L}\\p{N}])`, 'u').test(news))
}

/** What tells a photo of one occasion from another: a cup final is no concert, though both fill the same stadium. */
const OCCASIONS = [
  /(?<!\p{L})(?:sepak ?bola|football|soccer|futsal|badminton|bulu ?tangkis|bola basket|basketball|bola voli|volleyball|fifa|uefa|afc|piala|(?:world|asean|asian|aff) cup|liga|league|kualifikasi|qualifiers?|turnamen|tournament|timnas|national team|pertandingan|match|olimpiade|olympics?|sea games|asian games|marathon|maraton)(?!\p{L})/iu,
  /(?<!\p{L})(?:konser|concerts?|tur dunia|world tour)(?!\p{L})/iu,
  /(?<!\p{L})(?:demonstrasi|unjuk rasa|demonstrations?|protests?|kampanye)(?!\p{L})/iu,
]
/** Whether the source says this is a photo of a kind of occasion the news is not about. */
export const otherOccasion = (evidence: string, news: string): boolean => OCCASIONS.some((kind) => kind.test(evidence.replace(/_/g, ' ')) && !kind.test(news))

export function readNamed(value: unknown): Named | null {
  const row = (value && typeof value === 'object' ? value : {}) as { nama?: unknown; jenis?: unknown }
  const names = (Array.isArray(row.nama) ? row.nama : [row.nama]).map((name) => String(name ?? '').trim()).filter((name) => name.length > 2).slice(0, 6)
  const kind = NAMED_KINDS.find((one) => one === row.jenis)
  return kind && names.length ? { names, kind } : null
}
