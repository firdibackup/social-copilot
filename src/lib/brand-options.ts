import type { ContentLanguage } from './ai-language'
import type { LogoPlacement } from './logo-options'
import { createTranslator } from 'use-intl/core'
import type { Locale } from '@/i18n/locale-config'
import id from '../../messages/id/brand.json'
import en from '../../messages/en/brand.json'
/** Fields, limits and validation of the brand kit, shared by the /brand page and the server. */
import { isAccountKind, isDesignStyle } from './design-styles'
import type { ContentStrategy } from './strategy-options'
import { contrastRatio } from './template-brand'
import { BRAND_TEXT_LIMITS, PALETTE_SIZE, isObject, isPackId, lengthOf, type Json } from './content-basics'

export { BRAND_TEXT_LIMITS, PALETTE_SIZE, isObject, isPackId, lengthOf, truncate, type Json } from './content-basics'

export type BrandTextField = keyof typeof BRAND_TEXT_LIMITS

export const FIELD_LABELS: Record<BrandTextField, string> = {
  name: 'Nama brand',
  category: 'Kategori',
  description: 'Deskripsi singkat',
  websiteUrl: 'Website',
  audience: 'Target audiens',
  voice: 'Gaya bahasa',
  wordsUse: 'Kata yang dipakai',
  wordsAvoid: 'Kata yang dihindari',
  facts: 'Fakta brand',
  headingFont: 'Font judul',
  bodyFont: 'Font isi',
  visualStyle: 'Gaya visual',
  designRules: 'Batasan desain',
  accountKind: 'Jenis akun',
  designStyle: 'Gaya desain',
  templatePack: 'Desain pilihan',
}

export const COLOR_ROLES = {
  utama: 'Utama',
  sekunder: 'Sekunder',
  aksen: 'Aksen',
  latar: 'Latar',
  teks: 'Teks',
} as const

export type ColorRole = keyof typeof COLOR_ROLES

export const MAX_COLORS = 6

export const MAX_REFERENCES = 30
export const NOTE_MAX_LENGTH = 500
export const DESCRIPTION_MAX_LENGTH = 1000
/** Logos are uploaded as they are, so they stay small. */
export const MAX_LOGO_BYTES = 2 * 1024 * 1024

export interface BrandColor {
  hex: string
  role: ColorRole
}

export type BrandFields = Record<BrandTextField, string> & { colors: BrandColor[] }

/** The new-account fill: running while it works, failed when a step failed, null otherwise. */
export type SyncStatus = 'running' | 'failed' | null

export interface BrandKit extends BrandFields {
  logoUrl: string | null
  /** Where and how large the logo is stamped on every slide that carries it. */
  logoPlacement: LogoPlacement
  /** The language the content is written in; null while the brand follows the language of the app. */
  contentLanguage: ContentLanguage | null
  syncStatus: SyncStatus
  /** Saved on its own card, apart from the form's fields. */
  strategy: ContentStrategy | null
}

/** What the AI reads from websites and captions, and what the caption prompts use. */
export const PROFILE_FIELDS = [
  'name',
  'category',
  'description',
  'audience',
  'voice',
  'wordsUse',
  'wordsAvoid',
  'facts',
] as const satisfies readonly BrandTextField[]

export type ProfileField = (typeof PROFILE_FIELDS)[number]
export type ProfileText = Pick<BrandFields, ProfileField>
/** The profile text for prompts, with the content strategy when the owner has one. */
export type BrandContext = ProfileText & {
  strategy?: ContentStrategy | null
  /** What every image must or must not show; Mimo reads it to propose changes. */
  designRules?: string
}

export type ReferenceSource = 'upload' | 'website' | 'instagram' | 'discovery'

/**
 * What an image is inside its reference group: a carousel's cover, inner slides and closing slide, or `single`
 * (Umum), a style for any slide; one-image references start as Umum.
 */
export type ReferenceLabel = 'cover' | 'isi' | 'cta' | 'single'

export const REFERENCE_LABELS: Record<ReferenceLabel, string> = { cover: 'Cover', isi: 'Isi', cta: 'CTA', single: 'Umum' }

/** Instagram gives at most 20 slides per carousel. */
export const MAX_GROUP_IMAGES = 20

/** Labels by position: one image stands alone, two are cover and inner slide, more end with a CTA. */
export function labelsForCount(count: number): ReferenceLabel[] {
  if (count <= 1) return count === 1 ? ['single'] : []
  return Array.from({ length: count }, (_, index): ReferenceLabel => {
    if (index === 0) return 'cover'
    return count > 2 && index === count - 1 ? 'cta' : 'isi'
  })
}

const GROUP_RANK: Record<ReferenceLabel, number> = { cover: 0, isi: 1, cta: 2, single: 1 }

/**
 * Images uploaded together as one carousel, in carousel order with the labels the AI read: covers first, then
 * inner slides, then CTAs, each kept in upload order. An image the AI could not read (null) or read as a general
 * design becomes an inner slide, and without a cover the first non-CTA image becomes it. When the AI read none,
 * the upload order is kept and labelled by position.
 */
export function arrangeGroup(read: (ReferenceLabel | null)[]): { order: number[]; labels: ReferenceLabel[] } {
  if (read.every((label) => label === null)) return { order: read.map((_, index) => index), labels: labelsForCount(read.length) }
  if (read.length === 1) return { order: [0], labels: ['single'] }
  const labels = read.map((label): ReferenceLabel => (label === null || label === 'single' ? 'isi' : label))
  if (!labels.includes('cover')) labels[Math.max(0, labels.findIndex((label) => label !== 'cta'))] = 'cover'
  const order = labels.map((_, index) => index).sort((a, b) => GROUP_RANK[labels[a]] - GROUP_RANK[labels[b]] || a - b)
  return { order, labels: order.map((index) => labels[index]) }
}

export interface LabeledImage {
  position: number
  label: ReferenceLabel
}

/** A group's cover, else its photo, else its first image: what stands for the group as a whole. */
export function coverOf<T extends LabeledImage>(images: T[]): T | null {
  const sorted = [...images].sort((a, b) => a.position - b.position)
  return sorted.find((image) => image.label === 'cover') ?? sorted.find((image) => image.label === 'single') ?? sorted[0] ?? null
}

/** What a carousel slide is. */
export type SlideRole = Exclude<ReferenceLabel, 'single'>

/** Each slide's role by its place, as labelsForCount labels a reference group; null for a one-image post. */
export function slideRoles(count: number): (SlideRole | null)[] {
  if (count <= 1) return count === 1 ? [null] : []
  return labelsForCount(count) as SlideRole[]
}

/** A reference image a new post can follow, from one group or from all of the account's. */
export interface PoolImage extends LabeledImage {
  id: string
}

/** Picks one of `items`, or undefined when there are none. */
export type Picker = <T>(items: T[]) => T | undefined

export const pickFirst: Picker = (items) => items[0]
export const pickRandom: Picker = (items) => items[Math.floor(Math.random() * items.length)]

/**
 * The reference image each slide follows, one per role so every inner slide shares one: the cover (or a one-image
 * post) a cover, the inner slides an inner one, the CTA a CTA. A role without an image of its own label takes one
 * Umum image, the same for every such role, else none: never the cover's, which made the inner and CTA slides
 * copy it.
 */
export function planReferenceImages(pool: PoolImage[], roles: (SlideRole | null)[], pick: Picker): (string | null)[] {
  const sorted = [...pool].sort((a, b) => a.position - b.position)
  const withLabel = (label: ReferenceLabel) => sorted.filter((image) => image.label === label)
  const general = pick(withLabel('single'))
  const chosen: Record<SlideRole, PoolImage | undefined> = {
    cover: pick(withLabel('cover')) ?? general,
    isi: pick(withLabel('isi')) ?? general,
    cta: pick(withLabel('cta')) ?? general,
  }
  return roles.map((role) => chosen[role ?? 'cover']?.id ?? null)
}

const ROLE_ORDER = Object.keys(COLOR_ROLES) as ColorRole[]

/** RGB distance under which two colours of different covers count as one (as in extractPalette). */
const SAME_COLOUR = 48
/** Max minus min channel under which a colour reads as white, grey or black rather than a brand colour. */
const NEUTRAL_CHROMA = 40
/** WCAG AA contrast for body text. */
const TEXT_CONTRAST = 4.5
/** WCAG AA contrast for large text and graphics. */
const LARGE_CONTRAST = 3
/** Contrast under which a colour on the background reads as a pastel tint rather than a colour of its own. */
const TINT_CONTRAST = 2

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const chroma = (hex: string) => Math.max(...channels(hex)) - Math.min(...channels(hex))
const sameColour = (a: string, b: string) => {
  const [x, y] = [channels(a), channels(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < SAME_COLOUR
}

/**
 * Brand colours from the palettes of the covers and the logo (each most common first). Roles go by what a colour
 * is, not by its rank: the neutral the images share most is the background (Latar; white without one), the clearest readable one on it
 * the text (Teks), and the brand colours proper (Utama, Sekunder, Aksen) are the coloured ones, never white or grey,
 * because ranking alone made Utama white in about a third of the kits (owner, 2026-12-22) and templates then
 * recoloured their signature colour to white. A brand with no coloured swatch gets one neutral Utama that shows on
 * its background, or none.
 */
export function colorsFromPalettes(palettes: string[][]): BrandColor[] {
  const swatches: { hex: string; score: number }[] = []
  for (const palette of palettes) {
    palette.forEach((raw, rank) => {
      const hex = raw.toLowerCase()
      if (!isHex(hex) || hex.length !== 7) return
      const weight = PALETTE_SIZE - Math.min(rank, PALETTE_SIZE - 1)
      const same = swatches.find((swatch) => sameColour(swatch.hex, hex))
      if (same) same.score += weight
      else swatches.push({ hex, score: weight })
    })
  }
  if (swatches.length === 0) return []
  const byScore = [...swatches].sort((a, b) => b.score - a.score)
  // A logo on a red square is mostly red: that red is the brand colour, so Latar is the most shared neutral.
  const background = byScore.find((swatch) => chroma(swatch.hex) < NEUTRAL_CHROMA)
  const latar = background?.hex ?? '#ffffff'
  const rest = byScore.filter((swatch) => swatch !== background)
  // Only a neutral is Teks: a brand colour there is lost to Utama and reads as a mistake in long text.
  const readable = rest.find((swatch) => chroma(swatch.hex) < NEUTRAL_CHROMA && contrastRatio(swatch.hex, latar) >= TEXT_CONTRAST)
  const teks = readable?.hex ?? (contrastRatio('#111111', latar) >= contrastRatio('#ffffff', latar) ? '#111111' : '#ffffff')
  const shows = (hex: string) => contrastRatio(hex, latar) >= TINT_CONTRAST
  // Stable sort: colours that stand out on the background lead, so a pale blue on white isn't Utama.
  const coloured = rest
    .filter((swatch) => swatch.hex !== teks && chroma(swatch.hex) >= NEUTRAL_CHROMA)
    .sort((a, b) => Number(shows(b.hex)) - Number(shows(a.hex)))
    .map((swatch) => swatch.hex)
  const neutral = rest.find(
    (swatch) => swatch.hex !== teks && chroma(swatch.hex) < NEUTRAL_CHROMA && contrastRatio(swatch.hex, latar) >= LARGE_CONTRAST,
  )
  const brand = coloured.length > 0 ? coloured.slice(0, 3) : neutral ? [neutral.hex] : []
  const roles: Partial<Record<ColorRole, string>> = { utama: brand[0], sekunder: brand[1], aksen: brand[2], latar, teks }
  return ROLE_ORDER.flatMap((role) => (roles[role] ? [{ hex: roles[role], role }] : []))
}

/** A design reference: one photo, or every slide of a carousel with its label. */
export interface BrandReference {
  id: string
  source: ReferenceSource
  /** @account or domain. */
  sourceLabel: string
  permalink: string | null
  /** The post's first line, for a post of the connected account whose caption is known. */
  title?: string
  /** The cover's palette. */
  palette: string[]
  description: string
  note: string
  /** In carousel order; never empty. */
  images: { id: string; url: string; position: number; label: ReferenceLabel }[]
}

export const EMPTY_BRAND: BrandFields = {
  name: '',
  category: '',
  description: '',
  websiteUrl: '',
  audience: '',
  voice: '',
  wordsUse: '',
  wordsAvoid: '',
  facts: '',
  headingFont: '',
  bodyFont: '',
  visualStyle: '',
  designRules: '',
  accountKind: '',
  designStyle: '',
  templatePack: '',
  colors: [],
}

const HEX = /^#[0-9a-f]{6}$/

export const isHex = (value: unknown): value is string => typeof value === 'string' && HEX.test(value)

/** `#ABC` or `abc123` become `#aabbcc` / `#abc123`; anything else is null. */
export function normalizeHex(value: string): string | null {
  const digits = value.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{3}$/.test(digits)) return `#${[...digits].map((digit) => digit + digit).join('')}`
  return /^[0-9a-f]{6}$/.test(digits) ? `#${digits}` : null
}

/** A palette as stored: at most PALETTE_SIZE hex colours. */
export function parsePalette(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > PALETTE_SIZE || !value.every(isHex)) return null
  return value
}

/** Adds `https://` when the owner typed a bare domain. Null when it is not an http(s) URL. */
export function normalizeWebsiteUrl(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname.includes('.')) return null
    return url.toString()
  } catch {
    return null
  }
}

/** Trims, turns textarea CRLF into LF and checks the limit. */
export function readText(input: Json, field: BrandTextField, locale: Locale = 'id'): string | { error: string } {
  const t = createTranslator({ locale, messages: locale === 'en' ? en : id })
  const value = input[field]
  if (value === undefined) return ''
  if (typeof value !== 'string') return { error: t('validation.text1') }
  const text = value.replace(/\r\n/g, '\n').trim()
  const limit = BRAND_TEXT_LIMITS[field]
  return lengthOf(text) > limit ? { error: t('validation.text2', { v0: t(`fields.${field}`), v1: limit }) } : text
}

export function readColors(value: unknown): BrandColor[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_COLORS) return null
  const colors: BrandColor[] = []
  for (const item of value) {
    const hex = isObject(item) && typeof item.hex === 'string' ? normalizeHex(item.hex) : null
    const role = isObject(item) ? item.role : undefined
    if (!hex || typeof role !== 'string' || !Object.hasOwn(COLOR_ROLES, role)) return null
    colors.push({ hex, role: role as ColorRole })
  }
  return colors
}

/** Validates what the brand form sent. The server action's parameter type is only a hint. */
export function parseBrandFields(input: unknown, locale: Locale = 'id'): { fields: BrandFields } | { error: string } {
  const t = createTranslator({ locale, messages: locale === 'en' ? en : id })
  if (!isObject(input)) return { error: t('validation.text1') }
  const fields: BrandFields = { ...EMPTY_BRAND }
  for (const field of Object.keys(BRAND_TEXT_LIMITS) as BrandTextField[]) {
    const text = readText(input, field, locale)
    if (typeof text !== 'string') return text
    fields[field] = text
  }
  if (fields.websiteUrl) {
    const url = normalizeWebsiteUrl(fields.websiteUrl)
    if (!url) return { error: t('validation.text3') }
    if (lengthOf(url) > BRAND_TEXT_LIMITS.websiteUrl) return { error: t('validation.text4') }
    fields.websiteUrl = url
  }
  if (fields.accountKind && !isAccountKind(fields.accountKind)) return { error: t('validation.text5') }
  if (fields.designStyle && !isDesignStyle(fields.designStyle)) return { error: t('validation.text6') }
  if (fields.templatePack && !isPackId(fields.templatePack)) return { error: t('validation.templatePack') }
  const colors = readColors(input.colors)
  if (!colors) return { error: t('validation.text7', { v0: MAX_COLORS }) }
  fields.colors = colors
  return { fields }
}
