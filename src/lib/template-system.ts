import type { BrandColor, SlideRole } from './brand-options'
import { NO_COPIED_LOGO } from './logo-options'
import { contrast, mix } from './pola-gpt'

/**
 * Template mode as one design system (Shared/carousely/tuning-final/spek/SPEK-TEMPLATE-SISTEM.md and SPEK-KERANGKA.md):
 * the cover, inner slide and CTA of a template are read together once, the text is written per slot with limits the
 * code checks, and every slide is drawn from all three template images plus the slides already made. Pure: the model
 * calls are in template-sets.ts and template-writer.ts.
 */

export type BackgroundKind = 'duotone_photo' | 'photo' | 'flat' | 'paper' | 'gradient'
export type LetterCase = 'upper' | 'title' | 'sentence'
export type ImageryKind = 'photo' | 'illustration' | 'none'
/** What each slide role pictures, locked when the template is read and stored with every slide. */
export type Imagery = Record<SlideRole, ImageryKind>
export type CtaAction = 'pill_button' | 'text_line' | 'none'
/** A text block's role as the template reader names it. */
export type TemplateSlotRole = 'kicker' | 'accent' | 'headline' | 'title' | 'sub' | 'card_title' | 'card_body' | 'body' | 'button' | 'label'
/** A slot as the writer fills it (SPEK-KERANGKA §11). */
export type SlotKey = 'kicker' | 'aksen' | 'judul' | 'subjudul' | 'isi' | 'tombol'

export interface TypeLook {
  look: string
  case: LetterCase
  /** Headlines set in the accent colour rather than the text colour. */
  color?: 'accent'
}

/** Fixed parts of the template that carry no copy: a page counter, a swipe pill, numbered step circles. */
export interface Furniture {
  counter: boolean
  swipe: boolean
  steps: boolean
}

/** What the image prompts need of a template, stored with every slide (see composeSlots). */
export interface StoredSystem {
  /** The {SYSTEM} sentence: how to rebuild the design on a new slide. */
  summary: string
  background: { kind: BackgroundKind; tint: string | null }
  palette: { background: string | null; ink: string | null; accent: string | null }
  type: { headline: TypeLook; body: TypeLook; accent: TypeLook | null }
  imagery: Imagery
  /** The things the template's pictures show (vegetables, a laptop): its content, never drawn on a new slide. */
  subjects: string[]
  /** The closing slide's own components, in a few words ({CTA_PARTS}). */
  ctaParts: string
  ctaAction: CtaAction
  /** The template shows a small logo or brand-name box. */
  label: boolean
  furniture: Furniture
}

export interface TemplateSystem extends StoredSystem {
  slots: Record<SlideRole, { role: TemplateSlotRole; words: number }[]>
}

const ROLES: SlideRole[] = ['cover', 'isi', 'cta']
const SLOT_ROLES: TemplateSlotRole[] = ['kicker', 'accent', 'headline', 'title', 'sub', 'card_title', 'card_body', 'body', 'button', 'label']
const KINDS: BackgroundKind[] = ['duotone_photo', 'photo', 'flat', 'paper', 'gradient']

/** The JSON shape the reader answers in ({SCHEMA} of tpl:baca, with the fields the prompts need). */
export const SYSTEM_SCHEMA = JSON.stringify({
  background: { kind: 'duotone_photo|photo|flat|paper|gradient', tint: '#hex', note: '' },
  motifs: [''],
  components: [{ name: '', look: '', on: ['cover|isi|cta'] }],
  type: {
    headline: { look: '', case: 'upper|title|sentence', color: 'ink|accent', lines: 2, align: 'left' },
    body: { look: '', case: 'upper|title|sentence', align: 'left' },
    accent: { look: '', case: 'upper|title|sentence' },
  },
  imagery: { cover: 'photo|illustration|none', isi: 'photo|illustration|none', cta: 'photo|illustration|none', note: '' },
  subjects: [''],
  palette: { background: '#hex', ink: '#hex', accent: '#hex' },
  slots: { cover: [{ role: 'headline', words: 3 }], isi: [{ role: 'title', words: 3 }], cta: [{ role: 'headline', words: 3 }] },
  cta_action: 'pill_button|text_line|none',
  cta_parts: '',
  label: false,
  page_counter: false,
  swipe_hint: false,
  numbered_steps: false,
  summary: '',
})

/** One definition of the picture kind, for the full reading and the vote (see readTemplateSystem). */
const IMAGERY_RULE = '"photo" when it holds any real photograph (even a small one in a frame, or as the background), else "illustration" when it has drawn pictures, else "none".'

const READ_LINES = [
  'background: what fills the canvas behind everything (duotone_photo, photo, flat, paper, gradient) and its tint colour as hex.',
  'motifs: decorative elements that repeat (dot patterns, dashed lines, shapes, textures), with where they sit.',
  'components: every reusable part (photo frames with their shape, stroke and radius; cards; circles; bars; arrows; pill buttons; icons; illustrations) and which slides use it.',
  'type: for each text role, the look of the typeface (serif or sans, weight, width), letter case, number of lines and alignment. Do not name fonts. headline.color is accent when the headlines are set in the accent colour, else ink.',
  `imagery: for each slide, ${IMAGERY_RULE} note: how the pictures are cropped and framed.`,
  'subjects: the things in the template\'s pictures that belong to its own topic (for example "cabbage", "tomato", "hot pot" in a recipe template), at most 12, lowercase English nouns; not people, hands, furniture, rooms, everyday props (papers, cups, plants), devices, icons, badges, arrows, backgrounds or shapes, which any topic may show.',
  'slots: for each slide, each text block in reading order with its role (kicker, accent, headline, title, sub, card_title, card_body, body, button, label) and how many words it holds now.',
  'cta_action: pill_button, text_line or none.',
  'cta_parts: the closing slide\'s own components in a few words (for example "a huge diagonal arrow and a white pill button").',
  'label: true when the slides carry a small logo or brand-name box.',
  'page_counter: true when the slides show a page counter such as "2/5". swipe_hint: true when the slides before the last show a "swipe" pill or hint. numbered_steps: true when inner slides list steps with numbers in circles. These three are fixed parts, not slots: never list a counter, a swipe hint or a step number as a slot.',
  'summary and cta_parts describe pictures only by how they are made, framed and placed ("a cluster of flat illustrations bottom right"), never by what they show.',
  'summary: one paragraph of 60 to 120 words that tells an image model how to rebuild this design system on new slides: the background layer, the motifs and where they sit, every component with its stroke, radius and fill, the type of each text role, how illustrations are drawn (outline weight, fill, texture, exactly as they are: for example "bold black outlines with flat fills" or "soft watercolour") and how photos are treated and cropped.',
  'Do not describe the template\'s words or brand: in summary, components and cta_parts never mention a logo, brand lockup, wordmark, monogram, brand name, hashtag line, social handle or web address, nor the box or tab that holds one, nor where it sits; label alone records it.',
]

/** tpl:baca for the template images in order, with the reader's extra fields (summary, cta_parts, label). */
export function readPrompt(roles: (SlideRole | 'single')[]): string {
  const names = roles.map((_, index) => `image${index + 1}`)
  const opening = roles.length === 1
    ? `${names[0]} is one slide of an Instagram design. Read it as the design system of a whole carousel and answer only with JSON in this shape: ${SYSTEM_SCHEMA}.\nFor slots, the slide shown is the cover; give the inner and closing slides the text blocks a carousel in this design would need.`
    : `${listNames(names)} are ${listNames(roles.map((role) => ROLE_PHRASE[role]))} of ONE Instagram carousel template. Read them together as one design system and answer only with JSON in this shape: ${SYSTEM_SCHEMA}.`
  return [opening, ...READ_LINES].join('\n')
}

/**
 * The template images of a post, from its slides' designs: one per role (cover, isi, cta) in that order, or the one
 * image every slide shares. Null for a post that follows no design.
 */
export function designSources(slides: { role: SlideRole | null; example: string | null; referenceImageId: string | null }[]):
  { pack: boolean; items: { role: SlideRole | 'single'; id: string }[] } | null {
  const chosen = slides.flatMap((slide) => {
    const id = slide.example ?? slide.referenceImageId
    return id ? [{ role: slide.role ?? 'isi' as SlideRole, id, pack: slide.example !== null }] : []
  })
  if (chosen.length === 0) return null
  const pack = chosen.every((item) => item.pack)
  if (new Set(chosen.map((item) => item.id)).size === 1) return { pack, items: [{ role: 'single', id: chosen[0].id }] }
  const items: { role: SlideRole; id: string }[] = []
  for (const role of ROLES) {
    const first = chosen.find((item) => item.role === role)
    if (first && !items.some((item) => item.id === first.id)) items.push({ role, id: first.id })
  }
  return { pack, items }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const str = (value: unknown, max = 600) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const hex = (value: unknown): string | null => {
  const text = str(value)
  return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : /^#[0-9a-f]{3}$/i.test(text) ? `#${[...text.slice(1)].map((c) => c + c).join('')}`.toLowerCase() : null
}
const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => {
  const text = str(value).toLowerCase()
  return options.find((option) => text === option || text.startsWith(option)) ?? fallback
}

function readCase(value: unknown): LetterCase {
  const text = str(value).toLowerCase()
  if (/upper|caps|kapital/.test(text)) return 'upper'
  if (/title/.test(text)) return 'title'
  return 'sentence'
}

function readType(value: unknown, fallback: string): TypeLook {
  if (!isObject(value)) return { look: fallback, case: 'sentence' }
  const look: TypeLook = { look: str(value.look, 160) || fallback, case: readCase(value.case) }
  return /^accent/i.test(str(value.color)) ? { ...look, color: 'accent' } : look
}

/** What a template is without a reading: a cover title with a subtitle, inner slides with a title and body, a CTA. */
export const DEFAULT_SYSTEM: TemplateSystem = {
  summary: 'the same background, decorative motifs, components, colours and type as the reference, repeated on every slide',
  background: { kind: 'flat', tint: null },
  palette: { background: null, ink: null, accent: null },
  type: { headline: { look: 'the reference\'s headline type', case: 'sentence' }, body: { look: 'the reference\'s body type', case: 'sentence' }, accent: null },
  imagery: { cover: 'photo', isi: 'photo', cta: 'photo' },
  subjects: [],
  ctaParts: 'its call to action',
  ctaAction: 'text_line',
  label: false,
  furniture: { counter: false, swipe: false, steps: false },
  slots: {
    cover: [{ role: 'headline', words: 4 }, { role: 'sub', words: 10 }],
    isi: [{ role: 'title', words: 4 }, { role: 'body', words: 18 }],
    cta: [{ role: 'headline', words: 4 }, { role: 'body', words: 14 }],
  },
}

const IMAGERY_KINDS = ['photo', 'illustration', 'none'] as const

/** One kind for every role (an older stored shape), or one per role; a role left out takes the cover's. */
function readImagery(value: unknown): Imagery {
  if (!isObject(value)) {
    const kind = oneOf(value, IMAGERY_KINDS, 'none')
    return { cover: kind, isi: kind, cta: kind }
  }
  const pick = (role: SlideRole) => str(value[role]) || str(value.kind) || str(value.cover)
  return { cover: oneOf(pick('cover'), IMAGERY_KINDS, 'none'), isi: oneOf(pick('isi'), IMAGERY_KINDS, 'none'), cta: oneOf(pick('cta'), IMAGERY_KINDS, 'none') }
}

/** A word of the template's subjects, plural or not, as a whole word. */
const subjectPattern = (subject: string) =>
  new RegExp(`\\b${subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]+/g, '[ -]+')}(e?s)?\\b`, 'gi')

/** The template's subjects taken out of a description, so a prompt never asks for them by name. */
export function scrubSubjects(text: string, subjects: string[]): string {
  return subjects.reduce((out, subject) => out.replace(subjectPattern(subject), 'topic object'), text)
}

/** Words for the template owner's own identity, which a description may still name although the reader is told not to. */
const IDENTITY = /\b(?:logos?|logotypes?|logomarks?|lockups?|wordmarks?|monograms?|watermarks?|hashtags?|handles?|usernames?|web ?(?:site )?address(?:es)?|website|urls?|brand(?:ed|ing)?(?![ -](?:colou?rs?|palette|accents?|greens?|blues?|reds?)\b))\b/i
/** Where a sentence or list goes on to its next part; the comma or "and" stays with that part. */
const PART = /(?=[,;:]\s)|(?=\s+and\s+(?:an?|one|two|the|its)\b)/i
/** The parts that do not name it; a ", with …" right after one that does only describes it. */
const withoutIdentity = (parts: string[]) => parts
  .filter((part, index) => !IDENTITY.test(part) && !(/^\s*[,:]\s+(?:with|in)\b/i.test(part) && IDENTITY.test(parts[index - 1] ?? '')))
  .join('').replace(/^\s*(?:[,;:]|and\b)\s*/i, '').trim()

/**
 * The template's logo, brand name and hashtag line taken out of a description: 29 of 44 stored summaries told the image
 * model to "centre a small brand lockup at the top", so it drew one. A sentence that opens with it goes whole, because
 * the rest only says how it looks; elsewhere only its part goes.
 */
export function scrubIdentity(text: string): string {
  return text.split(/(?<=[.!?])\s+/).flatMap((sentence) => {
    if (!IDENTITY.test(sentence)) return [sentence]
    const parts = sentence.split(PART)
    if (IDENTITY.test(parts[0])) return []
    return [`${withoutIdentity(parts).replace(/[.!?]$/, '')}.`]
  }).join(' ')
}

/** The reader's JSON, leniently: anything missing takes DEFAULT_SYSTEM's value. Null when it is no JSON object. */
export function parseTemplateSystem(json: unknown): TemplateSystem | null {
  if (!isObject(json)) return null
  const background = isObject(json.background) ? json.background : {}
  const type = isObject(json.type) ? json.type : {}
  const palette = isObject(json.palette) ? json.palette : {}
  const slotsIn = isObject(json.slots) ? json.slots : {}
  const slots = Object.fromEntries(ROLES.map((role) => {
    const listed = (Array.isArray(slotsIn[role]) ? slotsIn[role] : []).filter(isObject).flatMap((slot) => {
      const name = str(slot.role).toLowerCase() as TemplateSlotRole
      return SLOT_ROLES.includes(name) ? [{ role: name, words: Math.max(0, Math.round(Number(slot.words) || 0)) }] : []
    })
    return [role, listed.length > 0 ? listed : DEFAULT_SYSTEM.slots[role]]
  })) as TemplateSystem['slots']
  const subjects = [...new Set((Array.isArray(json.subjects) ? json.subjects : []).map((item) => str(item, 40).toLowerCase()).filter((item) => /^[\p{L} -]{3,40}$/u.test(item)))].slice(0, 12)
  const summary = scrubIdentity(scrubSubjects(str(json.summary, 1200), subjects))
  const components = (Array.isArray(json.components) ? json.components : []).filter(isObject)
  const ctaComponents = components.filter((item) => Array.isArray(item.on) && item.on.includes('cta')).map((item) => str(item.name, 60)).filter(Boolean)
  return {
    summary: summary || DEFAULT_SYSTEM.summary,
    background: { kind: oneOf(background.kind, KINDS, 'flat'), tint: hex(background.tint) },
    palette: { background: hex(palette.background), ink: hex(palette.ink), accent: hex(palette.accent) },
    type: {
      headline: readType(type.headline, DEFAULT_SYSTEM.type.headline.look),
      body: readType(type.body, DEFAULT_SYSTEM.type.body.look),
      accent: isObject(type.accent) ? readType(type.accent, 'the accent type') : null,
    },
    imagery: readImagery(json.imagery),
    subjects,
    ctaParts: scrubSubjects(withoutIdentity((str(json.cta_parts, 200) || ctaComponents.join(', ')).split(PART)) || DEFAULT_SYSTEM.ctaParts, subjects),
    ctaAction: oneOf(json.cta_action, ['pill_button', 'text_line', 'none'] as const, 'text_line'),
    label: json.label === true || Object.values(slots).some((list) => list.some((slot) => slot.role === 'label')),
    furniture: { counter: json.page_counter === true, swipe: json.swipe_hint === true, steps: json.numbered_steps === true },
    slots,
  }
}

function stored(system: TemplateSystem): StoredSystem {
  const { summary, background, palette, type, imagery, subjects, ctaParts, ctaAction, label, furniture } = system
  return { summary, background, palette, type, imagery, subjects, ctaParts, ctaAction, label, furniture }
}

/** The `[sistem]` line back: it holds the stored shape, whose names differ from the reader's JSON. */
function readStored(json: unknown): StoredSystem | null {
  if (!isObject(json)) return null
  const furniture = isObject(json.furniture) ? json.furniture : {}
  const parsed = parseTemplateSystem({
    ...json, cta_parts: json.ctaParts, cta_action: json.ctaAction,
    page_counter: furniture.counter, swipe_hint: furniture.swipe, numbered_steps: furniture.steps,
  })
  return parsed && stored(parsed)
}

// ── Picture kind, voted (W4) ────────────────────────────────────────────────────────────────────────────────────────

/** A short reading of the picture kind alone; readTemplateSystem asks it twice beside the full reading. */
export function imageryPrompt(roles: (SlideRole | 'single')[]): string {
  const names = roles.map((role, index) => `image${index + 1} (${role === 'single' ? 'the only slide' : role})`)
  return `Look at ${listNames(names)}. For each, answer ${IMAGERY_RULE} Look closely: a photo inside a small frame still counts as photo. Answer only with JSON: {${roles.map((role) => `"${role === 'single' ? 'cover' : role}":"photo|illustration|none"`).join(',')}}`
}

/** One vote per role, from either reading; a role it does not name is left out. */
export function parseImageryVote(json: unknown): Partial<Imagery> {
  const source = isObject(json) && isObject(json.imagery) ? json.imagery : json
  if (!isObject(source)) return {}
  return Object.fromEntries(ROLES.flatMap((role) => {
    const kind = IMAGERY_KINDS.find((option) => str(source[role]).toLowerCase().startsWith(option))
    return kind ? [[role, kind]] : []
  }))
}

/** The kind most votes give each role; a tie goes to photo, then illustration. Roles without a vote keep `fallback`. */
export function majorityImagery(votes: Partial<Imagery>[], fallback: Imagery): Imagery {
  const pick = (role: SlideRole): ImageryKind => {
    const counts = IMAGERY_KINDS.map((kind) => votes.filter((vote) => vote[role] === kind).length)
    const top = Math.max(...counts)
    return top === 0 ? fallback[role] : IMAGERY_KINDS[counts.indexOf(top)]
  }
  // A one-image template is read as its cover; the other roles follow it.
  const cover = pick('cover')
  const has = (role: SlideRole) => votes.some((vote) => vote[role])
  return { cover, isi: has('isi') ? pick('isi') : cover, cta: has('cta') ? pick('cta') : cover }
}

// ── Slots and limits ────────────────────────────────────────────────────────────────────────────────────────────────

export interface SlotSpec {
  key: SlotKey
  min: number
  max: number
  chars: number
  /** The text block's type in the template. */
  type: 'headline' | 'body' | 'accent'
}

/** [min words, max words, max characters] per role and slot (SPEK-TEMPLATE-SISTEM §5 within SPEK-KERANGKA §2.1). */
const LIMITS: Record<SlideRole, Record<SlotKey, [number, number, number]>> = {
  cover: { kicker: [1, 3, 24], aksen: [1, 3, 24], judul: [2, 6, 40], subjudul: [4, 12, 72], isi: [6, 20, 130], tombol: [2, 3, 22] },
  isi: { kicker: [1, 3, 24], aksen: [1, 3, 24], judul: [2, 5, 32], subjudul: [2, 8, 48], isi: [12, 20, 130], tombol: [2, 3, 22] },
  cta: { kicker: [1, 3, 24], aksen: [1, 3, 24], judul: [2, 5, 36], subjudul: [2, 8, 48], isi: [4, 16, 110], tombol: [2, 3, 22] },
}
/** A CTA without body or button puts its action in the accent line. */
const ACTION_LINE: [number, number, number] = [2, 6, 44]
/** Capitals are wider (SPEK-KERANGKA §2.1). */
const CAPS_FACTOR = 0.85

const SLOT_OF: Partial<Record<TemplateSlotRole, SlotKey>> = {
  kicker: 'kicker', accent: 'aksen', headline: 'judul', title: 'judul', sub: 'subjudul', card_title: 'subjudul', card_body: 'isi', body: 'isi', button: 'tombol',
}
const ORDER: SlotKey[] = ['kicker', 'aksen', 'judul', 'subjudul', 'isi', 'tombol']
const TYPE_OF: Record<SlotKey, SlotSpec['type']> = { kicker: 'body', aksen: 'accent', judul: 'headline', subjudul: 'body', isi: 'body', tombol: 'body' }

/** The slots a slide of this role fills, in reading order, with the limits the code checks. */
export function slotSpecs(system: TemplateSystem, role: SlideRole): SlotSpec[] {
  const words = new Map<SlotKey, number>()
  for (const slot of system.slots[role]) {
    const key = SLOT_OF[slot.role]
    if (key) words.set(key, Math.max(words.get(key) ?? 0, slot.words))
  }
  words.set('judul', words.get('judul') ?? 0)
  // W3: the cover is one hook, at most one small line above the title (plus the template's text box): a kicker and an
  // accent line together stacked three lines of hook on top of each other.
  if (role === 'cover' && words.has('kicker') && words.has('aksen')) words.delete('kicker')
  if (role === 'isi' && !words.has('isi')) words.set('isi', 0)
  if (role !== 'cta') words.delete('tombol')
  else if (system.ctaAction === 'pill_button') words.set('tombol', words.get('tombol') ?? 0)
  if (role === 'cta' && !words.has('isi') && !words.has('tombol') && !words.has('aksen')) words.set('isi', 0)
  const actionInAccent = role === 'cta' && !words.has('isi') && !words.has('tombol')
  const caps = system.type.body.case === 'upper'
  return ORDER.filter((key) => words.has(key)).map((key) => {
    const [min, top, width] = actionInAccent && key === 'aksen' ? ACTION_LINE : LIMITS[role][key]
    let max = top
    let chars = width
    const held = words.get(key) ?? 0
    // The template's own word count lowers a body's limit, never below what a full sentence needs.
    if ((key === 'isi' || key === 'subjudul') && held > 0) max = Math.max(min, Math.min(max, Math.max(Math.ceil(held * 1.5), min + 4)))
    if (caps && (key === 'isi' || key === 'subjudul')) chars = Math.floor(chars * CAPS_FACTOR)
    return { key, min, max, chars, type: TYPE_OF[key] }
  })
}

// ── Checks (SPEK-KERANGKA §8, V2–V10) ───────────────────────────────────────────────────────────────────────────────

export const FILLERS = ['sebenarnya', 'pada dasarnya', 'tentunya', 'sangat penting', 'perlu diketahui', 'di era digital', 'di zaman sekarang',
  'tahukah kamu', 'ternyata', 'game changer', 'solusi terbaik', 'inovatif', 'terdepan', 'berkualitas tinggi', 'unik']
export const CLAIMS = ['dijamin', 'pasti berhasil', '100%', 'viral', 'fyp', 'rahasia', 'terbaik', 'nomor 1', 'termurah', 'terlaris', 'gratis']
const NUMBER_WORDS = ['persen', 'ribu', 'juta', 'miliar', 'ribuan', 'ratusan', 'puluhan', 'dua kali lipat']
const COUNT_NOUNS = 'hal|cara|langkah|tips|tip|alasan|kesalahan|poin|ide|kebiasaan|trik|tanda|jenis|manfaat|kunci'
const COUNT_PROMISE = new RegExp(`(\\d+)\\s+(${COUNT_NOUNS})\\b`, 'i')
const COUNT_TERM = new RegExp(`(^|[^\\p{L}\\p{N}])(\\d+|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)(\\s+)(${COUNT_NOUNS})(?![\\p{L}\\p{N}])`, 'giu')
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

export const countWords = (text: string) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length
export const countSentences = (text: string) => text.trim().split(/(?<=[.?!])\s+/).filter(Boolean).length
export const numbersIn = (text: string) => new Set(text.match(/\d+(?:[.,:]\d+)*/g) ?? [])

/** A whole word or phrase, so "unik" does not match inside "komunikasi". */
export function hasTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(text)
}

/** What a text may use: the input's own text and numbers, the slide counts, and the figures the outline flagged. */
export interface CheckContext {
  input: string
  allowedNumbers: Set<string>
  promo: boolean
}

export function checkContext(input: string, contentSlides: number, total: number, flagged: string[]): CheckContext {
  return {
    input: input.toLowerCase(),
    allowedNumbers: new Set([...numbersIn(input), String(contentSlides), String(total), ...numbersIn(flagged.join(' '))]),
    promo: /rp\s?\d|\d+\s?%|diskon|potongan|promo/i.test(input),
  }
}

/** Rules a text breaks regardless of its slot: invented numbers, claims, filler, emoji, a price without a promo. */
export function textIssues(text: string, context: CheckContext): string[] {
  const issues: string[] = []
  const lower = text.toLowerCase()
  if (EMOJI.test(text)) issues.push('V5: contains an emoji')
  for (const filler of FILLERS) if (hasTerm(lower, filler)) issues.push(`V6: uses the filler word "${filler}"`)
  for (const claim of CLAIMS) if (hasTerm(lower, claim) && !hasTerm(context.input, claim)) issues.push(`V7: uses the claim "${claim}", which is not in the input`)
  for (const number of numbersIn(text)) if (!context.allowedNumbers.has(number)) issues.push(`V8: contains the number ${number}, which is not in the input`)
  for (const word of NUMBER_WORDS) if (hasTerm(lower, word) && !hasTerm(context.input, word)) issues.push(`V8: uses "${word}", which is not in the input`)
  if (!context.promo && /rp\s?\d|\d+\s?%|diskon|potongan/i.test(text)) issues.push('V10: names a price or discount, and the input has no promo')
  return issues
}

/** Everything a slot's text breaks: its limits (V2–V4) and the text rules. */
export function slotIssues(spec: SlotSpec, text: string, context: CheckContext, backup = false): string[] {
  const issues: string[] = []
  const words = countWords(text)
  const chars = backup ? Math.floor(spec.chars * 0.7) : spec.chars
  if (!backup && (words < spec.min || words > spec.max)) issues.push(`V2: ${words} words, limit ${spec.min}-${spec.max}`)
  if (text.length > chars) issues.push(`V3: ${text.length} characters, limit ${chars}`)
  if (spec.key === 'isi' && !backup && countSentences(text) > 2) issues.push(`V4: ${countSentences(text)} sentences, at most 2`)
  if (spec.key === 'judul' && /\.\s*$/.test(text)) issues.push('V4: a title does not end with a full stop')
  return [...issues, ...textIssues(text, context)]
}

/** V9: a counting promise on the cover ("3 cara") equals the number of content slides. */
export function countIssue(coverTexts: string[], contentSlides: number): string | null {
  for (const text of coverTexts) {
    const promise = COUNT_PROMISE.exec(text)
    if (promise && Number(promise[1]) !== contentSlides) return `V9: the cover promises ${promise[1]} but there are ${contentSlides} content slides`
  }
  return null
}

/**
 * One word for the points across texts read in order ("3 kebiasaan" on the cover, then "tiga langkah" in its body,
 * QA-FINAL-2 H3): the first counted noun wins and every later one takes it, in that word's own capitalisation.
 */
export function unifyCountTerm(texts: string[]): string[] {
  let term: string | null = null
  return texts.map((text) => text.replace(COUNT_TERM, (whole, before: string, number: string, space: string, noun: string) => {
    if (term === null) term = noun.toLowerCase()
    if (noun.toLowerCase() === term) return whole
    const word = noun[0] === noun[0].toUpperCase() ? term.charAt(0).toUpperCase() + term.slice(1) : term
    return `${before}${number}${space}${noun === noun.toUpperCase() && noun.length > 1 ? term.toUpperCase() : word}`
  }))
}

const COMMON_WORDS = new Set(['yang', 'untuk', 'dengan', 'dari', 'atau', 'agar', 'supaya', 'biar', 'bisa', 'kamu', 'kita', 'saya',
  'lebih', 'juga', 'sudah', 'masih', 'harus', 'jadi', 'buat', 'this', 'that', 'with', 'your', 'from'])
const contentWords = (text: string) => (text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((word) => !COMMON_WORDS.has(word))

/**
 * V13: the cover reads as one hook. The title and subtitle stay; an aksen, then a kicker, that repeats a word of the
 * lines kept before it is named here to be left out.
 */
export function coverRepeats(slots: { key: SlotKey; text: string }[]): SlotKey[] {
  const order: SlotKey[] = ['judul', 'subjudul', 'aksen', 'kicker']
  const seen = new Set<string>()
  const dropped: SlotKey[] = []
  for (const key of order) {
    const text = slots.find((slot) => slot.key === key)?.text
    if (!text) continue
    const words = contentWords(text)
    if ((key === 'aksen' || key === 'kicker') && words.some((word) => seen.has(word))) dropped.push(key)
    else for (const word of words) seen.add(word)
  }
  return dropped
}

/**
 * A text cut to a slot without breaking a word, by whole sentences first: the last resort after the rewrites, since
 * the post is paid and must come out.
 */
export function fitSlot(spec: SlotSpec, text: string): string {
  const fits = (value: string) => value.length <= spec.chars && countWords(value) <= spec.max
  if (fits(text)) return text
  const sentences = text.trim().split(/(?<=[.?!])\s+/)
  for (let count = sentences.length - 1; count >= 1; count -= 1) {
    const kept = sentences.slice(0, count).join(' ')
    if (fits(kept) && countWords(kept) >= spec.min) return kept
  }
  const words = text.trim().split(/\s+/)
  let kept = ''
  for (const word of words) {
    const next = kept ? `${kept} ${word}` : word
    if (!fits(next)) break
    kept = next
  }
  return kept.replace(/[,;:\s]+$/, '')
}

// ── Numbering ───────────────────────────────────────────────────────────────────────────────────────────────────────

const ORDINAL = /^(.{1,20}?)\s+(#?\d+|ke-?\d+|pertama|kedua|ketiga|keempat|kelima|keenam|ketujuh|kedelapan|awal|berikutnya|selanjutnya|lanjutan|terakhir|penutup|first|second|third|fourth|fifth|next|last)$/i

/**
 * One slot's texts on the inner slides, in order, numbered one way: when two or more read as "<word> <number or
 * ordinal>" ("Cara Pertama", "Langkah 2", "Cara berikutnya"), every non-empty one becomes "<the most used word> <n>".
 */
export function alignNumbering(texts: string[]): string[] {
  const heads = texts.map((text) => ORDINAL.exec(text.trim())?.[1].trim() ?? null)
  const found = heads.filter((head): head is string => head !== null)
  if (found.length < 2) return texts
  const counts = new Map<string, { head: string; count: number }>()
  for (const head of found) {
    const key = head.toLowerCase()
    counts.set(key, { head: counts.get(key)?.head ?? head, count: (counts.get(key)?.count ?? 0) + 1 })
  }
  const head = [...counts.values()].sort((a, b) => b.count - a.count)[0].head
  return texts.map((text, index) => (text.trim() ? `${head} ${index + 1}` : text))
}

// ── Letter case ─────────────────────────────────────────────────────────────────────────────────────────────────────

const SMALL_WORDS = new Set(['di', 'ke', 'dari', 'dan', 'atau', 'yang', 'untuk', 'dengan', 'pada', '&'])

export function applyCase(text: string, letterCase: LetterCase): string {
  if (letterCase === 'upper') return text.toLocaleUpperCase('id')
  if (letterCase === 'title') {
    return text.split(' ').map((word, index) => (index > 0 && SMALL_WORDS.has(word.toLowerCase()) ? word.toLowerCase() : word.charAt(0).toLocaleUpperCase('id') + word.slice(1))).join(' ')
  }
  return text
}

/** The template's case for a slot, the same on every slide. */
export function slotCase(system: StoredSystem, key: SlotKey): LetterCase {
  if (key === 'judul') return system.type.headline.case
  if (key === 'aksen') return system.type.accent?.case ?? 'sentence'
  return system.type.body.case
}

// ── Stored text ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface FilledSlot {
  key: SlotKey | 'label'
  text: string
}

export interface SlotHeadline {
  system: StoredSystem | null
  slots: FilledSlot[]
}

const MARKER = /^\[(sistem|label|kicker|aksen|judul|subjudul|isi|tombol)\] ?(.*)$/

/**
 * A template slide's headline: the system on its first line, then one "[slot] text" line per slot, already in the
 * template's letter case. The worker reads it back (parseSlots); claim_next_slide makes such slides one at a time.
 */
export function composeSlots(system: TemplateSystem | StoredSystem, slots: FilledSlot[]): string {
  const keep = 'slots' in system ? stored(system) : system
  return [`[sistem] ${JSON.stringify(keep)}`, ...slots.filter((slot) => slot.text).map((slot) => `[${slot.key}] ${slot.text.replace(/\s*\n\s*/g, ' ')}`)].join('\n')
}

/** Null for any other headline, so pola and plain slides keep their paths. */
export function parseSlots(headline: string): SlotHeadline | null {
  const lines = headline.split('\n').map((line) => MARKER.exec(line.trim())).filter((match) => match !== null)
  if (lines.length === 0) return null
  let system: StoredSystem | null = null
  const slots: FilledSlot[] = []
  for (const [, key, text] of lines) {
    if (key === 'sistem') {
      try {
        system = readStored(JSON.parse(text))
      } catch {
        system = null
      }
    } else if (text.trim()) slots.push({ key: key as FilledSlot['key'], text: text.trim() })
  }
  return slots.length > 0 ? { system, slots } : null
}

/** A template slide's text without its markers and system. */
export const slotPlainText = (headline: string) => parseSlots(headline)?.slots.map((slot) => slot.text).join('\n') ?? headline

/** For a slide revision: the reviser keeps the markers and the system line. */
export const SLOT_REVISION_RULE =
  '- headline ini memakai penanda di awal baris: "[sistem]" data desain (salin persis, jangan diubah), lalu "[label]", "[kicker]", "[aksen]", "[judul]", "[subjudul]", "[isi]", "[tombol]" untuk tiap teks. Pertahankan semua penanda itu persis dan ubah hanya teks di belakangnya; teks baru tetap sependek teks lama.'

/** Room for the system line and every slot. */
export const SLOT_HEADLINE_MAX = 4000

// ── Colours (SPEK-TEMPLATE-SISTEM §6) ───────────────────────────────────────────────────────────────────────────────

const WHITE = '#ffffff'

/** The primary darkened until white text on it passes the ratio (4.5:1 by default). */
export function darkTint(primary: string, ratio = 4.5): string {
  let tint = primary.toLowerCase()
  for (let step = 0; step < 30 && contrast(tint, WHITE) < ratio; step += 1) tint = mix(tint, '#000000', 0.9)
  return tint
}

const roleHex = (colors: readonly BrandColor[], role: BrandColor['role']) => colors.find((color) => color.role === role)?.hex.toLowerCase() ?? null

/** {COLORS}: the brand's colours placed on the template's layers, or the template's own palette. */
export function templateColors(system: StoredSystem, colors: readonly BrandColor[]): string {
  const primary = roleHex(colors, 'utama') ?? colors[0]?.hex.toLowerCase() ?? null
  const own = [system.palette.background && `background ${system.palette.background}`, system.palette.ink && `text ${system.palette.ink}`, system.palette.accent && `accent ${system.palette.accent}`].filter(Boolean)
  if (!primary) return `Keep the template's own colours exactly${own.length > 0 ? ` (${own.join(', ')})` : ''}.`
  const accent = roleHex(colors, 'aksen') ?? roleHex(colors, 'sekunder') ?? primary
  const ink = roleHex(colors, 'teks')
  const paper = roleHex(colors, 'latar')
  if (system.background.kind === 'duotone_photo') {
    // White body text sits on a photo under the tint, so it gets more than the minimum.
    const tint = darkTint(primary, 7)
    return `The template's colour wash is ${tint}${system.background.tint ? ` instead of its ${system.background.tint}` : ''}, used only as a soft gradient over the background photo, deepest behind the text; every photo keeps its natural full colours. Dot patterns, dashed lines, frame strokes and pill buttons stay white; all text is white; arrows and light accents are ${mix(primary, WHITE, 0.35)}.`
  }
  if (system.background.kind === 'photo') {
    return `Photos keep their natural colours. Cards, bars, buttons and accent shapes are ${primary}; accent words ${accent}; text on a photo is white${ink ? ` or ${ink}` : ''} with a soft shadow or a panel behind it.`
  }
  const background = paper ?? system.palette.background
  return [
    background ? `Background ${background}` : 'Background as in the template',
    `headlines ${system.type.headline.color === 'accent' ? accent : ink ?? primary}`,
    `accent words and card subheads ${accent}`,
    `outlines and body text ${ink ?? primary}`,
  ].join('; ') + '. Illustrations keep their natural colours, tuned to this palette.'
}

// ── Layout variants for inner slides (§4) ───────────────────────────────────────────────────────────────────────────

/** V1, V2, V3 in turn by the slide's place among the inner slides, so two in a row never match. */
export function variantFor(system: StoredSystem, innerIndex: number, templateIsi: string): string {
  const step = ((innerIndex % 3) + 3) % 3
  if (step === 0) return `the template's own inner-slide layout (${templateIsi}), as it is`
  const picture = system.imagery.isi === 'photo' ? 'framed photo' : system.imagery.isi === 'illustration' ? 'illustration' : null
  if (step === 1) {
    return picture
      ? `headline and body across the top at full width, then one big ${picture} filling the lower part`
      : 'headline and body across the top at full width, with the template\'s cards or shapes filling the lower part'
  }
  return picture
    ? `headline across the full width at the top, as big as on the other slides; below it a split: body on the left, about half the width, and two smaller ${picture}s stacked and slightly offset on the right, each a different shot (one wider, one a close-up), never the same picture twice`
    : 'headline across the full width at the top, as big as on the other slides; below it a split: body on the left, about half the width, and the template\'s shapes or cards on the right'
}

// ── Image prompts (§8) ──────────────────────────────────────────────────────────────────────────────────────────────

export const TEMPLATE_RULES =
  'Rules: Letters keep the width and weight of the template\'s type; never condense, stretch or shrink them below the template\'s size. If text seems long, use the space better, never narrower letters. Photos keep natural proportions: crop them to fill a frame, never squash or stretch people or objects. Fill the canvas like the template does: no empty band taller than one fifth of the slide. Text never sits on, touches or overlaps a photo, frame or illustration: keep at least 40 px of clear background between every text block and every picture. Text blocks start at the same left margin on every slide, the cover\'s. Screens, signs, packaging and papers inside a picture show no readable words or numbers: draw grey lines, blocks and icons instead; the text listed above is the only readable text. Each text above is one block in one place, never split across two places; justified text keeps normal word spacing. Copy the punctuation of every text exactly: a full stop stays a full stop, never a comma. Use correct Indonesian spelling; no words, numbers, page numbers, logos or watermarks beyond the text listed above.'

const NO_PHOTOS = 'The template uses no photographs on this kind of slide, so neither does this one: show the scene only with the template\'s own means (type, shapes, illustrations).'
const PHOTOS = 'The template\'s pictures on this kind of slide are real photographs, so this slide\'s are too: real photographs framed and cropped like the template\'s, never drawn illustrations.'
// Owner, 2026-12-23: a template that washes its photos in one colour still gets photos in colour; only the wash stays.
const NATURAL_COLOUR = 'Every photo is in full natural colour (real skin tones, materials and light), never duotone, monochrome or tinted in one colour, even where the template washes its photos in one colour: keep that colour only as a soft gradient over the background photo, deepest behind the text so white text stays readable, and keep framed and round photos fully natural.'

/** The names the input images got once packed; null for one that was not sent. */
export interface TemplateImageNames {
  /** Template images by role, in order; a reference of one image has only `single`. */
  templates: { role: SlideRole | 'single'; name: string }[]
  cover: string | null
  previous: string | null
}

export interface TemplatePromptInput {
  role: SlideRole
  index: number
  total: number
  system: StoredSystem
  slots: FilledSlot[]
  scene: string
  colors: string
  /** Lines about the owner's own photos, the logo place and design rules. */
  extra: string[]
  ownPhoto: boolean
  /** Whether the input images are a template pack (another brand's) or the owner's reference. */
  pack: boolean
  /** The format as the prompt names it, "4:5 portrait". */
  aspect: string
  /** The post's content language, for the swipe pill. */
  language?: string
}

const listNames = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
const ROLE_PHRASE: Record<SlideRole | 'single', string> = { cover: 'the cover', isi: 'an inner slide', cta: 'the closing slide', single: 'one slide' }

function systemLine(input: TemplatePromptInput, names: TemplateImageNames): string {
  const own = input.pack ? 'from another brand' : 'the owner chose as the design reference'
  const nameList = listNames(names.templates.map((item) => item.name))
  const opening = names.templates.length === 1
    ? `${nameList} is the only design reference: ${ROLE_PHRASE[names.templates[0].role]} of a carousel ${own}. Treat it as ONE design system for every slide`
    : `${nameList} are ${listNames(names.templates.map((item) => ROLE_PHRASE[item.role]))} of one carousel template ${own}. Treat ${names.templates.length === 3 ? 'the three' : 'them'} together as ONE design system`
  const scene = input.scene.toLowerCase()
  const never = input.system.subjects.filter((subject) => !scene.includes(subject))
  return `${opening}: ${input.system.summary.replace(/\.\s*$/, '')}. Never copy their words, logo, brand name, people or products. The template images give only the style, never the content: every object and subject in their pictures is replaced with things from this slide's topic${never.length > 0 ? `; do not draw ${listNames(never)}` : ''}.`
}

const SLOT_LABELS: Record<FilledSlot['key'], string> = {
  label: 'logo box', kicker: 'kicker', aksen: 'accent line', judul: 'headline', subjudul: 'subtitle', isi: 'body', tombol: 'button',
}

/** A body written as a list: the words before it, its items with their marks, and the sentence after it. */
export interface BodyList {
  lead: string
  items: { mark: string; text: string }[]
  tail: string
}

const LIST_ITEM_MAX = 60
const LIST_JOIN = /(?:[,;:]|\b(?:dan|atau|and|or))$/i
const listItem = (text: string) => text.trim().replace(/\s*(?:[,;]|\b(?:dan|atau|and|or)\b)+\s*$/i, '').replace(/[,;]+$/, '').trim()
const isItem = (text: string) => /\p{L}/u.test(text) && text.length <= LIST_ITEM_MAX

const LIST_OPENER = /(?:^|[:.?!\n]|(?<!\p{L})(?:tulis|ketik|pilih|komen|komentar|balas|write|type|comment|pick|choose))$/iu
const AMOUNT_OF = /^(?:kamar|carport|lantai|unit|mobil|motor|orang|buah|pcs|porsi|gelas|cangkir|sendok|sdm|sdt|gr|gram|kg|ml|liter|jam|menit|detik|hari|minggu|bulan|tahun|cm|km|meter|m[²2]?|x|kali|ribu|juta|miliar|persen|bedrooms?|bathrooms?|floors?|cups?|hours?|minutes?|days?|weeks?|months?|years?|people)(?![\p{L}\p{N}])/iu

/**
 * Owner, 2026-12-23 (a quiz key "Kunci: 1 tired, 2 boring, 3 excited" was set as one paragraph): a body that numbers
 * two or more items in a run, or marks them with bullets, is a list. Numbers count only from 1 in order, and each after
 * the first follows a comma, semicolon, "dan"/"atau", a new line or its own "2." mark (when the first had one too), so
 * "rumah 1 lantai dengan 2 kamar" stays a sentence. The item after the last mark ends at its full stop; what follows
 * is the tail. An amount is never a number of the list (2 Jan 2027: "3+1 kamar tidur, Hiro dengan 2. Lahannya sama"
 * came out as steps 1 and 2): a number must stand on its own, and one without a mark has to open the text, follow a
 * colon or sentence, or answer "tulis"/"pilih", and not count a thing ("1 carport, 2 kamar mandi").
 */
export function bodyList(text: string): BodyList | null {
  const value = text.trim().replace(/\n\s*[-–•]\s+/g, ' • ')
  if ((value.match(/•/g) ?? []).length >= 2) {
    const [lead, ...rest] = value.split('•')
    const items = rest.map(listItem)
    return items.every(isItem) ? { lead: lead.trim(), items: items.map((item) => ({ mark: '•', text: item })), tail: '' } : null
  }
  const marks = [...value.matchAll(/(?<![^\s:;("'“‘])(\d{1,2})([.)]?)\s+(?=[\p{L}"'(])/gu)]
  const run: RegExpMatchArray[] = []
  for (const mark of marks) {
    const number = Number(mark[1])
    if (number !== run.length + 1) continue
    const before = value.slice(0, mark.index).trimEnd()
    if (!mark[2] && AMOUNT_OF.test(value.slice(mark.index! + mark[0].length))) continue
    if (run.length === 0) {
      if (!mark[2] && !LIST_OPENER.test(before)) continue
    } else {
      const onNewLine = /\n\s*$/.test(value.slice(0, mark.index))
      if (!LIST_JOIN.test(before) && !(mark[2] && run[0][2]) && !onNewLine) continue
    }
    run.push(mark)
  }
  if (run.length < 2) return null
  const items: { mark: string; text: string }[] = []
  let tail = ''
  run.forEach((mark, index) => {
    const start = mark.index! + mark[0].length
    const next = run[index + 1]
    if (next) return void items.push({ mark: mark[1], text: listItem(value.slice(start, next.index)) })
    const rest = value.slice(start)
    const end = /[.?!](?=\s|$)/.exec(rest)
    const cut = end ? end.index + (end[0] === '.' ? 0 : 1) : rest.length
    items.push({ mark: mark[1], text: listItem(rest.slice(0, cut)) })
    tail = end ? rest.slice(end.index + 1).trim() : ''
  })
  return items.every((item) => isItem(item.text)) ? { lead: value.slice(0, run[0].index).trim(), items, tail } : null
}

/** How the list of a body is set, as a rule: rows in the template's own look, never one paragraph. */
function listRule(input: TemplatePromptInput): string[] {
  const body = input.slots.find((slot) => slot.key === 'isi')
  const list = body ? bodyList(body.text) : null
  if (!list) return []
  const look = input.system.type.body.look
  const numbered = list.items[0].mark !== '•'
  const row = input.system.furniture.steps
    ? `each item in the template's own step card, with its ${numbered ? 'number in the card\'s circle' : 'bullet in the card\'s circle'}`
    : `each row starts with its ${numbered ? 'number' : 'bullet'} in the template's accent colour, inside a small circle, badge or chip drawn like the template's own shapes (same corner style, outline or fill, in the headline typeface), with the item's text beside it in the body type (${look})`
  return [`List: the ${list.items.length} list items stand as ${list.items.length} separate rows stacked under each other, left aligned, with even spacing, never run together as one paragraph; ${row}. A ${numbered ? 'number' : 'bullet'} never sits apart from its item, and no circle, badge or card is drawn without an item.`]
}

function textLines(input: TemplatePromptInput): string {
  const { system, slots, role } = input
  const { furniture } = system
  const lines = slots.flatMap((slot) => {
    const type = slot.key === 'label' ? null : slot.key === 'judul' ? system.type.headline : slot.key === 'aksen' ? system.type.accent ?? system.type.headline : system.type.body
    const list = slot.key === 'isi' ? bodyList(slot.text) : null
    if (list) {
      return [
        ...(list.lead ? [`- body, before the list (${type?.look}): "${list.lead}"`] : []),
        ...list.items.map((item, index) => `- list item ${index + 1} (${type?.look}), marked ${item.mark === '•' ? 'with a bullet' : `"${item.mark}"`}: "${item.text}"`),
        ...(list.tail ? [`- body, after the list (${type?.look}): "${list.tail}"`] : []),
      ]
    }
    const sentences = slot.text.trim().split(/(?<=[.?!])\s+/)
    // A template with numbered steps sets a body of two sentences as two steps.
    if (furniture.steps && role === 'isi' && slot.key === 'isi' && sentences.length > 1) {
      return sentences.map((sentence, index) => `- step ${index + 1} (${type?.look}, in the template's step card with the number ${index + 1} in its circle): "${sentence}"`)
    }
    return [`- ${SLOT_LABELS[slot.key]}${type ? ` (${type.look})` : ''}: "${slot.text}"`]
  })
  if (furniture.counter) lines.unshift(`- page counter, in the template's counter pill: "${input.index}/${input.total}"`)
  if (furniture.swipe && role !== 'cta') lines.push(`- swipe pill, as in the template: "${input.language === 'en' ? 'Swipe right' : 'Geser ke kanan'}"`)
  return lines.join('\n')
}

const nameFor = (names: TemplateImageNames, role: SlideRole) =>
  names.templates.find((item) => item.role === role)?.name ?? names.templates[0]?.name ?? 'the reference'

function afterCover(names: TemplateImageNames): string {
  if (!names.cover) return 'This slide must look like the next page of the same post as the reference'
  const previous = names.previous ? `, and ${names.previous} is the slide just before this one` : ''
  return `${names.cover} is slide 1 of THIS carousel, already finished${previous}. This slide must look like the next page of the same post`
}

/**
 * Owner, 2026-12-23 (a bulk carousel came out dark on one slide and cream on the next): once slide 1 is drawn, its
 * colours decide the rest, over the colours named in the prompt and the template images.
 */
const coverColours = (names: TemplateImageNames) =>
  names.cover ? [`Colour match: ${names.cover} decides the colours. Use exactly its background colour, text colours and accent colours on this slide, even where the colours listed above or the template images differ; every slide of this carousel has the same background colour.`] : []

/**
 * Owner, 2026-12-23: a pack's sample handle ("@reallygreatsite"), a "REMINDER" sticker and an empty purple box were
 * drawn into a carousel. The template's own words and the shapes that only carry them stay off the slide.
 */
export const TEMPLATE_LEFTOVERS =
  'The template images\' own text is sample text: their handles, web addresses, names, dates, prices and words on stickers, badges, ribbons or labels (such as "@reallygreatsite", "www.reallygreatsite.com", "REMINDER", "NEW") never appear on this slide. A sticker, badge, label, speech bubble or text box of the template that none of the texts above fills is left out, never drawn empty or with words of its own.'

/** The owner's own script may run longer than the template's sample text. */
const LONG_TEXT = 'Some text above is longer than the template\'s own: set that block smaller and on more lines so every word of it fits, never shortened, cut off or covering another block.'

/** The whole prompt of one template slide, from the spec's tpl:cover, tpl:isi and tpl:cta. */
export function buildTemplatePrompt(input: TemplatePromptInput, names: TemplateImageNames, variant: string): string {
  const sistem = systemLine(input, names)
  const text = textLines(input)
  // A post from before 2026-12-23 may still hold a name for the template's logo box.
  const noLogo = input.slots.some((slot) => slot.key === 'label') ? [] : [NO_COPIED_LOGO]
  const dots = `Page dots only if the template images show them: then exactly ${input.total}, with dot ${input.index} marked; a template without page dots gets none.`
  const kind = input.system.imagery[input.role]
  const pictures = input.ownPhoto ? [] : kind === 'photo' ? [PHOTOS] : [NO_PHOTOS]
  const colour = input.system.background.kind === 'duotone_photo' ? [NATURAL_COLOUR] : []
  const long = input.slots.some((slot) => slot.key !== 'label' && slot.text.length > LIMITS[input.role][slot.key][2])
  const rules = [TEMPLATE_RULES, TEMPLATE_LEFTOVERS, ...(long ? [LONG_TEXT] : []), ...listRule(input), dots, ...pictures, ...colour, ...noLogo, ...input.extra].join('\n')
  const follow = coverColours(names).map((line) => `${line}\n`).join('')
  const templateNames = names.templates.map((item) => item.name)
  const range = templateNames.length > 1 ? `${templateNames[0]} to ${templateNames.at(-1)}` : templateNames[0] ?? 'the reference'
  if (input.role === 'cover') {
    return `Design slide 1 of ${input.total} (the cover) of an Instagram carousel, ${input.aspect}.\n${sistem}\nFollow the layout of ${nameFor(names, 'cover')} closely: same background layer, same motifs in the same places, same components and the same type style for each text block. Replace only the content: ${input.scene}.\nColours: ${input.colors}\nText, written exactly, nothing else:\n${text}\n${rules}`
  }
  if (input.role === 'isi') {
    return `Design slide ${input.index} of ${input.total} (an inner slide) of the same Instagram carousel, ${input.aspect}.\n${sistem}\n${afterCover(names)}: same background layer, same photo or illustration treatment, same motifs, same colours, same type sizes and letter case.\nLayout: ${variant}. Build it only from components that exist in ${range}; add no new kinds of shapes, buttons or icons.\nShow: ${input.scene}.\nColours: ${input.colors}\n${follow}Text, written exactly, nothing else:\n${text}\n${rules}`
  }
  const cta = nameFor(names, 'cta')
  const keep = names.cover ? `${afterCover(names).replace(/\. This slide must look like the next page of the same post$/, '')}. Keep the same background layer, motifs, colours and type.` : 'Keep the background layer, motifs, colours and type of the reference.'
  return `Design slide ${input.total} of ${input.total} (the closing slide) of the same Instagram carousel, ${input.aspect}.\n${sistem}\n${keep}\nFollow the layout of ${cta}: keep its closing components (${input.system.ctaParts}) and place the call to action where ${cta} places its own. Components that ${cta} does not have stay off this slide.\nShow: ${input.scene}.\nColours: ${input.colors}\n${follow}Text, written exactly, nothing else:\n${text}\n${rules}`
}

// ── After drawing (QA-FINAL-2 H1, H2) ──────────────────────────────────────────────────────────────────────────────

/** What a drawn slide is read back for: its text, line by line, and which of the template's subjects it shows. */
export function checkPrompt(subjects: string[]): string {
  const shows = subjects.length > 0
    ? `"shows": which of these things appear anywhere in the image, drawn or photographed: ${subjects.map((item) => `"${item}"`).join(', ')}; [] when none.`
    : '"shows": [].'
  return `Read this slide image. Answer only with JSON: {"lines":[],"shows":[]}. "lines": every line of text in the image, top to bottom, copied exactly with its punctuation. ${shows}`
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const tokens = (text: string) => plain(text).match(/[\p{L}\p{N}]+|[.,!?;:]/gu) ?? []
const isWord = (token: string) => /[\p{L}\p{N}]/u.test(token)

/**
 * Where the text read back from a slide differs from the texts it should carry: a punctuation mark that changed
 * between two words ("simpan." drawn as "simpan,"), or more than one word missing (one misread word is allowed).
 */
export function textFaults(expected: string[], lines: string[]): string[] {
  const read = tokens(lines.join(' '))
  const readWords = new Set(read.filter(isWord))
  const faults: string[] = []
  for (const text of expected) {
    const own = tokens(text)
    for (let index = 0; index < own.length; index += 1) {
      if (!isWord(own[index])) continue
      let next = index + 1
      while (next < own.length && !isWord(own[next])) next += 1
      if (next >= own.length) break
      const mark = own.slice(index + 1, next).join('')
      const seen = new Set<string>()
      for (let at = 0; at < read.length; at += 1) {
        if (read[at] !== own[index]) continue
        let after = at + 1
        while (after < read.length && !isWord(read[after])) after += 1
        if (read[after] === own[next]) seen.add(read.slice(at + 1, after).join(''))
      }
      const other = [...seen].find((value) => value !== mark && value !== '' && mark !== '')
      if (other !== undefined && !seen.has(mark)) faults.push(`"${own[index]}${mark} ${own[next]}" was written "${own[index]}${other} ${own[next]}"`)
    }
  }
  const missing = [...new Set(expected.flatMap((text) => tokens(text).filter((token) => isWord(token) && token.length >= 3 && !readWords.has(token))))]
  if (missing.length > 1) faults.push(`words missing or misspelt: ${missing.join(', ')}`)
  return faults
}

/** The template's subjects a drawn slide shows, as faults; one the slide's own scene asks for is allowed. */
export function subjectFaults(subjects: string[], shows: unknown, scene: string): string[] {
  const listed = new Set(subjects)
  const lower = scene.toLowerCase()
  return (Array.isArray(shows) ? shows : []).map((item) => str(item, 40).toLowerCase())
    .filter((item) => listed.has(item) && !lower.includes(item))
    .map((item) => `shows ${item} from the template, which is not this slide's topic`)
}
