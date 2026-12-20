/**
 * Limits, choices and checks the browser needs without the message catalogs: the `*-options` modules beside this one
 * carry both languages of a whole page, so a page that only needs one of these imports it from here.
 */
export const BRAND_TEXT_LIMITS = {
  name: 100,
  category: 100,
  description: 1000,
  websiteUrl: 500,
  audience: 300,
  voice: 1000,
  wordsUse: 500,
  wordsAvoid: 500,
  facts: 2000,
  headingFont: 100,
  bodyFont: 100,
  visualStyle: 2000,
  designRules: 1000,
  accountKind: 20,
  designStyle: 40,
  templatePack: 24,
} as const

export const PALETTE_SIZE = 5

export type Json = Record<string, unknown>

export const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null
/** Code points, as the counters and Postgres count them. */
export const lengthOf = (text: string) => Array.from(text).length
export const truncate = (text: string, max: number) => Array.from(text).slice(0, max).join('')

/** A template pack's id: its source template's (see template-options packIdOf). */
export const isPackId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{6,24}$/.test(value)

export const PACK_PREFIX = 'pack:'
export const packReference = (id: string) => `${PACK_PREFIX}${id}`

/** Whether a post's reference names a template pack. */
export const isPackReference = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(PACK_PREFIX) && isPackId(value.slice(PACK_PREFIX.length))

/**
 * The reference choice that lets the server pick the post's Acuan (see startingReference): Mimo's bulk posts and a
 * composer whose Acuan panel did not load. The composer itself shows and sends a concrete one.
 */
export const AUTO_REFERENCE = 'auto'
export const AUTO_PRODUCT = 'auto'
