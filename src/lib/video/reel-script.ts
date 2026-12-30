import 'server-only'
import { randomUUID } from 'node:crypto'
import { AiOutputError, snippetOf } from '../ai'
import { withoutRelativeDay } from '../boost-article'
import type { ContentLanguage } from '../ai-language'
import type { BoostStory } from '../boost-script'
import type { BrandContext } from '../brand-options'
import { clip } from '../script-options'
import { TEMPLATE_CAPTION_MAX } from '../template-fill-ai'
import type { Motion } from './doc'
import { VideoError } from './error'
import { REEL_PICTURES, VOICE_TEXT_MAX, type ReelPicture, type ReelScene } from './options'
import { lastJson } from './reel-drawings'
import { isSilence, sentencesOf, unknownNumbers } from './reel-facts'
import { showsProduct } from './reel-named'
import { ABOUT_SOURCE, askWriters, DRESSERS, scenesOf, toldStory, writeNarration, type NarrationScene } from './reel-narration'
import { buildDressMessages, CAPTION_LEAD_MAX, COVER_TITLE_MAX, dressFixMessage, HASHTAGS, reelSourceLine } from './reel-prompt'
import type { NarrationLine } from './reel-text'
import { brokenMark, misread, repairSpoken, shownOf } from './spoken'

export interface ReelScript {
  scenes: ReelScene[]; caption: string; sensitive: boolean
  /** The words on the first cover. */
  cover: string
  /** People died or were hurt, or a disaster struck. */
  grief: boolean
  /** Fraud, theft, a scandal: no trader, shop or person in the picture who could be taken for the culprit. */
  crime: boolean
  /** Grief, a disaster, an accident or a crime: no Reels is made of it, for nobody. */
  offLimits: boolean
  /** Grief gets no pictures by AI; a fraud may. */
  mayDraw: boolean
  /** The one branded product the whole story is about: no other picture than the news's own or one of exactly it. */
  product?: string
}

const HARD = /\b(meninggal|(?:me)?tewas(?:kan)?|wafat|jenazah|mayat|(?<!suka (?:dan )?)duka|pembunuhan|dibunuh|mutilasi|penembakan|penikaman|penganiayaan|dianiaya|penculikan|diculik|bunuh diri|pemerkosaan|pelecehan|terorisme|kerusuhan|korban (?:jiwa|luka|tewas)|dies|died|dead|killed|murder)\b/i
const EVENT = /\b(banjir(?! (?:promo|diskon|order|pesanan|produk|impor|barang|pujian|hadiah|pengunjung))|kebanjiran(?! (?:order|pesanan))|gempa|(?:tanah )?longsor|tsunami|bencana|erupsi|gunung meletus|puting beliung|karhutla|kecelakaan|tabrakan|tertabrak|terguling|tenggelam|kebakaran|terbakar|luka-luka|korban (?:hilang|selamat)|earthquakes?|floods?|landslides?|eruptions?|wildfires?|crash(?:es|ed)?)\b/i
const TIPS = /\b(tips|cara|cegah|mencegah|pencegahan|hindari|menghindari|kiat|langkah|aturan|risiko|bahaya|berbahaya|bisa (?:memicu|picu|menyebabkan)|agar|supaya|how to|avoid|prevent|risk)\b/i
const DIVISIVE = /\b(sara|pemilu|pilkada)\b/i
const TENSE = /\b(korban|korupsi|tersangka|demo)\b/i
const CRIME = /\b([pm]enipu(?:an)?|penyelundupan|pembobolan|dibobol|pencabulan|(?:di|ter)?tipu(?:an)?|(?:pen|men|di)?curi(?:an)?(?! (?:perhatian|hati|start|waktu|pandang))|maling|(?:pe)?rampok(?:an)?|begal|jambret|pemerasan|pemalsuan|(?<!\b(?:mata|gigi|kuku|rambut|bunga|tanaman|daun) )palsu|gadungan|penggelapan|judol|judi|narkoba|korupsi|suap|pungli|tersangka|terdakwa|kriminal|kejahatan|skandal|bodong|scam(?:s|mers?)?|fraud|theft|thie(?:f|ves)|fake|scandal|corruption)\b/i
const LEAD = 500

/**
 * Whether the story tells by itself, before anything is written or paid, that no Reels is made of it: its title or summary
 * speaks of a death, a disaster, an accident or a crime, or its article opens with a death. A story that may only be
 * advice against one ("Cegah kebakaran dari power bank") is left to the writer, who reads it whole.
 */
export function isGriefOrCrime({ title, summary, article = '' }: Pick<BoostStory, 'title' | 'summary'> & Partial<Pick<BoostStory, 'article'>>): boolean {
  const about = `${title} ${summary}`
  return HARD.test(`${about} ${article.slice(0, LEAD)}`) || ((EVENT.test(about) || CRIME.test(about)) && !TIPS.test(about))
}

const flat = (value: unknown, max: number) => typeof value === 'string' ? clip(value.replace(/\s+/g, ' ').trim(), max) : ''
/** Text for the eye: a marker the writer left in shows its shown half. */
const shownText = (value: unknown, max: number) => typeof value === 'string' ? flat(shownOf(value), max) : ''
const pick = <T extends string>(value: unknown, allowed: readonly T[], otherwise: T): T => allowed.find((one) => one === value) ?? otherwise
const recordOf = (value: unknown) => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** The product the whole story is about: the one the writer names, if the title or summary has it, else the only one its scenes name. */
function leadProduct(claimed: string, scenes: readonly ReelScene[], { title, summary }: BoostStory): string | undefined {
  if (claimed) return showsProduct(`${title} ${summary}`, claimed) ? claimed : undefined
  const named = [...new Set(scenes.flatMap(({ product }) => product || []))].sort((a, b) => a.length - b.length)
  return named.length && named.every((name) => showsProduct(name, named[0])) && showsProduct(title, named[0]) ? named[0] : undefined
}

/** The words alone: what must be the same in the narration and in what is read out. */
const wordsOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const KEYS_MAX = 3
const MOTIONS: readonly Motion[] = ['zoomIn', 'zoomOut']

const TAG = /#[\p{L}\p{N}_]+/gu
/** Tags that say nothing of the story. */
const EMPTY_TAG = /^#(?:fyp|foryou|foryoupage|viral|trending|explore|xyzbca)/i

/** What the story doesn't have leaves the caption, the source line stands in it once, and the hashtags close it. */
function tidyCaption(written: string, story: BoostStory, source: string): string {
  const facts = toldStory(story)
  const tags = [...new Set(written.match(TAG))].filter((tag) => !EMPTY_TAG.test(tag)).slice(0, HASHTAGS.most).join(' ')
  const body = written.split('\n').filter((line) => !line.includes(story.url))
    .map((line) => sentencesOf(line.replace(TAG, '')).filter((one) => !isSilence(one, facts) && !unknownNumbers(one, facts).length).join(' ').trim())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim()
  const end = [source, tags].filter(Boolean).join('\n\n')
  return body && `${clip(body, TEMPLATE_CAPTION_MAX - end.length - 2)}\n\n${end}`
}

/** Whether people who search for the story can find its reel. */
function captionIssues(caption: string, keyword: string, story: BoostStory): string[] {
  const { title, summary, article } = toldStory(story)
  const lead = caption.split('\n')[0]
  const known = !!keyword && keyword.split(/\s+/).length <= 4 && wordsOf(`${title} ${summary} ${article}`).includes(wordsOf(keyword))
  const tags = caption.match(TAG)?.length ?? 0
  const about = ABOUT_SOURCE.test(`${title} ${summary}`) ? [] : caption.split('\n').filter((line) => !line.includes(story.url)).flatMap(sentencesOf).filter((one) => !one.startsWith('#') && ABOUT_SOURCE.test(one))
  return [
    ...(known ? [] : ['"kata_kunci_utama" harus 1 sampai 4 kata yang ada di berita.']),
    ...(known && !wordsOf(lead).includes(wordsOf(keyword)) ? [`Baris pertama caption harus memuat "${keyword}".`] : []),
    ...(lead.length > CAPTION_LEAD_MAX ? [`Baris pertama caption paling banyak ${CAPTION_LEAD_MAX} huruf.`] : []),
    ...about.map((one) => `Caption: "${one}" membicarakan sumbernya. Ceritakan kejadiannya langsung.`),
    ...(tags < HASHTAGS.least ? [`Caption ditutup ${HASHTAGS.least} sampai ${HASHTAGS.most} hashtag topik.`] : []),
  ]
}

/** The words on the cover: with the topic people search for, short enough to read in a grid, nothing the story lacks. */
function coverTitle(written: string, keyword: string, story: BoostStory): { cover: string; issues: string[] } {
  const title = written.replace(/[.\s]+$/, '')
  const named = !keyword || wordsOf(title).includes(wordsOf(keyword))
  const issues = [
    ...(title && named ? [] : [`"judul_sampul" harus memuat "${keyword}".`]),
    ...(title.length > COVER_TITLE_MAX ? [`"judul_sampul" paling banyak ${COVER_TITLE_MAX} huruf.`] : []),
    ...(unknownNumbers(title, toldStory(story)).length ? ['"judul_sampul" memuat angka yang tidak ada di berita.'] : []),
  ]
  return { cover: issues.length ? story.title : title, issues }
}

/**
 * The narration with what the voice and the pictures need. Its words are the narration's own: a scene the answer worded
 * differently is read out as it was written. `issues` is what another round could better.
 */
export function readDress(content: string, scenes: readonly NarrationScene[], story: BoostStory, language: ContentLanguage): { script: ReelScript; issues: string[] } {
  const answer = lastJson(content)
  const rows = new Map(listOf(answer?.adegan).map((value) => [Number(recordOf(value).no), recordOf(value)]))
  if (!answer || !rows.size) throw new AiOutputError(snippetOf(content))
  const about = `${story.title} ${story.summary}`
  const grief = answer.duka === true || HARD.test(about) || (EVENT.test(about) && !(answer.duka === false && TIPS.test(about)))
  const sensitive = answer.sensitif === true || grief || DIVISIVE.test(about) || TENSE.test(about)
  const crime = CRIME.test(about)
  const offLimits = grief || answer.kejahatan === true || (crime && !(answer.kejahatan === false && TIPS.test(about)))
  const mayDraw = !sensitive || (crime && !grief && !DIVISIVE.test(about))
  const issues: string[] = []
  const dressed = scenes.map(({ text, chapter }, index): ReelScene => {
    const row = rows.get(index + 1)
    const visual = recordOf(row?.visual)
    const said = flat(row?.suara, VOICE_TEXT_MAX)
    const same = !!said && !brokenMark(said) && wordsOf(shownOf(said)) === wordsOf(text)
    if (!row) issues.push(`Adegan ${index + 1} belum ada.`)
    else if (!same) issues.push(`Adegan ${index + 1}: "suara" harus kata demi kata sama dengan naskahnya, penanda {tampil|ucap} lengkap dua bagian: ${text}`)
    else if (language !== 'en') {
      const wrong = misread(said)
      if (wrong.length) issues.push(`Adegan ${index + 1}: bagian ucap tidak sama dengan yang tampil: ${wrong.join(', ')}.`)
      if (/\d/.test(said.replace(/\{[^}]*\}/g, ''))) issues.push(`Adegan ${index + 1}: angka di luar penanda. Tulis {tampil|ucap}.`)
    }
    const queries = [...new Set(listOf(visual.kata_kunci).map((query) => shownText(query, 60)).filter(Boolean))].slice(0, 3)
    if (row && !queries.length) issues.push(`Adegan ${index + 1}: "kata_kunci" gambar kosong.`)
    const keys = listOf(row?.kunci).map((key) => shownText(key, 40)).filter((key) => key && wordsOf(text).includes(wordsOf(key))).slice(0, KEYS_MAX)
    const wanted: ReelPicture = pick(visual.jenis, REEL_PICTURES, 'commons_foto')
    return {
      id: randomUUID(), voice: text, say: same ? repairSpoken(said) : text, queries, scene: shownText(visual.adegan_ai, 400),
      product: shownText(visual.produk, 60) || undefined, picture: !mayDraw && wanted === 'gambar_ai' ? 'commons_foto' : wanted,
      motion: MOTIONS[index % MOTIONS.length], transition: sensitive && index ? 'fade' : 'none',
      ...((chapter || keys.length) && { mark: { ...(chapter && { chapter }), ...(keys.length && { keys }) } }),
    }
  })
  const written = typeof answer.caption === 'string' ? withoutRelativeDay(shownOf(answer.caption).replace(/\r\n/g, '\n')).trim() : ''
  const caption = tidyCaption(written, story, reelSourceLine(story, language)) || `${scenes[0].text}\n\n${reelSourceLine(story, language)}`
  const keyword = shownText(answer.kata_kunci_utama, 60)
  const { cover, issues: ofCover } = coverTitle(shownText(answer.judul_sampul, 120), keyword, story)
  issues.push(...captionIssues(caption, keyword, story), ...ofCover)
  const product = leadProduct(shownText(answer.produk_utama, 60), dressed, story)
  return { script: { scenes: dressed, caption, cover, sensitive, grief, crime, offLimits, mayDraw, ...(product && { product }) }, issues }
}

const TRIES = 3

/** Takes the approved lines, or writes the story first (reel-narration.ts), then has every scene of it made ready. The words never change after that. */
export async function writeReelScript(story: BoostStory, brand: BrandContext | null, language: ContentLanguage, signal: AbortSignal, approved?: NarrationLine[]): Promise<ReelScript> {
  const scenes = scenesOf(approved ? { lines: approved } : await writeNarration(story, language, signal))
  const messages = buildDressMessages(story, scenes.map(({ text }) => text), brand, language)
  let best: { script: ReelScript; issues: string[] } | null = null
  let retry: typeof messages = []
  for (let attempt = 0; attempt < TRIES && (!best || (attempt < 2 && best.issues.length)); attempt++) {
    const answer = await askWriters(DRESSERS, [...messages, ...retry], signal)
    try {
      const next = readDress(answer, scenes, story, language)
      if (next.script.offLimits) throw new VideoError('story_sensitive')
      if (!best || next.issues.length < best.issues.length) best = next
      retry = [{ role: 'assistant', content: answer }, { role: 'user', content: dressFixMessage(next.issues) }]
    } catch (error) {
      if (!(error instanceof AiOutputError)) throw error
      retry = []
    }
  }
  if (!best) throw new VideoError('script', 'adegan tidak terbaca')
  if (best.issues.length) console.warn('[video] adegan dipakai dengan catatan:', best.issues)
  return best.script
}
