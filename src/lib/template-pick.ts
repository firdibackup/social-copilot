/*
 * "Biar AI pilih": the set that suits an idea, by Design's map (Shared/carousely/desain/ide-konten/peta-template.json,
 * 14 Dec 2026). The idea's wording names its shape first (a list of tips, a promo, a quote, figures); else where it
 * came from does (a news story, a sales moment); else it is a list. Each shape has a first and a second set: the
 * second when the account's last template draft already used the first, so two posts in a row don't look alike.
 */

export type IdeaShape = 'berita' | 'data' | 'langkah' | 'promo' | 'produk' | 'kutipan' | 'cerita' | 'sorotan' | 'ucapan' | 'kilas'

export const SHAPE_SETS: Readonly<Record<IdeaShape, readonly [string, string]>> = {
  berita: ['kabar-terkini', 'sorot-malam'],
  data: ['angka-bicara', 'kartu-kaca'],
  langkah: ['daftar-rapi', 'kartu-kaca'],
  promo: ['label-tegas', 'etalase-produk'],
  produk: ['etalase-produk', 'label-tegas'],
  kutipan: ['kutipan-tokoh', 'editorial-serif'],
  cerita: ['editorial-serif', 'foto-belah'],
  sorotan: ['sorot-malam', 'label-tegas'],
  ucapan: ['editorial-serif', 'sorot-malam'],
  kilas: ['foto-belah', 'sorot-malam'],
}

/** The kinds the owner picks from (Berita, Tips…), in the order shown, each with the idea shapes it covers, its usual one first. */
export const KIND_SHAPES = {
  berita: ['berita'],
  tips: ['langkah'],
  promo: ['promo', 'produk'],
  data: ['data'],
  kutipan: ['kutipan'],
  cerita: ['cerita', 'ucapan', 'kilas'],
} as const satisfies Record<string, readonly IdeaShape[]>
/**
 * Kinds that are a line of business rather than a use (set 3, 21 Dec 2026: Olahraga, Berita & media), shown after the
 * others. Picked, Biar AI pilih stays among that field's sets, choosing by the idea's shape there.
 */
export const FIELD_SETS = {
  olahraga: {
    berita: ['berita-bola', 'laga-esport'],
    data: ['laga-esport', 'berita-bola'],
    langkah: ['gym-baja', 'lari-pagi'],
    promo: ['arena-lime', 'klub-bara'],
    produk: ['arena-lime', 'lari-pagi'],
    kutipan: ['profil-juara', 'klub-bara'],
    cerita: ['profil-juara', 'klub-bara'],
    sorotan: ['laga-esport', 'berita-bola'],
    ucapan: ['profil-juara', 'arena-lime'],
    kilas: ['profil-juara', 'berita-bola'],
  },
  media: {
    berita: ['kabar-kilat', 'koran-pagi'],
    data: ['data-bicara', 'pasar-hari-ini'],
    langkah: ['kabar-kota', 'sorot-navy'],
    promo: ['tekno-rilis', 'kabar-kota'],
    produk: ['tekno-rilis', 'pasar-hari-ini'],
    kutipan: ['sorot-navy', 'koran-pagi'],
    cerita: ['lensa-jelajah', 'koran-pagi'],
    sorotan: ['kabar-kilat', 'tekno-rilis'],
    ucapan: ['lensa-jelajah', 'sorot-navy'],
    kilas: ['koran-pagi', 'lensa-jelajah'],
  },
} as const satisfies Record<string, Record<IdeaShape, readonly [string, string]>>
export type TemplateField = keyof typeof FIELD_SETS
export type TemplateKind = keyof typeof KIND_SHAPES | TemplateField
export const TEMPLATE_KINDS = [...Object.keys(KIND_SHAPES), ...Object.keys(FIELD_SETS)] as TemplateKind[]
export const isTemplateKind = (value: unknown): value is TemplateKind => (TEMPLATE_KINDS as readonly unknown[]).includes(value)
export const isTemplateField = (kind: TemplateKind): kind is TemplateField => kind in FIELD_SETS

/** The shape Biar AI pilih designs for: the idea's own, unless the owner picked a kind that doesn't cover it. */
export function shapeInKind(shape: IdeaShape, kind: TemplateKind | null): IdeaShape {
  if (!kind || isTemplateField(kind)) return shape
  const shapes: readonly IdeaShape[] = KIND_SHAPES[kind]
  return shapes.includes(shape) ? shape : shapes[0]
}

// Sports wording, Indonesian and English. Words that are as often about something else (klub, pemain, main) stay out.
const SPORT = /\b(sepak ?bola|futsal|liga|gol|atlet|olahraga|turnamen|pertandingan|basket|voli|bulu ?tangkis|badminton|tenis|padel|maraton|marathon|lari pagi|gym|fitnes|fitness|angkat beban|e-?sports?|football|soccer|league|tournament|athletes?|sports?|workout)\b/i

/** The field a topic is about when the owner picked no kind: sports wording takes the Olahraga sets. */
export const topicField = (text: string): TemplateField | null => (SPORT.test(text) ? 'olahraga' : null)

/** The two sets Biar AI pilih takes in turn for this shape: within a picked field its own, else within the kind's shapes. */
export function shapePair(shape: IdeaShape, kind: TemplateKind | null): readonly [string, string] {
  return kind && isTemplateField(kind) ? FIELD_SETS[kind][shape] : SHAPE_SETS[shapeInKind(shape, kind)]
}

// Design's DETEKSI rules, the title first (its "angle"), then the brief and script (its "ringkasan").
const LIST = /^\s*(\d+|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|two|three|four|five|six|seven)\s+(cara|tips?|langkah|alasan|hal|ide|trik|kesalahan|rekomendasi|ways?|steps?|reasons?|ideas?|mistakes?)\b/i
const PROMO = /\b(promo|diskon|gratis|potongan|cashback|paket|bundling|flash ?sale|discount|free|sale)\b/i
const QUOTE = /[“"][^”"]{12,}[”"]/
const FIGURES = /\d+([.,]\d+)?\s*(%|persen|juta|miliar|triliun|ribu|percent|million|billion)/i
const NEWS = /^(Ide ini dari berita|This idea comes from a)/
// A news brief quotes the headline and the credit line itself; only its summary says what the story is.
const NEWS_SUMMARY = /(?:Ringkasan|Summary):\s*([\s\S]*?)\s*(?:Pakai hanya|Use only|$)/
const MOMENT = /^(Momen jualan|Sales moment):\s*([^,]+)/
// Moments that are greetings or looking back rather than selling (Design's MOMEN map, by name).
const GREETING = /(natal|christmas|tahun baru|new year|idul|eid|imlek|lunar|ramadan|valentine|hari ibu|mother|perempuan|women|kartini|guru|teacher)/i
const LOOKBACK = /(kemerdekaan|independence|sumpah pemuda|youth pledge|malam tahun baru|new year's eve)/i
const STORY = /(batik|pendidikan|education|hari anak|children)/i

export interface PickInput {
  /** The idea's title or the owner's topic. */
  title: string
  /** The facts an idea was written from (a news story, a sales moment), or ''. */
  brief?: string
  /** The script's text, when it is written. */
  script?: string
  /** The set the account's last template draft used. */
  lastSlug?: string | null
}

export function ideaShape({ title, brief = '', script = '' }: PickInput): IdeaShape {
  if (LIST.test(title)) return 'langkah'
  const moment = MOMENT.exec(brief)
  const news = NEWS.test(brief)
  const summary = news ? (NEWS_SUMMARY.exec(brief)?.[1] ?? '') : brief
  if (PROMO.test(title) || (moment && PROMO.test(moment[2]))) return 'promo'
  if (QUOTE.test(summary) || QUOTE.test(title)) return 'kutipan'
  if (moment) {
    // A moment's own name says it before figures in the text can (a date reads as a number).
    if (LOOKBACK.test(moment[2])) return 'kilas'
    if (GREETING.test(moment[2])) return 'ucapan'
    if (STORY.test(moment[2])) return 'cerita'
    return 'promo'
  }
  if (FIGURES.test(news ? summary : `${title}\n${script}`)) return 'data'
  if (news) return 'berita'
  return 'langkah'
}

/** The set "Biar AI pilih" uses for this idea. */
export function pickTemplate(input: PickInput): string {
  const [first, second] = shapePair(ideaShape(input), topicField(input.title))
  return input.lastSlug === first ? second : first
}

const NEWS_SOURCE = /^(?:Ide ini dari berita|This idea comes from a) (.+?) (?:story )?\(/

/** The outlet a news idea came from (its brief names it), which the carousel must credit; null for other ideas. */
export function newsSource(brief: string): string | null {
  return NEWS_SOURCE.exec(brief)?.[1]?.trim() || null
}

/** Boost FYP's set for "Biar AI pilih": a news layout with a photo on the cover and on the inner slides. */
export const BOOST_TEMPLATE = 'kabar-terkini'
/**
 * Slides of a template carousel whose script the AI writes from a story or a typed topic: as many as the content needs
 * (the owner's decision of 2026-12-16). Buat shows the price of both ends before the length is known.
 */
export const AUTO_SLIDES = { min: 3, max: 6 } as const
