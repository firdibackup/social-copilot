/**
 * Buat's Acuan pool: the references and template packs new posts may follow. Each post follows exactly one entry,
 * so its cover, inner slides and CTA stay one design; the pool only varies the design from post to post.
 */

/** The pool entry for the owner's own Instagram carousels: each post takes one of them at random. */
export const OWN_INSTAGRAM = 'ig'

/** Acak tiap post, Bergiliran, Satu saja. */
export const POOL_MODES = ['acak', 'giliran', 'satu'] as const
export type PoolMode = (typeof POOL_MODES)[number]
export const isPoolMode = (value: unknown): value is PoolMode => typeof value === 'string' && (POOL_MODES as readonly string[]).includes(value)

/** The mode in force: the one the owner picked, else Satu saja for one entry and Bergiliran for more. */
export const poolMode = (picked: PoolMode | null, entries: number): PoolMode => picked ?? (entries > 1 ? 'giliran' : 'satu')

/** What the account has now: an entry the owner deleted or a pack taken out of the bank is skipped. */
export interface PoolSource {
  /** Ids of the own Instagram carousels (more than one image). */
  ownCarousels: string[]
  /** Ids of every reference group. */
  groups: string[]
  /** Every pack as a reference (`pack:<id>`). */
  packs: string[]
}

/** The pool's entries that still exist, without repeats; the own-Instagram entry only while there is a carousel. */
export function livePool(pool: string[], source: PoolSource): string[] {
  const exists = (entry: string) =>
    entry === OWN_INSTAGRAM ? source.ownCarousels.length > 0 : source.groups.includes(entry) || source.packs.includes(entry)
  return [...new Set(pool)].filter(exists)
}

/**
 * The Acuan of the next post, '' when the pool is empty. Satu saja takes the first entry, Bergiliran the entry of
 * this `turn`, Acak tiap post any; the own-Instagram entry becomes one of the carousels. `random` is in [0, 1).
 */
export function nextReference(pool: string[], mode: PoolMode, source: PoolSource, turn: number, random: () => number): string {
  const live = livePool(pool, source)
  if (live.length === 0) return ''
  const index = mode === 'satu' ? 0 : mode === 'giliran' ? turn % live.length : Math.floor(random() * live.length)
  const entry = live[index]
  return entry === OWN_INSTAGRAM ? source.ownCarousels[Math.floor(random() * source.ownCarousels.length)] : entry
}

/**
 * The pool of an account that has not chosen one: its own Instagram carousels, else empty, so posts take the
 * Carousely pola. Template packs join only when the owner picks them (owner, 2026-12-22).
 */
export const startingPool = (source: PoolSource): string[] => (source.ownCarousels.length > 0 ? [OWN_INSTAGRAM] : [])

/** The version of a pool saved in the browser; 3 stopped starting pools with a template pack. */
export const POOL_VERSION = 3

/**
 * Whether a saved pool is the template pack an older version put in on its own (one pack, mode never picked): such
 * a pool starts over from startingPool, while one the owner shaped is kept.
 */
export const isOldStartingPool = (pool: string[], version: number, modePicked: boolean): boolean =>
  version < POOL_VERSION && !modePicked && pool.length === 1 && pool[0].startsWith('pack:')
