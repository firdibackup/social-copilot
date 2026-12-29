import 'server-only'
import { AiOutputError, readJson, snippetOf } from '../ai'
import { saysName, type Named } from './reel-named'
import { ANGLES, DISTANCES, FIT_MIN, type Drawing, type ReviewShot } from './reel-prompt'

/** Keeps the pictures of one reel apart and on their sentence: the AI proposes and looks, the rules are kept here. */

/** Nouns a viewer sees as the same picture. */
const ALIKE = [
  ['ship', 'ferry', 'boat', 'vessel', 'liner', 'harbor', 'harbour', 'port'], ['calendar', 'planner', 'agenda', 'diary'], ['phone', 'smartphone', 'cellphone', 'mobile'],
  ['cup', 'mug', 'latte', 'coffee'], ['car', 'vehicle', 'sedan', 'suv'], ['building', 'office', 'tower', 'skyscraper'], ['house', 'homestay', 'guesthouse', 'home'], ['money', 'cash', 'banknote', 'rupiah'],
  ['bag', 'handbag', 'purse', 'tote', 'backpack'], ['motorcycle', 'motorbike', 'scooter'], ['charger', 'powerbank', 'battery'], ['shoe', 'sneaker', 'trainer'], ['laptop', 'computer'],
  ['passenger', 'traveler', 'traveller', 'tourist', 'visitor', 'crowd', 'people', 'queue', 'family'],
]
/** Views an image model likes to add that place an Indonesian story abroad. */
const ABROAD = /\b(?:(?:mount |mt\.? )?fuji|eiffel|big ben|statue of liberty|taj mahal|colosseum|golden gate|great wall|matterhorn|times square|cherry blossoms?|sakura|snowy?|snow-capped)\b/gi

/** What a drawing would make look real and isn't: money, and the emblem of a state. */
const FORGED = /\b(?:bank ?notes?|rupiah|cash(?! register)|currency|money|coins?(?! purse)|dollar bills?|garuda|coat of arms|emblems?|insignia|flags?)\b/gi

/** A made-up one passes for the real work the story is about (QA, 28 Dec 2026: a mural). */
const WORKS = /\b(?:murals?|graffiti|frescoe?s?|sculptures?|statues?|monuments?|(?:oil |wall |famous )paintings?)\b/gi

/** Things that say nothing without the words a drawing may not have: they came out as empty boxes (QA, 28 Dec 2026). */
const BLANK = ['screen', 'phone', 'smartphone', 'cellphone', 'mobile', 'laptop', 'tablet', 'television', 'tv', 'monitor', 'computer', 'display', 'website', 'app',
  'paper', 'document', 'letter', 'page', 'form', 'certificate', 'newspaper', 'magazine', 'notebook', 'clipboard', 'card', 'ticket', 'receipt', 'invoice', 'bill', 'slip', 'envelope',
  'sign', 'signboard', 'billboard', 'board', 'whiteboard', 'blackboard', 'poster', 'banner', 'calendar', 'planner']
const EMPTY = /\b(?:blank|empty|plain|unmarked)\s+(?:white\s+|black\s+)?(?:screens?|displays?|pages?|papers?|sheets?|signs?|signboards?|cards?|tickets?|receipts?|posters?|labels?|calendars?)\b/i

/** Somebody busy with a phone or laptop whose screen can't be seen: the person is the picture. */
const USER = /\b(?:person|people|man|woman|commuter|passenger|worker|student|user|hands?|thumbs?)\b/i
const UNSEEN = /\bfrom behind\b|\bscreens? (?:is |are )?(?:not visible|hidden|out of view|turned away|unseen|facing away)|\bback of the (?:phone|laptop)/i

/** A drawn face of somebody real passes for a photo of them (a governor "confirming" the news, 29 Dec 2026). */
const PERSON = /\b(?:person|people|(?:wo)?m[ae]n|boys?|girls?|child(?:ren)?|couple|famil(?:y|ies)|friends?|crowds?|fans?|visitors?|tourists?|travell?ers?|commuters?|passengers?|workers?|students?|vendors?|sellers?|buyers?|shoppers?|customers?|drivers?|farmers?|officers?|reporters?|speakers?)\b/i
const FACELESS = /\bfrom (?:behind|the back|afar|far away|a distance)\b|\bbacks? (?:to|turned|facing)\b|\bin the distance\b|\bfar away\b|\bsilhouettes?\b|\bfaces? (?:is |are )?(?:not visible|hidden|unseen|out of (?:view|frame))|\b(?:no|without) (?:visible )?faces?\b/i
const OFFICE = /\b(?:(?:vice[- ])?president|governor|(?:prime )?minister|mayor|regent|senator|politician|(?:king|queen)(?!-)|celebrity|idol|singer|actor|actress|spokes(?:man|woman|person))\b/i
const NAMES = /\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)+/gu
/** Who in this drawing is somebody real, whatever side they are seen from. `about`: the news. */
const somebody = ({ subject, picture }: Pick<Drawing, 'subject' | 'picture'>, about: string): string | undefined => {
  const all = `${subject}. ${picture}`
  return all.match(OFFICE)?.[0] ?? (PERSON.test(all) ? all.match(NAMES)?.find((name) => about.includes(name)) : undefined)
}

const words = (text: string) => text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean).map((word) => (word.length > 3 ? word.replace(/s$/, '') : word))
/** The noun a phrase is about: "paper trumpet on a wooden table" is about a trumpet. */
const head = (phrase: string) => words(phrase.split(/\b(?:of|on|in|at|with|next|beside|near|under|inside|from|for|and|holding|using|typing|carrying|looking|watching)\b/i)[0]).at(-1) ?? ''
const kinds = ({ kind }: Pick<Drawing, 'kind'>) => {
  const noun = head(kind)
  return ALIKE.find((group) => group.includes(noun)) ?? [noun]
}
/** Whether two drawings are of the same thing: the noun of one is the noun of the other, or its subject. */
export const sameThing = (one: Pick<Drawing, 'kind' | 'subject'>, other: Pick<Drawing, 'kind' | 'subject'>): boolean =>
  kinds(one).some((noun) => kinds(other).includes(noun) || head(other.subject) === noun) || kinds(other).includes(head(one.subject))

/** Why this may not be drawn, whatever the AI says. `named`: the real event, place or work its sentence names. */
export const forgedIn = ({ subject, picture }: Pick<Drawing, 'subject' | 'picture'>, named: Named | null = null): string[] => {
  const words = `${subject} ${picture}`.toLowerCase()
  return [...new Set([...words.match(FORGED) ?? [], ...words.match(WORKS) ?? [], ...(named && named.kind !== 'jenis' ? named.names.filter((name) => saysName(words, { names: [name] })) : [])])]
}

export type Drawings = Map<number, Drawing>

/** The object in the answer; of an answer that starts over ("Wait, correcting the JSON"), the last whole one. */
export function lastJson(content: string): ReturnType<typeof readJson> {
  const whole = readJson(content)
  if (whole) return whole
  for (const { index } of [...content.matchAll(/^\{/gm)].reverse()) {
    const later = readJson(content.slice(index))
    if (later) return later
  }
  return null
}

/** The drawings in the answer that may be made, why the others may not, and the scenes better off with a card. `made` holds what the reel already has. */
export function readDrawings(content: string, wanted: readonly number[], made: Drawings, about: string, cardsFull = false, named: readonly (Named | null)[] = []): { plans: Drawings; cards: number[]; issues: string[] } {
  const answer = lastJson(content)
  if (!answer) throw new AiOutputError(snippetOf(content))
  const rows: unknown[] = Array.isArray(answer.adegan) ? answer.adegan : []
  const text = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  const products = (Array.isArray(answer.produk) ? answer.produk : []).map((one: { nama?: unknown; jenis?: unknown } | null) => text(one?.nama, 60)).filter((name) => name.length > 2)
  // "9 tas desainer": every scene is about a bag, so another bag is another example, not the same picture again.
  const listed = text(answer.pokok, 40)
  const again = (one: Pick<Drawing, 'kind' | 'subject'>, other: Drawing) => sameThing(one, other)
    && !(listed && sameThing({ kind: listed, subject: listed }, one) && words(one.subject).join(' ') !== words(other.subject).join(' '))
  const cards: number[] = []
  const plans: Drawings = new Map()
  const issues: string[] = []
  for (const scene of wanted) {
    const row = rows.find((one) => Number((one as { no?: unknown } | null)?.no) === scene + 1) as Record<string, unknown> | undefined
    const subject = text(row?.subject, 80)
    const picture = text(row?.picture, 500)
    const kind = text(row?.kind, 40) || head(subject)
    if (row?.kartu === true) {
      if (cardsFull) issues.push(`Adegan ${scene + 1}: harus digambar, jatah kartu di video ini sudah habis. Pilih tempat atau benda nyata dari kalimatnya.`)
      else cards.push(scene)
      continue
    }
    if (!row || !subject || !picture) {
      issues.push(`Adegan ${scene + 1}: belum ada.`)
      continue
    }
    const real = somebody({ subject, picture }, about)
    const abroad = (`${subject} ${picture}`.match(ABROAD) ?? []).filter((name) => !about.toLowerCase().includes(name.toLowerCase()))
    const twin = [...made, ...plans].find(([, other]) => again({ kind, subject }, other))
    const forged = forgedIn({ subject, picture }, named[scene])
    const product = products.find((name) => `${subject} ${picture}`.toLowerCase().includes(name.toLowerCase()))
    const used = USER.test(`${subject} ${picture}`) && UNSEEN.test(`${subject} ${picture}`)
    const blank = used ? picture.match(EMPTY)?.[0] : BLANK.includes(head(kind)) ? kind : BLANK.includes(head(subject)) ? subject : picture.match(EMPTY)?.[0]
    if (forged.length) issues.push(`Adegan ${scene + 1}: ${forged.join(', ')} tidak boleh digambar. Pilih benda lain.`)
    else if (real) issues.push(`Adegan ${scene + 1}: ${real} orang sungguhan, tidak boleh digambar, juga dari belakang. Pilih benda atau tempatnya, atau isi "kartu": true.`)
    else if (PERSON.test(`${kind} ${subject}`) && !FACELESS.test(picture)) issues.push(`Adegan ${scene + 1}: orang hanya boleh dari belakang atau dari jauh. Tulis "seen from behind" di "picture", atau pilih benda lain.`)
    else if (product) issues.push(`Adegan ${scene + 1}: ${product} barang bermerek, tidak boleh digambar. Gambar barang jenis itu tanpa merek kalau kalimatnya bicara umum, atau isi "kartu": true.`)
    else if (blank) issues.push(`Adegan ${scene + 1}: "${blank}" akan tampak kosong karena tidak boleh ada tulisannya. Pilih orang, tempat, atau benda nyata, atau isi "kartu": true.`)
    else if (abroad.length) issues.push(`Adegan ${scene + 1}: ${abroad.join(', ')} bukan dari tempat berita ini.`)
    else if (twin) issues.push(`Adegan ${scene + 1}: "${subject}" sama bendanya dengan "${twin[1].subject}" di adegan ${twin[0] + 1}. Pilih benda lain.`)
    else plans.set(scene, { subject, kind, picture, ...framing(scene, row, new Map([...made, ...plans])) })
  }
  return { plans, cards, issues }
}

/** The wished distance and angle when no other drawing has that pair and the one next to it isn't as far away; else the first free one. */
export function framing(scene: number, wish: { distance?: unknown; angle?: unknown }, others: Drawings): Pick<Drawing, 'distance' | 'angle'> {
  const distances = Object.keys(DISTANCES) as Drawing['distance'][]
  const angles = Object.keys(ANGLES) as Drawing['angle'][]
  // Sorted by how little they differ from the wish; the order of the lists settles the rest.
  const all = angles.flatMap((angle) => distances.map((distance) => ({ distance, angle })))
    .sort((a, b) => Number(b.distance === wish.distance) + Number(b.angle === wish.angle) - Number(a.distance === wish.distance) - Number(a.angle === wish.angle))
  const free = all.filter(({ distance, angle }) => ![...others.values()].some((other) => other.distance === distance && other.angle === angle))
  const near = [scene - 1, scene + 1].flatMap((next) => others.get(next)?.distance ?? [])
  return free.find(({ distance }) => !near.includes(distance)) ?? free[0] ?? all[0]
}

/** What the model wrote in a field that is empty when there is nothing to say; "tidak ada" is nothing too. */
export const saidOf = (value: unknown): string => {
  const text = typeof value === 'string' ? value.trim().slice(0, 80) : ''
  return /^(?:tidak(?: ada)?|tak ada|none|no|kosong|null|n\/a|[-–.]*)$/i.test(text) ? '' : text
}

/**
 * `banned`: money, a state emblem, somebody real or something that passes for the product the story names. `against`: what in it says
 * the opposite of the sentence. `idle`: the title over it tells nothing.
 */
export interface Review { sees: string; fit: number; same: number[]; flaw: string; banned: string; against: string; idle: boolean; /** Where the eye goes, as shares of the frame. */ aim: { x: number; y: number } | null }

const aimOf = (value: unknown): Review['aim'] => {
  const [x, y] = Array.isArray(value) && value.length === 2 ? value.map((share) => Number(share) / 100) : []
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null
}

export function parseReelReview(content: string, count: number): (Review | null)[] {
  const answer = lastJson(content)
  if (!answer) throw new AiOutputError(snippetOf(content))
  const rows: unknown[] = Array.isArray(answer.gambar) ? answer.gambar : []
  return Array.from({ length: count }, (_, index) => {
    const row = rows.find((one) => Number((one as { no?: unknown } | null)?.no) === index + 1) as Record<string, unknown> | undefined
    const fit = Number(row?.cocok ?? NaN)
    // No mark is no check: whoever asked decides what an unchecked picture is worth.
    if (!row || !Number.isFinite(fit)) return null
    return {
      sees: String(row.isi ?? '').slice(0, 80), fit, flaw: String(row.cacat ?? '').trim().slice(0, 80),
      banned: String(row.terlarang ?? '').trim().slice(0, 20), against: saidOf(row.lawan), idle: row.judul_kosong === true, aim: aimOf(row.pusat),
      same: (Array.isArray(row.sama) ? row.sama : []).map((no) => Number(no) - 1).filter((other) => Number.isInteger(other) && other >= 0 && other < count && other !== index),
    }
  })
}

/** Real money and real people may be in a photo; another product under the name of this one may not, drawn or photographed. */
export const isBanned = ({ banned }: Review, by: ReviewShot['by']): boolean => (by === 'ai' ? banned !== '' : by === 'found' && banned === 'merek')

/** The story's own photo opens the reel as long as it is of the story at all. */
const OPENING_MIN = 5
/** What spoils the story's own photo too. A brand, words or a code in it belong to the news. */
const SPOILED = /kosong|buram|gelap|tempel|coret|sensor|stiker|kusam/i

/**
 * The pictures that have to go, with the reason: they don't show their sentence, are flawed, repeat another one, or are
 * drawings nobody checked. Of two that look alike only one goes: a drawing before a photo, else the one that fits less.
 * Two films of one event may look alike, as shots of one concert do; the same film twice never gets this far.
 */
export function reviewFaults(reviews: readonly (Review | null)[], shots: readonly (ReviewShot & { assetId: string })[]): Map<number, string> {
  const faults = new Map<number, string>()
  for (const [index, { by, scene }] of shots.entries()) {
    const review = reviews[index]
    const news = by === 'news'
    if (!review) {
      if (by === 'ai') faults.set(index, 'belum diperiksa')
    } else if (isBanned(review, by)) faults.set(index, `terlarang: menampilkan ${review.banned}`)
    else if (review.flaw && (!news || SPOILED.test(review.flaw))) faults.set(index, `cacat: ${review.flaw}`)
    else if (review.against && !(news && scene === 0)) faults.set(index, `berlawanan dengan kalimatnya: ${review.against}`)
    else if (review.fit < (news && scene === 0 ? OPENING_MIN : FIT_MIN)) faults.set(index, `cocok ${review.fit}: ${review.sees}`)
  }
  const rank = (index: number) => ({ news: 200, found: 100, ai: 0 })[shots[index].by] + (reviews[index]?.fit ?? 0)
  for (const [index, review] of reviews.entries()) {
    for (const other of review?.same ?? []) {
      if (shots[index].assetId === shots[other].assetId || (shots[index].film && shots[other].film) || faults.has(index) || faults.has(other)) continue
      const goes = rank(index) < rank(other) || (rank(index) === rank(other) && index > other) ? index : other
      faults.set(goes, `sama dengan gambar adegan ${shots[goes === index ? other : index].scene + 1}`)
    }
  }
  return faults
}
