import type { ContentLanguage } from './ai-language'
import type { BrandContext, SlideRole } from './brand-options'
import { CAPTION_MAX_LENGTH } from './caption'
import type { ChatMessage } from './nine-router'
import { BULLET, type ScriptSlide } from './script-check'
import { assignScriptPhotos, listPhotos, readPhotoIds, type PhotoChanges, type PhotoGroup } from './slide-photos'
import {
  alignNumbering, applyCase, checkContext, composeSlots, countIssue, coverRepeats, fitSlot, slotCase, slotIssues, slotSpecs, textIssues, unifyCountTerm,
  type CheckContext, type FilledSlot, type Imagery, type ImageryKind, type SlotKey, type SlotSpec, type TemplateSystem,
} from './template-system'

/**
 * The writer of template mode (Shared/carousely/tuning-final/spek/SPEK-KERANGKA.md): an outline first, then the
 * text of each slot within limits the code checks (a slot over them is rewritten on its own, twice at most), then the
 * caption, which carries every detail that did not fit. `ask` is one text request, so this runs without 9Router in
 * tests.
 */

export type Ask = (messages: ChatMessage[]) => Promise<string>

export interface WriterInput {
  topic: string
  slides: number
  brand: BrandContext | null
  /** The owner's approved script, as notes for the outline. */
  note: string | null
  /** That script: its titles and bodies stand on the slides word for word. */
  script?: Pick<ScriptSlide, 'title' | 'body' | 'photos'>[] | null
  language: ContentLanguage
  system: TemplateSystem
  products: (PhotoGroup & { description: string })[]
}

export interface WrittenSlide {
  headline: string
  scene: string
  productGroupIds: string[]
  /** The owner's photos the slide shows (slide-photos.ts). */
  photoIds: string[]
  /** What the AI changes in a photo the owner let it redraw. */
  photoChanges?: PhotoChanges
}

export interface WrittenCarousel {
  title: string
  caption: string
  slides: WrittenSlide[]
  /** For the log and QA: the outline, the final slot texts and what the checks still flagged. */
  outline: Json
  texts: { no: number; role: SlideRole; slots: FilledSlot[] }[]
  issues: string[]
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null
const str = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')

function readJson(content: string): Json | null {
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start === -1 || end < start) return null
  try {
    const value: unknown = JSON.parse(content.slice(start, end + 1))
    return isObject(value) ? value : null
  } catch {
    return null
  }
}

/** The model's answer did not have the shape asked for, twice. */
export class TemplateWriterError extends Error {
  override name = 'TemplateWriterError'
}

// ── Prompts (SPEK-KERANGKA §6, verbatim but for the language line and the scene) ──────────────────────────────────

export const STYLE_BLOCK = `LANGUAGE AND VOICE
- Write all copy in casual, natural Indonesian. Address the reader as "kamu" / "-mu". Never "Anda", never "gue/lo".
- Short, concrete, active sentences. One idea per slide.
- The cover hook is a question the reader already asks themselves, or a real tension in the topic
  (example: "Orderan turun mendadak?"). Build it only from the topic and the input. Never promise results.
- No filler and no ad language. Forbidden: sebenarnya, pada dasarnya, tentunya, sangat penting, perlu diketahui,
  di era digital, di zaman sekarang, tahukah kamu, ternyata, game changer, solusi terbaik, inovatif, terdepan,
  berkualitas tinggi, unik.
- No emoji. No em dashes. Do not repeat a "not X, but Y" pattern.
- Plain words. Use a technical term only if a small online seller would know it; otherwise use an everyday word.
- Write titles in normal sentence case. The code converts them to the template's letter case, so do not type capitals
  yourself, but write titles that still read well in capitals: short, no punctuation inside except a final ? or !.`

export const FACT_BLOCK = `FACTS: YOU MAY USE ONLY (a) THE INPUT JSON AND (b) COMMON GENERAL KNOWLEDGE, PHRASED CAUTIOUSLY AND WITHOUT NUMBERS.
Never invent:
- numbers, percentages, statistics, studies, prices, discounts, dates or deadlines;
- names of people, brands, competitors or places; testimonials or quotes; awards; customer counts; results ("omzet naik");
- products, services, features, locations, opening hours or guarantees of the brand that are not in input.brand.
Promo: use price, discount and period only exactly as written in input.promo. If input.promo is null, write no price,
no discount and no "promo" offer.
Claims about the reader's own business that you cannot know must be a question or use "mungkin" / "bisa jadi".
Causes are hedged unless the input states them.
Technical figures (measurements, temperatures, times): only if in the input, or a very widely known guideline written
with "sekitar" and added to angka_perlu_cek. Never percentages or statistics.
A counting word in a title ("3 cara", "3 hal") must equal the number of content slides.
CTA: only a real Instagram action (simpan, bagikan, komentar), "follow" only if input.brand.handle_ig exists, "hubungi"
only if input.brand.kontak exists. Never invent a link, handle, phone number or website.
If the input is not enough for a point, write a more general point or drop it. Never fill the gap.
If the topic can be read in two ways, choose ONE reading (use input.brand.bidang when present), state it in
"interpretasi", and stay with it.`

const LANGUAGE_LINES: Record<ContentLanguage, string> = {
  id: '',
  en: '\nLANGUAGE OVERRIDE: write every text the reader sees (slides and caption) in natural, casual English instead of Indonesian, addressing the reader as "you". The rules about Indonesian words still apply to their English equivalents.',
  mixed: '\nLANGUAGE OVERRIDE: write in casual Indonesian that mixes in everyday English words where Indonesian speakers on Instagram naturally would.',
}

export const OUTLINE_SYSTEM = `You are the outline editor for Instagram carousels written for Indonesian small-business owners (UMKM).
You do NOT write slide copy yet. You decide what each slide must make the reader understand, and what is left for the caption.

${FACT_BLOCK}

STEPS
1. Read the topic. Decide how it is read (interpretasi). One reading only.
2. List the distinct points the reader needs. Keep the strongest ones. One point = one content slide.
   Never put two points on one slide.
3. Slide count: if input.jumlah_slide_pengaturan is set, use exactly that count (cover + content slides + cta) and move
   the weaker points into detail_ke_caption. Otherwise use 4 to 7 slides in total (2 to 5 content slides).
   More than 5 points: merge similar ones, move the rest to the caption.
4. Order: cover (hook), content slides in a logical order (problem, cause, way out; or step 1, 2, 3), cta last.
5. For every slide write pesan_inti: ONE sentence, at most 20 words, one idea. It is what the reader must understand,
   not the slide text.
6. fakta_pendukung: what supports the message. sumber is "input" or "umum" and nothing else. "umum" facts contain no numbers.
7. detail_ke_caption: everything useful that will NOT fit on a slide (steps, examples, comparisons, short explanations).
   Give each item an id like d2a, d2b, d3a (d + slide number + letter). Nothing useful is thrown away.
8. If the cover promises a count ("3 hal"), the count must equal the number of content slides.
9. cta.aksi: choose one allowed action (see FACTS). Explain the choice in cta.catatan.
10. angka_perlu_cek: list any technical figure you intend to allow later (rule: widely known guideline, "sekitar").
    Usually empty.

Return JSON only, exactly this shape (the "slot" field is added later by code, do not write it):
{ "versi":1, "interpretasi":"", "audiens":"", "hook":"", "jumlah_slide":0,
  "slide":[ {"no":1,"peran":"cover|isi|cta","pesan_inti":"","fakta_pendukung":[{"teks":"","sumber":"input|umum"}],
             "detail_ke_caption":[{"id":"","teks":""}]} ],
  "cta":{"aksi":"","catatan":""}, "angka_perlu_cek":[] }
Write pesan_inti, hook, interpretasi and details in Indonesian.`

const SLOT_NOTES: Record<SlotKey, string> = {
  kicker: 'kicker = a small label above the title, 1 to 3 words (for example "Tips jualan")',
  aksen: 'aksen = a short accent phrase set in the template\'s accent type, 1 to 3 words (for example "Tips hemat")',
  judul: 'judul = the title',
  subjudul: 'subjudul = a subtitle or card title',
  isi: 'isi = the body text',
  tombol: 'tombol = the text on the button',
}

const IMAGERY_SCENE: Record<ImageryKind, string> = {
  photo: 'what the slide\'s photo shows (subject, place, crop), a real scene that fits its message',
  illustration: 'what the slide\'s illustration shows (one clear subject that fits its message)',
  none: 'the template has no photos or illustrations: in a few words, which of its shapes or icons could hint at the message, or "type only"',
}

/** What a scene describes, per slide role when the template pictures them differently (W4). */
function sceneRule(imagery: Imagery): string {
  const kinds = new Set(Object.values(imagery))
  if (kinds.size === 1) return IMAGERY_SCENE[imagery.cover]
  return (['cover', 'isi', 'cta'] as const).map((role) => `on ${role} slides, ${IMAGERY_SCENE[imagery[role]]}`).join('; ')
}

// Owner, 2026-12-23 and 2027-01-02: a housing brand's slides showed made-up houses and rooms. What a slide shows of the
// brand is one of its own photos, placed untouched (photo-area.ts), so the writer picks the photo instead of describing one.
const PHOTO_RULE = `- REAL PHOTOS: input.brand.produk_layanan lists the owner's real products, places and people. "foto" under each are its photos: an id (F1, F2, ...) and tags that say what that photo shows. A chosen photo is placed on the slide exactly as it is; nothing of it is drawn again. So a slide that shows the brand's product, building, rooms, place or people always takes one of these photos: put its id in "foto".
- CHOOSE BY THE TAGS: for each slide take the photo whose tags show what that slide's text talks about (text about the bathroom: a photo tagged kamar mandi; about the house as a whole: a photo tagged fasad). The scene then describes that photo as its tags do. Never describe another angle, room, view or moment of the product: it does not exist.
- Give most slides a photo while unused ones are left, the cover first, each photo on one slide only. When every fitting photo is used, the closing slide may show the cover's photo again.
- When no photo fits a slide's text, "foto" is [] and the scene shows only simple objects or icons of its topic (a key, a calculator, a tape measure, a checklist), with no house, building, room or product in it, not even in the background. Never invent one.
- One photo per slide. Two only when the slide compares two things and each has its own photo.
- ONE MAIN SUBJECT PER POST: pick one listed product (for a housing brand one house type): the one the topic names, else the one that fits best. Every photo comes from it, or from the group of its own interior (a group named after it). Never mix in a photo of another type, even on a slide whose text names several types, unless the topic itself compares them.`

// Owner, 2027-01-01: a brand with one photo of its subject got that same photo on every slide of the carousel.
const NEW_SHOT_RULE = `- A NEW SHOT ON EVERY SLIDE: the same subject may return, the same picture never does. Take each scene from what its own slide says and name its view: one part of the subject close up, a person using or checking it (from behind or the side), another corner or camera angle, or another moment. At most two slides show the whole subject in a wide view, and no two scenes share a view.`

function slotSystem(system: TemplateSystem, table: string, language: ContentLanguage, products: boolean, actionInAccent: boolean): string {
  const used = new Set(Object.values(system.slots).flat().map((slot) => slot.role))
  const notes = (Object.keys(SLOT_NOTES) as SlotKey[]).filter((key) => key === 'judul' || key === 'isi' || table.includes(` ${key} `)).map((key) => `- ${SLOT_NOTES[key]}`)
  return `You write the copy that sits ON the carousel slides, one text per slot, for an Instagram carousel in Indonesian.
The outline is fixed. Do not change the slide order, the roles, or the message of any slide.

${STYLE_BLOCK}${LANGUAGE_LINES[language]}

${FACT_BLOCK}

SLOT LIMITS (hard limits, checked by code; text over a limit will be rejected and rewritten)
${table}
Each line looks like: slide 2 (isi): judul 2-5 words, max 32 characters; isi 6-20 words, max 130 characters, 1-2 sentences.
${notes.join('\n')}

HOW TO WRITE FOR A SLOT
- Write for the slot, not the other way round. If the idea is too long for the slot, say less. The rest already lives
  in detail_ke_caption; never squeeze it in.
- Title = the point in a few words, concrete, no filler. Body = 1 to 2 short sentences, 8 to 18 words is the sweet spot.
- The body must add to the title, not repeat it.
- A body that lists answers, choices or short items (a quiz key, options to pick, things to bring) writes them as one
  numbered run: an optional short lead, then digit, space, item, separated by commas, each item 1 to 4 words
  ("Kunci: 1 tired, 2 boring, 3 excited."). The slide sets it as a list; never write such items as running prose.
- Cover: title is the hook (the user's own topic wording is fine if it fits and already hooks). Subtitle, if the slot
  exists, adds the tension or promises the count ("Cek 3 hal ini dulu."). Kicker, aksen, title and subtitle of the cover
  read as ONE hook: each says something new and none repeats a word of another; a line that would repeat is left empty.
  Name the points with one word everywhere: a cover that promises "3 kebiasaan" never calls them "langkah" or "cara".
- CTA slide: title is a short imperative or a reversal of a common mistake; body is one sentence; button is a verb phrase
  of 2 to 3 words that matches outline.cta.aksi (for "simpan": "Simpan dulu", "Simpan & cek tokomu").${actionInAccent ? '\n- This template\'s CTA slide has no body and no button: its aksen line carries the call to action as a short imperative (for "simpan": "Simpan postingan ini").' : ''}
- Every slot also gets "teks_cadangan": a shorter version with the same message, at most 70% of the character limit.
${used.has('accent') || used.has('kicker') ? '- A kicker or aksen on inner slides that numbers the point uses one word and a digit on every slide: "Cara 1", "Cara 2", "Cara 3" (never "Cara Pertama" or "Cara berikutnya"), and only when the content slides really are steps or ways.\n' : ''}${system.furniture.steps ? '- This template lists numbered steps on its inner slides: write each inner isi as exactly 2 short sentences, one step each.\n' : ''}
SCENE
- For every slide also write "scene": one or two English sentences for the designer: ${sceneRule(system.imagery)}. No words to render, no colours, no layout.
- The scene shows only things of this post's topic. The template's pictures are another brand's content: never name or reuse what they show.
- The cover scene shows exactly the things the content slides are about (the tools, products or place they name), not a
  loosely related image of the topic.
${products ? PHOTO_RULE : NEW_SHOT_RULE}

Return JSON only:
{ "versi":1, "slide":[ { "no":1, "judul":{"teks":"","teks_cadangan":""}, "subjudul":{...}, "isi":{...}, "tombol":{...}, "scene":""${products ? ', "foto":[]' : ''} } ] }
Only include the slots listed for that slide.`
}

const REPAIR = (no: number, role: SlideRole, spec: SlotSpec, current: string, issues: string[]) =>
  `Rewrite ONE slot. Keep the same message and the same tone.
Slide ${no} (${role}), slot "${spec.key}". Current text: "${current}".
Rule broken: ${issues.join('; ')}.
Limit: ${spec.min}-${spec.max} words, max ${spec.chars} characters.
Return JSON only: {"teks":"","teks_cadangan":""}
${FACT_BLOCK}`

const CAPTION_SYSTEM = (language: ContentLanguage) => `You write the Instagram caption for a carousel, in casual Indonesian ("kamu"). The slides are finished; the caption
carries the full explanation that did not fit on them.

${STYLE_BLOCK}${LANGUAGE_LINES[language]}
${FACT_BLOCK}

STRUCTURE
1. hook: one line, at most 125 characters (Instagram shows roughly the first 125 characters before "selengkapnya").
   It must make the reader open the caption, but must not copy the cover title word for word.
2. paragraf: short paragraphs. Together they must cover EVERY item in the outline's detail_ke_caption.
   For each paragraph list the ids it covers in "detail". A paragraph may cover several ids; no id may be left out.
   Follow the slide order. Do not just repeat the slide texts; explain.
3. cta: one line that matches outline.cta.aksi (for "simpan": ask to save the post). Use a handle or contact only if it
   exists in the input.
4. hashtag: 3 to 8 hashtags, relevant and specific: topic words, the brand's field, the audience. Written in lowercase, no
   spaces. Never #fyp, #viral or other reach-bait tags. Never a brand name that is not in the input.
5. Total length (hook + paragraphs + cta + hashtags) at most 2,000 characters; aim for 500 to 1,100.
6. The brand name may appear once, as a sign-off, only if input.brand.nama exists.

Return JSON only:
{ "versi":1, "hook":"", "paragraf":[{"teks":"","detail":["d2a"]}], "cta":"", "hashtag":["#..."] }`

// ── Input ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const CASE_WORD = { upper: 'kapital', title: 'judul', sentence: 'kalimat' } as const

export function writerInput(input: WriterInput): Json {
  const brand = input.brand
  return {
    topik: input.topic,
    brand: {
      nama: brand?.name || null,
      bidang: brand?.category || null,
      deskripsi: brand?.description || null,
      audiens: brand?.audience || null,
      nada: brand?.voice || null,
      fakta: brand?.facts || null,
      produk_layanan: input.products.map((product) => ({ id: product.id, nama: product.title, keterangan: product.description, foto: listPhotos(input.products, product.id) })),
      handle_ig: null,
      kontak: null,
    },
    promo: null,
    catatan_pengguna: input.note,
    bahasa: input.language,
    template: {
      huruf_judul: CASE_WORD[input.system.type.headline.case],
      huruf_isi: CASE_WORD[input.system.type.body.case],
    },
    jumlah_slide_pengaturan: input.slides,
  }
}

const roleAt = (index: number, total: number): SlideRole => (index === 0 ? 'cover' : index === total - 1 ? 'cta' : 'isi')

// ── Outline ─────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Outline {
  json: Json
  slides: Json[]
  details: { id: string; text: string }[]
  action: string
  flagged: string[]
}

function readOutline(content: string, total: number): { outline: Outline | null; issue: string | null } {
  const json = readJson(content)
  const slides = (Array.isArray(json?.slide) ? json.slide : []).filter(isObject)
  if (!json) return { outline: null, issue: 'The answer was not JSON.' }
  if (slides.length !== total) return { outline: null, issue: `V1: the outline has ${slides.length} slides; it must have exactly ${total} (cover, ${total - 2} content slides, cta).` }
  // V1's order is fixed by position: the code knows which slide is which.
  slides.forEach((slide, index) => Object.assign(slide, { no: index + 1, peran: roleAt(index, total) }))
  const details = slides.flatMap((slide) => (Array.isArray(slide.detail_ke_caption) ? slide.detail_ke_caption : []).filter(isObject)
    .map((item) => ({ id: str(item.id), text: str(item.teks) })).filter((item) => item.id && item.text))
  const action = str(isObject(json.cta) ? json.cta.aksi : '').toLowerCase() || 'simpan'
  const flagged = (Array.isArray(json.angka_perlu_cek) ? json.angka_perlu_cek : []).map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
  return { outline: { json, slides, details, action, flagged }, issue: null }
}

// ── Slots ───────────────────────────────────────────────────────────────────────────────────────────────────────────

interface SlotDraft {
  spec: SlotSpec
  text: string
  backup: string
}

const draftText = (value: unknown) => (isObject(value) ? { text: str(value.teks), backup: str(value.teks_cadangan) } : { text: str(value), backup: '' })

function specLine(no: number, role: SlideRole, specs: SlotSpec[]): string {
  return `slide ${no} (${role}): ${specs.map((spec) => `${spec.key} ${spec.min}-${spec.max} words, max ${spec.chars} characters${spec.key === 'isi' ? ', 1-2 sentences' : ''}`).join('; ')}`
}

const required = (role: SlideRole, key: SlotKey) => key === 'judul' || (role === 'isi' && key === 'isi')

/** The slot as its rewrites left it: the first text that passes, else one that is clean and cut to fit. */
function settle(draft: SlotDraft, candidates: { text: string; backup: string }[], context: CheckContext, role: SlideRole): { text: string; issue: string | null } {
  for (const candidate of candidates) {
    if (candidate.text && slotIssues(draft.spec, candidate.text, context).length === 0) return { text: candidate.text, issue: null }
  }
  for (const candidate of candidates) {
    if (candidate.backup && slotIssues(draft.spec, candidate.backup, context, true).length === 0) return { text: candidate.backup, issue: null }
  }
  // A text that only runs long is cut at a sentence or word; one that invents something is never used.
  for (const candidate of candidates) {
    for (const text of [candidate.text, candidate.backup]) {
      if (text && textIssues(text, context).length === 0) {
        const fitted = fitSlot(draft.spec, text)
        if (fitted) return { text: fitted, issue: `${draft.spec.key}: cut to fit ("${text}")` }
      }
    }
  }
  return required(role, draft.spec.key)
    ? { text: '', issue: `${draft.spec.key}: no clean text after the rewrites` }
    : { text: '', issue: `${draft.spec.key}: left out, no clean text` }
}

// ── Caption ─────────────────────────────────────────────────────────────────────────────────────────────────────────

interface CaptionDraft {
  text: string
  issues: string[]
}

const REACH_BAIT = /^#(fyp|fypシ|viral|foryou|foryoupage|xyzbca)$/i

export function readCaption(content: string, details: { id: string }[], action: string, context: CheckContext): CaptionDraft | null {
  const json = readJson(content)
  if (!json) return null
  const hook = str(json.hook)
  const paragraphs = (Array.isArray(json.paragraf) ? json.paragraf : []).filter(isObject)
  const cta = str(json.cta)
  const tags = [...new Set((Array.isArray(json.hashtag) ? json.hashtag : []).map(str).filter((tag) => /^#[\p{L}\p{N}_]+$/u.test(tag)).map((tag) => tag.toLowerCase()))]
  const covered = new Set(paragraphs.flatMap((paragraph) => (Array.isArray(paragraph.detail) ? paragraph.detail.map(str) : [])))
  const body = paragraphs.map((paragraph) => typeof paragraph.teks === 'string' ? paragraph.teks.trim() : '').filter(Boolean)
  if (!hook || body.length === 0 || !cta) return null
  const issues: string[] = []
  const clean = tags.filter((tag) => !REACH_BAIT.test(tag))
  if (clean.length !== tags.length) issues.push('V11: uses #fyp, #viral or another reach-bait hashtag')
  if (clean.length < 3 || clean.length > 8) issues.push(`V11: ${clean.length} hashtags, it must be 3 to 8`)
  if (hook.length > 125) issues.push(`V11: the hook has ${hook.length} characters, at most 125`)
  const missing = details.filter((detail) => !covered.has(detail.id)).map((detail) => detail.id)
  if (missing.length > 0) issues.push(`V12: the paragraphs do not cover ${missing.join(', ')}`)
  if (action === 'simpan' && !/simpan/i.test(cta)) issues.push('V12: the cta must ask the reader to save (simpan) the post')
  const text = [hook, body.join('\n\n'), cta, clean.slice(0, 8).join(' ')].filter(Boolean).join('\n\n')
  if (text.length > 2000) issues.push(`V11: ${text.length} characters, at most 2000`)
  // A numbered list in the caption may count its items.
  const prose = [hook, ...body, cta].join('\n').replace(/^\s*\d+[.)]\s/gm, '')
  issues.push(...textIssues(prose, context).filter((issue) => !issue.startsWith('V5')))
  return { text: text.slice(0, CAPTION_MAX_LENGTH), issues }
}

// ── The owner's own script ──────────────────────────────────────────────────────────────

/** A script slide's text in the template's headline and body blocks, nothing added or shortened (owner, 2027-01-01). */
export function scriptSlots({ title, body }: Pick<ScriptSlide, 'title' | 'body'>): { key: SlotKey; text: string }[] {
  // "•" marks a point for bodyList once the lines are joined.
  const text = body.split('\n').map((row) => row.trim().replace(BULLET, '• $2')).filter(Boolean).join(' ')
  return title ? [{ key: 'judul', text: title }, { key: 'isi', text }] : [{ key: 'judul', text }]
}

// ── The whole carousel ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Outline, slot texts and caption of a template carousel. Each answer that has the wrong shape is asked for once more;
 * slots are rewritten on their own; whatever the checks still find is returned in `issues` (and logged by the caller),
 * never failing a post that is already paid, except an outline or slot answer that cannot be read at all.
 */
export async function writeTemplateCarousel(input: WriterInput, ask: Ask): Promise<WrittenCarousel> {
  const total = input.slides
  const masukan = writerInput(input)
  const masukanText = JSON.stringify(masukan)
  const issues: string[] = []

  // 1. Outline.
  const outlineMessages: ChatMessage[] = [{ role: 'system', content: OUTLINE_SYSTEM + LANGUAGE_LINES[input.language] }, { role: 'user', content: `INPUT: ${masukanText}` }]
  const firstOutline = await ask(outlineMessages)
  const first = readOutline(firstOutline, total)
  const issue = first.issue
  let outline = first.outline
  if (!outline) {
    const again = await ask([...outlineMessages, { role: 'user', content: `Your answer:\n${firstOutline}\n\n${issue} Return the whole JSON again, fixed.` }])
    outline = readOutline(again, total).outline
  }
  if (!outline) throw new TemplateWriterError(issue ?? 'outline')
  const roles = outline.slides.map((_, index) => roleAt(index, total))
  const contentSlides = total - 2
  const context = checkContext(masukanText, contentSlides, total, outline.flagged)
  // A kicker or aksen on a content slide may number its point: "Cara 1" to "Cara N".
  const numbered: CheckContext = { ...context, allowedNumbers: new Set([...context.allowedNumbers, ...Array.from({ length: contentSlides }, (_, n) => String(n + 1))]) }
  const contextFor = (role: SlideRole, key: SlotKey) => (role === 'isi' && (key === 'kicker' || key === 'aksen') ? numbered : context)

  // 2. Slot texts.
  const specs = roles.map((role) => slotSpecs(input.system, role))
  const table = roles.map((role, index) => specLine(index + 1, role, specs[index])).join('\n')
  const actionInAccent = specs[total - 1].some((spec) => spec.key === 'aksen') && !specs[total - 1].some((spec) => spec.key === 'isi' || spec.key === 'tombol')
  const slotMessages: ChatMessage[] = [
    { role: 'system', content: slotSystem(input.system, table, input.language, input.products.length > 0, actionInAccent) },
    { role: 'user', content: `OUTLINE: ${JSON.stringify(outline.json)}\nINPUT: ${masukanText}` },
  ]
  const readSlots = (content: string) => {
    const json = readJson(content)
    const listed = (Array.isArray(json?.slide) ? json.slide : []).filter(isObject)
    return listed.length >= total ? listed.slice(0, total) : null
  }
  const firstSlots = await ask(slotMessages)
  let written = readSlots(firstSlots)
  if (!written) {
    written = readSlots(await ask([...slotMessages, { role: 'user', content: `Your answer:\n${firstSlots}\n\nIt must be JSON with exactly ${total} slides. Return the whole JSON again.` }]))
  }
  if (!written) throw new TemplateWriterError('slots')
  const drafts: SlotDraft[][] = specs.map((list, index) => list.map((spec) => ({ spec, ...draftText(written![index][spec.key]) })))

  // V9 on the cover; the slot that holds the count is the one rewritten.
  const coverIssue = countIssue(drafts[0].map((draft) => draft.text), contentSlides)

  // 3. Rewrites of the slots that break a rule, each on its own, at most twice.
  const settled = input.script ? input.script.map(scriptSlots) : await Promise.all(drafts.map((list, index) => Promise.all(list.map(async (draft) => {
    const slotContext = contextFor(roles[index], draft.spec.key)
    const extra = index === 0 && coverIssue && /\d/.test(draft.text) && countIssue([draft.text], contentSlides) ? [coverIssue] : []
    let current = { text: draft.text, backup: draft.backup }
    const candidates = [current]
    let found = [...slotIssues(draft.spec, current.text, slotContext), ...extra]
    for (let round = 0; round < 2 && found.length > 0; round += 1) {
      const answer = readJson(await ask([{ role: 'user', content: `${REPAIR(index + 1, roles[index], draft.spec, current.text, found)}\nINPUT: ${masukanText}` }]))
      if (!answer) continue
      current = { text: str(answer.teks), backup: str(answer.teks_cadangan) }
      candidates.unshift(current)
      found = [...slotIssues(draft.spec, current.text, slotContext), ...(extra.length > 0 && countIssue([current.text], contentSlides) ? extra : [])]
    }
    const result = found.length === 0 ? { text: current.text, issue: null } : settle(draft, candidates, slotContext, roles[index])
    if (result.issue) issues.push(`Slide ${index + 1}: ${result.issue}`)
    return { key: draft.spec.key, text: result.text }
  }))))

  // One numbering across the content slides, and a cover that reads as one hook (V13).
  if (!input.script) for (const key of ['kicker', 'aksen'] as const) {
    const inner = settled.slice(1, -1)
    const aligned = alignNumbering(inner.map((slots) => slots.find((slot) => slot.key === key)?.text ?? ''))
    inner.forEach((slots, index) => {
      const slot = slots.find((item) => item.key === key)
      if (slot) slot.text = aligned[index]
    })
  }
  for (const key of input.script ? [] : coverRepeats(settled[0])) {
    const slot = settled[0].find((item) => item.key === key)!
    issues.push(`Slide 1: ${key} left out, it repeats the cover ("${slot.text}")`)
    slot.text = ''
  }
  // One word for the points on the cover: "3 kebiasaan" then "tiga langkah" reads as two promises (QA-FINAL-2 H3).
  const unified = input.script ? settled[0].map((slot) => slot.text) : unifyCountTerm(settled[0].map((slot) => slot.text))
  settled[0].forEach((slot, index) => {
    slot.text = unified[index]
  })

  const texts = settled.map((slots, index) => {
    const role = roles[index]
    const cased: FilledSlot[] = slots.filter((slot) => slot.text).map((slot) => ({ key: slot.key, text: applyCase(slot.text, slotCase(input.system, slot.key)) }))
    // No brand-name box: the image model would draw the logo itself; Brand › Logo stamps the real one (owner, 23 Des 2026).
    return { no: index + 1, role, slots: cased }
  })
  const planned: WrittenSlide[] = texts.map((item, index) => ({
    headline: composeSlots(input.system, item.slots),
    scene: str(written![index].scene).slice(0, 600) || str(outline!.slides[index].pesan_inti) || input.topic,
    productGroupIds: [],
    photoIds: readPhotoIds(written![index].foto, input.products),
  }))
  const slides = assignScriptPhotos(planned, input.script ?? null, input.products, input.topic, (_, index) => texts[index].slots.map((slot) => slot.text).join(' '))

  // 4. Caption, from the outline and the final texts.
  const finalText = JSON.stringify(settled.map((slots, index) => ({ no: index + 1, ...Object.fromEntries(slots.map((slot) => [slot.key, slot.text])) })))
  const captionMessages: ChatMessage[] = [
    { role: 'system', content: CAPTION_SYSTEM(input.language) },
    { role: 'user', content: `OUTLINE: ${JSON.stringify(outline.json)}\nFINAL SLIDE TEXT: ${finalText}\nINPUT: ${masukanText}` },
  ]
  const firstCaption = await ask(captionMessages)
  let caption = readCaption(firstCaption, outline.details, outline.action, context)
  if (!caption || caption.issues.length > 0) {
    const problem = caption ? caption.issues.map((item) => `- ${item}`).join('\n') : '- The answer was not the JSON asked for.'
    const second = readCaption(await ask([...captionMessages, { role: 'user', content: `Your answer:\n${firstCaption}\n\nIt breaks these rules:\n${problem}\nReturn the whole JSON again, fixed.` }]), outline.details, outline.action, context)
    if (second && (!caption || second.issues.length <= caption.issues.length)) caption = second
  }
  if (!caption) throw new TemplateWriterError('caption')
  issues.push(...caption.issues.map((item) => `Caption: ${item}`))

  const cover = settled[0].find((slot) => slot.key === 'judul')?.text || input.topic
  return { title: cover.slice(0, 120), caption: caption.text, slides, outline: outline.json, texts, issues }
}
