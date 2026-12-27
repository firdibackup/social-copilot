import 'server-only'
import { AiOutputError, readJson, snippetOf } from '../ai'
import { ANGLES, DISTANCES, FIT_MIN, type Drawing, type ReviewShot } from './reel-prompt'

/** Keeps the pictures of one reel apart and on their sentence: the AI proposes and looks, the rules are kept here. */

/** Nouns a viewer sees as the same picture. */
const ALIKE = [
  ['ship', 'ferry', 'boat', 'vessel', 'liner', 'harbor', 'harbour', 'port'], ['calendar', 'planner', 'agenda', 'diary'], ['phone', 'smartphone', 'cellphone', 'mobile'],
  ['cup', 'mug', 'latte', 'coffee'], ['car', 'vehicle', 'sedan', 'suv'], ['building', 'office', 'tower', 'skyscraper'], ['house', 'homestay', 'guesthouse', 'home'], ['money', 'cash', 'banknote', 'rupiah'],
  ['bag', 'handbag', 'purse', 'tote', 'backpack'], ['motorcycle', 'motorbike', 'scooter'], ['charger', 'powerbank', 'battery'], ['shoe', 'sneaker', 'trainer'], ['laptop', 'computer'],
  // What stands in for money: one of them says it, a second one is an empty paper again.
  ['wallet', 'receipt', 'card', 'bill', 'invoice', 'slip', 'paper'],
  ['passenger', 'traveler', 'traveller', 'tourist', 'visitor', 'crowd', 'people', 'queue', 'family'],
]
/** Views an image model likes to add that place an Indonesian story abroad. */
const ABROAD = /\b(?:(?:mount |mt\.? )?fuji|eiffel|big ben|statue of liberty|taj mahal|colosseum|golden gate|great wall|matterhorn|times square|cherry blossoms?|sakura|snowy?|snow-capped)\b/gi

/** What a drawing would make look real and isn't: money, and the emblem of a state. */
const FORGED = /\b(?:bank ?notes?|rupiah|cash(?! register)|currency|money|coins?(?! purse)|dollar bills?|garuda|coat of arms|emblems?|insignia|flags?)\b/gi

const words = (text: string) => text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean).map((word) => (word.length > 3 ? word.replace(/s$/, '') : word))
/** The noun a phrase is about: "paper trumpet on a wooden table" is about a trumpet. */
const head = (phrase: string) => words(phrase.split(/\b(?:of|on|in|at|with|next|beside|near|under|inside|from|for|and)\b/i)[0]).at(-1) ?? ''
const kinds = ({ kind }: Pick<Drawing, 'kind'>) => {
  const noun = head(kind)
  return ALIKE.find((group) => group.includes(noun)) ?? [noun]
}
/** Whether two drawings are of the same thing: the noun of one is the noun of the other, or its subject. */
export const sameThing = (one: Pick<Drawing, 'kind' | 'subject'>, other: Pick<Drawing, 'kind' | 'subject'>): boolean =>
  kinds(one).some((noun) => kinds(other).includes(noun) || head(other.subject) === noun) || kinds(other).includes(head(one.subject))

interface Product { name: string; kind: string }
/** A product the story names is never drawn, also not without its logo or in somebody's hands: the drawing would show another one (CEO, 27 Dec 2026). */
const showsProduct = (drawing: Pick<Drawing, 'kind' | 'subject' | 'picture'>, { name, kind }: Product): boolean =>
  words(`${drawing.kind} ${drawing.subject} ${drawing.picture}`).some((word) => kinds({ kind }).includes(word)) || (name.length > 2 && `${drawing.subject} ${drawing.picture}`.includes(name))

/** Why this may not be drawn, whatever the AI says. */
export const forgedIn = ({ subject, picture }: Pick<Drawing, 'subject' | 'picture'>): string[] => [...new Set(`${subject} ${picture}`.toLowerCase().match(FORGED) ?? [])]

export type Drawings = Map<number, Drawing>

/** The drawings in the answer that may be made, and why the others may not. `made` holds what the reel already has. */
export function readDrawings(content: string, wanted: readonly number[], made: Drawings, about: string): { plans: Drawings; issues: string[] } {
  const answer = readJson(content)
  if (!answer) throw new AiOutputError(snippetOf(content))
  const rows: unknown[] = Array.isArray(answer.adegan) ? answer.adegan : []
  const text = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  const products = (Array.isArray(answer.produk) ? answer.produk : []).map((one: { nama?: unknown; jenis?: unknown } | null): Product => ({ name: text(one?.nama, 60), kind: text(one?.jenis, 40) })).filter(({ kind }) => kind)
  const plans: Drawings = new Map()
  const issues: string[] = []
  for (const scene of wanted) {
    const row = rows.find((one) => Number((one as { no?: unknown } | null)?.no) === scene + 1) as Record<string, unknown> | undefined
    const subject = text(row?.subject, 80)
    const picture = text(row?.picture, 500)
    const kind = text(row?.kind, 40) || head(subject)
    if (!row || !subject || !picture) {
      issues.push(`Adegan ${scene + 1}: belum ada.`)
      continue
    }
    const abroad = (`${subject} ${picture}`.match(ABROAD) ?? []).filter((name) => !about.toLowerCase().includes(name.toLowerCase()))
    const twin = [...made, ...plans].find(([, other]) => sameThing({ kind, subject }, other))
    const forged = forgedIn({ subject, picture })
    const product = products.find((one) => showsProduct({ kind, subject, picture }, one))
    if (forged.length) issues.push(`Adegan ${scene + 1}: ${forged.join(', ')} tidak boleh digambar. Pilih benda lain.`)
    else if (product) issues.push(`Adegan ${scene + 1}: ${product.name || product.kind} barang bermerek, tidak boleh digambar. Pilih benda lain dari kalimatnya, tanpa ${product.kind} di mana pun pada gambarnya.`)
    else if (abroad.length) issues.push(`Adegan ${scene + 1}: ${abroad.join(', ')} bukan dari tempat berita ini.`)
    else if (twin) issues.push(`Adegan ${scene + 1}: "${subject}" sama bendanya dengan "${twin[1].subject}" di adegan ${twin[0] + 1}. Pilih benda lain.`)
    else plans.set(scene, { subject, kind, picture, ...framing(scene, row, new Map([...made, ...plans])) })
  }
  return { plans, issues }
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

/** `banned`: money, a state emblem or something that passes for the product the story names. */
export interface Review { sees: string; fit: number; same: number[]; flaw: string; banned: string }

export function parseReelReview(content: string, count: number): (Review | null)[] {
  const answer = readJson(content)
  if (!answer) throw new AiOutputError(snippetOf(content))
  const rows: unknown[] = Array.isArray(answer.gambar) ? answer.gambar : []
  return Array.from({ length: count }, (_, index) => {
    const row = rows.find((one) => Number((one as { no?: unknown } | null)?.no) === index + 1) as Record<string, unknown> | undefined
    if (!row) return null
    const fit = Number(row.cocok)
    return {
      sees: String(row.isi ?? '').slice(0, 80), fit: Number.isFinite(fit) ? fit : 10, flaw: String(row.cacat ?? '').trim().slice(0, 80),
      banned: String(row.terlarang ?? '').trim().slice(0, 20),
      same: (Array.isArray(row.sama) ? row.sama : []).map((no) => Number(no) - 1).filter((other) => Number.isInteger(other) && other >= 0 && other < count && other !== index),
    }
  })
}

/** Real money may be in a photo; another product under the name of this one may not, drawn or photographed. */
export const isBanned = ({ banned }: Review, by: ReviewShot['by']): boolean => (by === 'ai' ? banned !== '' : by === 'found' && banned === 'merek')

/**
 * The pictures that have to go, with the reason: they don't show their sentence, are flawed, or repeat another one. Of
 * two that look alike only one goes: a drawing before a photo, else the one that fits less. The story's own photo stays.
 */
export function reviewFaults(reviews: readonly (Review | null)[], shots: readonly (ReviewShot & { assetId: string })[]): Map<number, string> {
  const faults = new Map<number, string>()
  for (const [index, review] of reviews.entries()) {
    if (!review || shots[index].by === 'news') continue
    if (isBanned(review, shots[index].by)) faults.set(index, `terlarang: menampilkan ${review.banned}`)
    else if (review.flaw) faults.set(index, `cacat: ${review.flaw}`)
    else if (review.fit < FIT_MIN) faults.set(index, `cocok ${review.fit}: ${review.sees}`)
  }
  const rank = (index: number) => ({ news: 200, found: 100, ai: 0 })[shots[index].by] + (reviews[index]?.fit ?? 0)
  for (const [index, review] of reviews.entries()) {
    for (const other of review?.same ?? []) {
      if (shots[index].assetId === shots[other].assetId || faults.has(index) || faults.has(other)) continue
      const goes = rank(index) < rank(other) || (rank(index) === rank(other) && index > other) ? index : other
      if (shots[goes].by !== 'news') faults.set(goes, `sama dengan gambar adegan ${shots[goes === index ? other : index].scene + 1}`)
    }
  }
  return faults
}

/** How good a picture is in its place, to tell a new one from the one it replaced: a flaw is worst, then one that repeats another. */
export const reviewScore = ({ fit, flaw, banned }: Review, fault: string | undefined): number => (flaw || (fault && banned) ? 0 : fault && fit >= FIT_MIN ? 3 : fit)
