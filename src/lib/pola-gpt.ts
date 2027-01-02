/**
 * Pola desain ala ChatGPT (SPEK-POLA-GPT.md): the fixed carousel layout of a Desain AI post that follows no design of
 * the owner's (Otomatis without own carousels, or Tanpa acuan). Text comes in labelled parts checked against limits,
 * colours are computed from the post's palette, and every slide gets the same prompt template.
 *
 * The parts travel in the slide's headline (post_slides.headline) as lines with markers, so retries, the editor and
 * old code keep working without a migration: `# ` a headline line, `* ` the highlight, `## ` the subheadline,
 * `1. ` a step, `- ` a point of the owner's script, `-> ` the button, any other line the body.
 */
import type { ContentLanguage } from './ai-language'
import type { BrandColor, ColorRole, SlideRole } from './brand-options'
import type { DesignStyleId } from './design-styles'
import type { TextDensity } from './density-options'
import { POLA_PHOTO_LINES, POLA_TEMPLATES } from './pola-templates'
import { BULLET, clip, type ScriptSlide } from './script-options'

export interface PolaParts {
  /** The headline's lines, as the writer broke them. */
  judul: string[]
  /** Cover only: the promise in the highlight box. */
  sorotan: string
  /** Inner and CTA slides. */
  subjudul: string
  /** The cover's supporting line, or the body of an inner or CTA slide. */
  isi: string
  langkah: string[]
  /** The points of the owner's own script (exactParts), without a number. */
  butir?: string[]
  /** CTA only: the button label. */
  tombol: string
}

export const EMPTY_PARTS: PolaParts = { judul: [], sorotan: '', subjudul: '', isi: '', langkah: [], tombol: '' }

const STEP = /^(\d+)\.\s+/

/** The parts as the slide's stored headline. */
export function composeParts(parts: PolaParts): string {
  const line = (value: string) => value.replace(/\s+/g, ' ').trim()
  return [
    ...parts.judul.map(line).filter(Boolean).map((value) => `# ${value}`),
    ...(line(parts.sorotan) ? [`* ${line(parts.sorotan)}`] : []),
    ...(line(parts.subjudul) ? [`## ${line(parts.subjudul)}`] : []),
    // A body that starts like a marker would read back as one.
    ...(line(parts.isi) ? [line(parts.isi).replace(/^(#+|\*|->|-|\d+\.)\s+/, '')] : []),
    ...parts.langkah.map(line).filter(Boolean).map((value, index) => `${index + 1}. ${value}`),
    ...(parts.butir ?? []).map(line).filter(Boolean).map((value) => `- ${value}`),
    ...(line(parts.tombol) ? [`-> ${line(parts.tombol)}`] : []),
  ].join('\n')
}

/** The parts of a pola headline; null for any other headline (no `# ` line), which keeps the old prompt. */
export function parseParts(headline: string): PolaParts | null {
  const lines = headline.split('\n').map((line) => line.trim()).filter(Boolean)
  if (!lines.some((line) => line.startsWith('# '))) return null
  const parts: PolaParts = { ...EMPTY_PARTS, judul: [], langkah: [] }
  const body: string[] = []
  for (const line of lines) {
    if (line.startsWith('## ')) parts.subjudul = line.slice(3).trim()
    else if (line.startsWith('# ')) parts.judul.push(line.slice(2).trim())
    else if (line.startsWith('* ')) parts.sorotan = line.slice(2).trim()
    else if (line.startsWith('-> ')) parts.tombol = line.slice(3).trim()
    else if (line.startsWith('- ')) parts.butir = [...(parts.butir ?? []), line.slice(2).trim()]
    else if (STEP.test(line)) parts.langkah.push(line.replace(STEP, '').trim())
    else body.push(line)
  }
  parts.isi = body.join(' ')
  return parts
}

/** A pola headline's stored length limit: its parts are limited one by one, so it may pass the 300 of other slides. */
export const POLA_HEADLINE_MAX = 600

/** The text a pola headline puts on the slide, without markers: for the slide editor and the edit prompt. */
export function plainText(headline: string): string {
  const parts = parseParts(headline)
  if (!parts) return headline
  return [
    parts.judul.join('\n'),
    parts.sorotan,
    parts.subjudul,
    parts.isi,
    ...parts.langkah.map((step, index) => `${index + 1}. ${step}`),
    ...(parts.butir ?? []).map((point) => `• ${point}`),
    parts.tombol,
  ].filter(Boolean).join('\n')
}

// ---------- text limits (spec section 4) ----------

interface Limit {
  words: number
  chars: number
}

interface HeadlineLimit extends Limit {
  /** Characters per line. */
  line: number
  lines: [number, number]
}

interface RoleLimits {
  judul: HeadlineLimit
  sorotan?: Limit
  subjudul?: Limit
  /** The cover's supporting line, else the body. */
  isi: Limit
  langkah?: Limit
  tombol?: Limit
  /** Words on the whole slide. */
  total: number
}

const STEP_LIMIT: Limit = { words: 8, chars: 40 }
const SUBHEAD: Limit = { words: 12, chars: 70 }

export const PART_LIMITS: Record<SlideRole, RoleLimits> = {
  cover: { judul: { words: 12, chars: 55, line: 13, lines: [3, 5] }, sorotan: { words: 5, chars: 18 }, isi: { words: 16, chars: 95 }, total: 30 },
  isi: { judul: { words: 5, chars: 22, line: 10, lines: [1, 2] }, subjudul: SUBHEAD, isi: { words: 14, chars: 80 }, langkah: STEP_LIMIT, total: 45 },
  cta: { judul: { words: 5, chars: 26, line: 12, lines: [1, 2] }, subjudul: SUBHEAD, isi: { words: 25, chars: 150 }, langkah: STEP_LIMIT, tombol: { words: 4, chars: 24 }, total: 45 },
}

/** Padat and Ringkas leave the inner slides' body out; Seimbang keeps it to one line; Lengkap allows two and five steps. */
const BODY_BY_DENSITY: Record<TextDensity, Limit | null> = {
  padat: null,
  ringkas: null,
  seimbang: { words: 8, chars: 45 },
  lengkap: { words: 14, chars: 80 },
}

/** An inner slide always has 2 steps or more (QA round 2: the step box is part of the fixed layout); CTA steps stay optional. */
export const maxSteps = (density: TextDensity) => (density === 'lengkap' ? 4 : 3)

const words = (value: string) => value.split(/\s+/).filter(Boolean).length
const chars = (value: string) => Array.from(value).length

/** The limit of a slide's body: an inner slide's follows the density. */
function bodyLimit(role: SlideRole, density: TextDensity): Limit | null {
  return role === 'isi' ? BODY_BY_DENSITY[density] : PART_LIMITS[role].isi
}

const totalWords = (parts: PolaParts) =>
  [...parts.judul, parts.sorotan, parts.subjudul, parts.isi, ...parts.langkah, parts.tombol].reduce((sum, part) => sum + words(part), 0)

/** What breaks the limits, in Indonesian for the writer's one rewrite; empty when the slide fits. */
export function checkParts(role: SlideRole, parts: PolaParts, density: TextDensity): string[] {
  const limits = PART_LIMITS[role]
  const issues: string[] = []
  const over = (name: string, value: string, limit: Limit) => {
    if (words(value) > limit.words || chars(value) > limit.chars) {
      issues.push(`${name} "${value}" terlalu panjang (maks ${limit.words} kata, ${limit.chars} karakter)`)
    }
  }
  const [fewest, most] = limits.judul.lines
  if (parts.judul.length < fewest || parts.judul.length > most) issues.push(`judul harus ${fewest === most ? fewest : `${fewest}–${most}`} baris (sekarang ${parts.judul.length})`)
  for (const line of parts.judul) {
    if (chars(line) > limits.judul.line) issues.push(`baris judul "${line}" lebih dari ${limits.judul.line} karakter`)
  }
  over('judul', parts.judul.join(' '), limits.judul)
  if (role === 'cover' && !parts.sorotan) issues.push('sorotan kosong')
  if (limits.sorotan) over('sorotan', parts.sorotan, limits.sorotan)
  if (limits.subjudul) {
    if (!parts.subjudul) issues.push('subjudul kosong')
    over('subjudul', parts.subjudul, limits.subjudul)
  }
  const body = bodyLimit(role, density)
  if (body) over(role === 'cover' ? 'kalimat pendukung' : 'isi', parts.isi, body)
  else if (parts.isi) issues.push('isi harus kosong untuk kepadatan ini')
  if (limits.langkah) {
    if (parts.langkah.length > maxSteps(density)) issues.push(`langkah paling banyak ${maxSteps(density)} (sekarang ${parts.langkah.length})`)
    if (role === 'isi' && parts.langkah.length < 2) issues.push(`slide isi wajib 2–${maxSteps(density)} langkah bernomor (sekarang ${parts.langkah.length})`)
    else if (parts.langkah.length === 1) issues.push('langkah harus 0 atau minimal 2')
    parts.langkah.forEach((step, index) => over(`langkah ${index + 1}`, step, limits.langkah!))
  }
  if (role === 'cta' && !parts.tombol) issues.push('tombol kosong')
  if (limits.tombol) over('tombol', parts.tombol, limits.tombol)
  const total = totalWords(parts)
  if (total > limits.total) issues.push(`total ${total} kata, maks ${limits.total}`)
  return issues
}

/** Text cut to a limit: at the last sentence that fits, else the last whole word. */
function fitText(value: string, limit: Limit): string {
  const list = value.split(/\s+/).filter(Boolean)
  const byWords = list.length > limit.words ? list.slice(0, limit.words).join(' ') : value
  return clip(byWords, limit.chars)
}

/**
 * A slide's parts within its limits after the rewrite: parts the role doesn't have are dropped, long ones are cut,
 * extra steps and headline lines left out, and an overfull slide loses its body, then its last steps.
 */
export function fitParts(role: SlideRole, parts: PolaParts, density: TextDensity): PolaParts {
  const limits = PART_LIMITS[role]
  const body = bodyLimit(role, density)
  const fitted: PolaParts = {
    judul: parts.judul.slice(0, limits.judul.lines[1]),
    sorotan: limits.sorotan ? fitText(parts.sorotan, limits.sorotan) : '',
    subjudul: limits.subjudul ? fitText(parts.subjudul, limits.subjudul) : '',
    isi: body ? fitText(parts.isi, body) : '',
    langkah: limits.langkah ? parts.langkah.slice(0, maxSteps(density)).map((step) => fitText(step, limits.langkah!)) : [],
    tombol: limits.tombol ? fitText(parts.tombol, limits.tombol) : '',
  }
  const headline = fitText(fitted.judul.join(' '), limits.judul)
  // A headline over its total keeps its own line breaks up to the words that fit.
  if (headline !== fitted.judul.join(' ')) {
    let left = words(headline)
    fitted.judul = fitted.judul.flatMap((line) => {
      const kept = line.split(/\s+/).filter(Boolean).slice(0, Math.max(0, left))
      left -= kept.length
      return kept.length > 0 ? [kept.join(' ')] : []
    })
  }
  if (totalWords(fitted) > limits.total) fitted.isi = ''
  while (totalWords(fitted) > limits.total && fitted.langkah.length > 2) fitted.langkah = fitted.langkah.slice(0, -1)
  return fitted
}

// ---------- the owner's own script ----------

/** Headline line widths to try, the role's own first: the type gets smaller as the line gets longer. */
const SCRIPT_LINES = [14, 16, 18, 20, 22, 24]
const HEADLINE_PX: Record<SlideRole, number> = { cover: 100, isi: 110, cta: 100 }
/** Height for the headline in px: the cover has the whole column, other slides stop where the illustration does. */
const HEADLINE_ROOM: Record<SlideRole, number> = { cover: 480, isi: 330, cta: 330 }

/** The headline's type size for its longest line: the spec's own size while it keeps to the spec's limit. */
function headlinePx(role: SlideRole, judul: string[]): number {
  const { line } = PART_LIMITS[role].judul
  return Math.round((HEADLINE_PX[role] * line) / Math.max(line, ...judul.map(chars)))
}

function wrap(value: string, width: number): string[] {
  const rows: string[] = []
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const row = rows.at(-1)
    if (row !== undefined && chars(row) + 1 + chars(word) <= width) rows[rows.length - 1] = `${row} ${word}`
    else rows.push(word)
  }
  return rows
}

/** The headline in the largest type whose lines fit the column. */
function wrapHeadline(role: SlideRole, value: string): string[] {
  const widths = [PART_LIMITS[role].judul.line, ...SCRIPT_LINES].filter((width, index, all) => index === 0 || width > all[0])
  for (const width of widths) {
    const rows = wrap(value, width)
    if (Math.max(...rows.map(chars)) <= width && rows.length * headlinePx(role, rows) * 1.05 <= HEADLINE_ROOM[role]) return rows
  }
  return wrap(value, SCRIPT_LINES.at(-1)!)
}

const SENTENCE_END = /(?<=[.!?])\s+/

/**
 * A slide of a script the owner approved, word for word: the title as the headline, the body as it reads, nothing
 * added or shortened (owner, 2027-01-01: the image must say what the card says). On the cover the title's last words
 * stand in the highlight box. Every slide within the script's own limits fits; a longer one never gets here (slideIssue).
 */
export function exactParts(role: SlideRole, { title, body }: Pick<ScriptSlide, 'title' | 'body'>): PolaParts {
  const rows = body.split('\n').map((row) => row.trim()).filter(Boolean)
  // Without a title the body's first sentence leads: a pola slide needs a headline.
  let heading = title.replace(/\s+/g, ' ').trim()
  if (!heading && rows.length > 0) {
    const [first, ...rest] = rows[0].replace(BULLET, '$2').split(SENTENCE_END)
    heading = first
    rows.splice(0, 1, ...(rest.length > 0 ? [rest.join(' ')] : []))
  }
  const parts: PolaParts = { ...EMPTY_PARTS }
  const list = heading.split(' ')
  const tail = role === 'cover' && list.length >= 5 ? [list.slice(-2).join(' '), list.at(-1)!].find((value) => chars(value) <= PART_LIMITS.cover.sorotan!.chars) : undefined
  parts.sorotan = tail ?? ''
  parts.judul = wrapHeadline(role, tail ? heading.slice(0, -tail.length).trim() : heading)
  if (role === 'cover') return { ...parts, isi: rows.join(' ') }
  const points = rows.filter((row) => BULLET.test(row))
  const steps = rows.filter((row) => STEP.test(row))
  const first = rows.findIndex((row) => BULLET.test(row) || STEP.test(row))
  // A list only where it closes the body and its numbers count from 1: anything else reads in its own order as text.
  const listed = first >= 0 && (points.length === rows.length - first || (steps.length === rows.length - first && steps.every((row, index) => row.startsWith(`${index + 1}.`))))
  const prose = (listed ? rows.slice(0, first) : rows).join(' ')
  const [lead, ...rest] = prose.split(SENTENCE_END)
  const split = chars(lead) <= SUBHEAD.chars && (rest.length > 0 || listed)
  return {
    ...parts,
    subjudul: split ? lead : '',
    isi: split ? rest.join(' ') : prose,
    langkah: listed && steps.length > 0 ? steps.map((row) => row.replace(STEP, '')) : [],
    ...(listed && points.length > 0 && { butir: points.map((row) => row.replace(BULLET, '$2').trim()) }),
  }
}

/** What the writer names as each slide's 3D object. */
export const PICTURE_RULE =
  '- ilustrasi: dalam bahasa Inggris, satu benda utama yang konkret dan maksimal 2 benda kecil, tanpa teks, tanpa orang, wajah, atau tangan. Cover: benda yang menunjukkan masalah atau janji hook. Slide isi: alat atau benda kunci poin slide itu, berbeda di tiap slide isi dan berbeda dari benda cover (jangan ulang benda yang sama). CTA: keadaan berhasil, boleh benda utama cover lagi. Promo: cover dan CTA produknya sendiri (dengan label diskon 3D kalau ada diskon); slide isi benda lain yang sesuai isinya, misalnya kalender untuk tanggal atau kupon untuk cara mendapatkannya.'

/** The writer's rules for each part, from PART_LIMITS, so the prompt and the check never disagree. */
export function partRules(density: TextDensity): string {
  const cover = PART_LIMITS.cover
  const inner = PART_LIMITS.isi
  const cta = PART_LIMITS.cta
  const body = BODY_BY_DENSITY[density]
  return [
    `- Slide 1 (cover): judul hook ${cover.judul.lines[0]}–${cover.judul.lines[1]} baris pendek dipisah \\n (maks ${cover.judul.line} karakter per baris, ${cover.judul.words} kata, ${cover.judul.chars} karakter total); sorotan berisi janji singkat (maks ${cover.sorotan!.words} kata, ${cover.sorotan!.chars} karakter), misalnya "Coba 3 cara ini"; isi berisi satu kalimat pendukung (maks ${cover.isi.words} kata, ${cover.isi.chars} karakter); subjudul, langkah, dan tombol kosong. Total maks ${cover.total} kata.`,
    `- Slide isi: judul 1–${inner.judul.lines[1]} baris (maks ${inner.judul.words} kata, ${inner.judul.line} karakter per baris, ${inner.judul.chars} total), subjudul satu kalimat inti (maks ${inner.subjudul!.words} kata, ${inner.subjudul!.chars} karakter), ${body ? `isi satu kalimat (maks ${body.words} kata, ${body.chars} karakter) atau kosong` : 'isi kosong'}, lalu WAJIB 2–${maxSteps(density)} langkah bernomor: urutan cara, tips, atau poin pendek dari poin slide itu (masing-masing maks ${STEP_LIMIT.words} kata, ${STEP_LIMIT.chars} karakter; tidak boleh []). Sorotan dan tombol kosong. Total maks ${inner.total} kata.`,
    `- Slide terakhir (CTA): judul ajakan 1–${cta.judul.lines[1]} baris (maks ${cta.judul.words} kata, ${cta.judul.line} karakter per baris), subjudul (maks ${cta.subjudul!.words} kata), isi maks ${cta.isi.words} kata (${cta.isi.chars} karakter), langkah boleh 2 kalau slide ini sekaligus poin terakhir (selain itu []), tombol berisi label ajakan 2–${cta.tombol!.words} kata (maks ${cta.tombol!.chars} karakter), misalnya "Pesan sekarang". Sorotan kosong. Total maks ${cta.total} kata.`,
    '- Sentence case (bukan huruf kapital semua), tanpa emoji, tanpa tanda kutip, tanpa singkatan seperti "yg", "dgn", "utk", "&".',
    PICTURE_RULE,
  ].join('\n')
}

// ---------- colours (spec section 6, a port of pola.py's token) ----------

const rgb = (hex: string): [number, number, number] => {
  const value = hex.replace('#', '')
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16)) as [number, number, number]
}

const toHex = (channels: number[]) =>
  `#${channels.map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0').toUpperCase()).join('')}`

/** `t` of `a` and the rest of `b`, per channel. */
export const mix = (a: string, b: string, t: number) => {
  const [first, second] = [rgb(a), rgb(b)]
  return toHex(first.map((value, index) => value * t + second[index] * (1 - t)))
}

/** WCAG relative luminance. */
export const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((value) => {
    const channel = value / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

export interface PolaTokens {
  BG: string
  TEXT: string
  PRIMARY: string
  TINT: string
  DECOR: string
  ON_PRIMARY: string
  NEUTRAL: string
  SECOND: string
}

/** Used when the post has no main colour at all: the first ready palette (Biru klasik). */
const FALLBACK = { utama: '#3f72af', latar: '#f9f7f7', teks: '#112d4e' }

/**
 * The slide's colours from the post's palette, with the contrast the spec asks for: text at 7:1 to the background,
 * the main colour at 3:1 (mixed toward the text colour until it is), and labels on it at 3:1.
 */
export function polaTokens(colors: BrandColor[]): PolaTokens {
  const pick = (role: ColorRole) => colors.find((color) => color.role === role)?.hex
  const main = pick('utama') ?? pick('aksen') ?? pick('sekunder')
  const bg = (main ? pick('latar') : null) ?? (main ? '#ffffff' : FALLBACK.latar)
  const dark = luminance(bg) < 0.2
  const given = pick('teks') ?? (main ? null : FALLBACK.teks)
  const text = given && contrast(given, bg) >= 7 ? given.toUpperCase() : dark ? '#FFFFFF' : '#111111'
  const utama = main ?? FALLBACK.utama
  let primary = utama.toUpperCase()
  let t = 1
  while (contrast(primary, bg) < 3 && t > 0) {
    t = Math.round((t - 0.05) * 100) / 100
    primary = mix(utama, text, t)
  }
  const onPrimary = contrast('#FFFFFF', primary) >= 3 ? '#FFFFFF' : '#111111'
  const neutral = mix(text, bg, dark ? 0.35 : 0.22)
  const second = pick('sekunder')
  return {
    BG: bg.toUpperCase(),
    TEXT: text,
    PRIMARY: primary,
    TINT: mix(primary, bg, dark ? 0.22 : 0.14),
    DECOR: mix(primary, bg, dark ? 0.4 : 0.3),
    ON_PRIMARY: onPrimary,
    NEUTRAL: neutral,
    SECOND: second && contrast(second, primary) >= 1.4 ? second.toUpperCase() : neutral,
  }
}

// ---------- prompt (spec section 8) ----------

const TRIANGLES = 'grid of right-angled half-square triangles (4 x 4 cells of about 105 px) forming a large diagonal triangle'

/** The background motif and the 3D finish of each design style. */
export const POLA_MOTIFS: Record<DesignStyleId, { motif: string; finish: string }> = {
  minimalis: { motif: TRIANGLES, finish: 'smooth matte plastic' },
  profesional: { motif: TRIANGLES, finish: 'smooth matte plastic' },
  bold: { motif: 'one large quarter circle with two small circles', finish: 'saturated matte plastic' },
  ceria: { motif: 'cluster of six round dots of mixed sizes', finish: 'extra-rounded playful clay' },
  elegan: { motif: 'three thin concentric arc lines', finish: 'matte ceramic with fine details' },
  editorial: { motif: 'five thin stacked horizontal lines', finish: 'smooth matte plastic' },
  // Geometric like the owner's reference: leaves showed up on finance and promo posts too (QA round 2).
  natural: { motif: TRIANGLES, finish: 'clay with ceramic and light wood details' },
  tech: { motif: 'fine dot grid', finish: 'crisp matte plastic with slightly sharper edges' },
}

/** Placeholders replaced; a line with any empty placeholder is left out whole (an empty body, no steps). */
export function fillTemplate(template: string, values: Record<string, string | number>): string {
  return template
    .split('\n')
    .flatMap((line) => {
      const keys = [...line.matchAll(/\{([A-Z_]+)\}/g)].map((match) => match[1])
      if (keys.some((key) => !String(values[key] ?? '').trim())) return []
      return [keys.reduce((filled, key) => filled.replaceAll(`{${key}}`, String(values[key])), line)]
    })
    .join('\n')
}

export const POLA_FONT = 'Plus Jakarta Sans'

/** The one line slides 2..N get with the finished cover (spec section 8). */
export const MATCH_COVER =
  'Match the reference slide\'s design system exactly (colours, type, letter and word spacing, pill, buttons, dots, motif, 3D style) and keep the slide-number pill, headline start, left margin, swipe button and page dots at exactly the same positions and sizes as there. Only the content changes: draw this slide\'s own illustration as described below, not the reference slide\'s object.'
/** The same for a slide with photo boxes, whose layout is its own. */
export const MATCH_COVER_LOOK =
  'Match the reference slide\'s look exactly: background, colours, typeface, letter and word spacing, pill, swipe button, dots and motif. Take neither its layout nor its picture: where things stand on this slide is written here.'

export interface PolaSlide {
  role: SlideRole
  index: number
  total: number
  parts: PolaParts
  /** What the illustration shows (the slide's scene), or the line about the owner's product photo. */
  illustration: string
  /** How many of the owner's photos the slide shows, in boxes of their own, in place of the 3D object. */
  photos?: number
}

/** The photo boxes of a slide (1080 x 1350), in reading order, and the room that leaves for the headline. */
function photoBoxes(role: SlideRole, count: number): { boxes: string[]; textTop: number; textRoom: string } {
  const fullWidth = 'over the full width (x 84-996), at most 2 lines'
  if (count > 1) {
    const width = Math.floor((912 - 20 * (count - 1)) / count)
    const bottom = role === 'cover' ? 750 : 540
    const boxes = Array.from({ length: count }, (_, index) => `x ${84 + index * (width + 20)}-${84 + index * (width + 20) + width}, y 170-${bottom}`)
    return { boxes, textTop: 580, textRoom: fullWidth }
  }
  return role === 'cover'
    ? { boxes: ['x 84-996, y 170-750'], textTop: 790, textRoom: fullWidth }
    : { boxes: ['x 530-996, y 170-650'], textTop: 190, textRoom: 'inside x 84-490 and above y = 650, as many lines as it needs' }
}

/** The template with the lines a photo slide words differently. */
const replaceLines = (template: string, lines: Record<string, string>) =>
  template.split('\n').flatMap((line) => {
    const key = Object.keys(lines).find((start) => line.startsWith(start))
    return key === undefined ? [line] : lines[key] ? [lines[key]] : []
  }).join('\n')

export interface PolaLook {
  colors: BrandColor[]
  style: DesignStyleId
  headingFont?: string
  bodyFont?: string
  /** The logo is stamped top left afterwards: the model leaves that place empty. */
  logo: boolean
  language: ContentLanguage
}

/** The typeface line: the spec's one family, or the owner's pair. */
function fontOf({ headingFont, bodyFont }: Pick<PolaLook, 'headingFont' | 'bodyFont'>): string {
  const heading = headingFont || POLA_FONT
  return bodyFont && bodyFont !== heading ? `${heading} for the headline, highlight and buttons and ${bodyFont} for the other text` : heading
}

export const POLA_LOGO_LINE =
  'leave it as empty plain background: do not draw any logo, brand name or mark there; the brand logo is added there afterwards.'

/** The prompt of one pola slide: master, the role's layout, `extra` lines about input images, and what to avoid. */
export function buildPolaPrompt(slide: PolaSlide, look: PolaLook, extra: string[] = []): string {
  const tokens = polaTokens(look.colors)
  const { motif, finish } = POLA_MOTIFS[look.style] ?? POLA_MOTIFS.minimalis
  const { parts, role } = slide
  const steps = parts.langkah
  const points = parts.butir ?? []
  const size = headlinePx(role, parts.judul)
  const spec = size === HEADLINE_PX[role] && parts.judul.length <= PART_LIMITS[role].judul.lines[1]
  // Body text without steps, points or a button under it stands in the tinted box they would have had.
  const boxed = steps.length + points.length === 0 && !parts.tombol
  const bodyLines = role === 'cover' ? 3 : role === 'isi' ? 2 : 4
  const longBody = chars(parts.isi) > PART_LIMITS[role].isi.chars
  const photos = slide.photos ?? 0
  const places = photos > 0 ? photoBoxes(role, photos) : null
  const values: Record<string, string | number> = {
    ...tokens,
    MOTIF: motif,
    ILLUSTRATION_FINISH: finish,
    FONT: fontOf(look),
    INDEX: slide.index,
    TOTAL: slide.total,
    SWIPE: look.language === 'en' ? 'Swipe right' : 'Geser ke kanan',
    // Never a drawn logo or brand name: Brand › Logo stamps the real one, or the corner stays empty.
    LOGO_LINE: look.logo ? POLA_LOGO_LINE : 'leave it as empty plain background: do not draw any logo, brand name or mark there.',
    N_STEPS: steps.length > 0 ? steps.length : '',
    STEPS: steps.map((step, index) => `  ${index + 1}. ${step}`).join('\n'),
    STEP_STYLE: steps.length === 0
      ? ''
      : steps.length <= 3
        ? `all rows inside ONE rounded ${tokens.TINT} box spanning the full content width (912 px), corner radius 44 px, padding 36 px`
        : `each row in its own rounded ${tokens.TINT} card about 66% of the slide width, corner radius 40 px, 12 px apart`,
    N_POINTS: points.length > 0 ? points.length : '',
    POINTS: points.map((point) => `  • ${point}`).join('\n'),
    HEADLINE_PX: size,
    HIGHLIGHT_PX: Math.round(size * 0.84),
    HEADLINE_LINES: spec ? '1-2 lines' : `in exactly these ${parts.judul.length} lines`,
    HEADLINE_RANK: spec ? 'It is as large as a cover headline or larger, never a small subheading.' : 'It is the largest text on the slide.',
    BODY_LOOK: `${longBody ? 'on as many lines as the whole text needs' : `at most ${bodyLines} lines`}${boxed && role !== 'cover' ? `, inside ONE rounded ${tokens.TINT} box spanning the full content width (912 px), corner radius 44 px, padding 36 px` : ''}`,
    HEADLINE: parts.judul.join('\n'),
    HIGHLIGHT: parts.sorotan,
    SUPPORT: role === 'cover' ? parts.isi : '',
    SUBHEAD: parts.subjudul,
    BODY: role === 'cover' ? '' : parts.isi,
    CTA: parts.tombol,
    ILLUSTRATION: slide.illustration,
    PHOTOS_NAMED: photos > 1 ? `${photos} real photos of the owner` : 'one real photo of the owner',
    PHOTO_BOXES: places ? places.boxes.map((box, index) => `${photos > 1 ? `photo ${index + 1} ` : 'the photo '}fills exactly ${box}`).join('; ') : '',
    TEXT_TOP: places?.textTop ?? '',
    TEXT_ROOM: places?.textRoom ?? '',
  }
  const [master, page] = places
    ? [replaceLines(POLA_TEMPLATES.master, POLA_PHOTO_LINES.master), replaceLines(POLA_TEMPLATES[role], POLA_PHOTO_LINES[role])]
    : [POLA_TEMPLATES.master, POLA_TEMPLATES[role]]
  return [
    fillTemplate(master, values),
    fillTemplate(page, values),
    ...(extra.length > 0 ? [extra.join('\n')] : []),
    places ? POLA_PHOTO_LINES.negative : POLA_TEMPLATES.negative,
  ].join('\n\n')
}

/** Where the logo goes on a pola slide (1080 x 1350, after padToFormat): the top-left corner the prompt keeps empty. */
export const POLA_LOGO_AREA = { left: 104, top: 64, width: 320, height: 72 }
