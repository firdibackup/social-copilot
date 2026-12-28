/** What a sentence names that a picture can't be taken for unless something says so: this fish, this concert, this mural. */
export const NAMED_KINDS = ['jenis', 'acara', 'tempat', 'karya'] as const
export interface Named {
  /** Every way it may be written under a picture: "ikan tenggiri", "mackerel", "Scomberomorus commerson". */
  names: string[]
  kind: (typeof NAMED_KINDS)[number]
}

const plain = (text: string) => ` ${text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
/** Whether the text has one of these names as whole words. */
export const saysName = (text: string, { names }: Pick<Named, 'names'>): boolean => names.some((name) => plain(name).trim() !== '' && plain(text).includes(plain(name)))

/**
 * What a picture may be for a scene that names something: 'exact' when its caption or what is legible in it says so.
 * Without that, another kind of fish is never shown, and any other event, place or work only in general, under words on
 * the screen that don't name it.
 */
export function standsFor(named: Named | null, evidence: string, onScreen: string): 'exact' | 'general' | 'no' {
  if (!named || saysName(evidence, named)) return 'exact'
  return named.kind === 'jenis' || saysName(onScreen, named) ? 'no' : 'general'
}

export function readNamed(value: unknown): Named | null {
  const row = (value && typeof value === 'object' ? value : {}) as { nama?: unknown; jenis?: unknown }
  const names = (Array.isArray(row.nama) ? row.nama : [row.nama]).map((name) => String(name ?? '').trim()).filter((name) => name.length > 2).slice(0, 6)
  const kind = NAMED_KINDS.find((one) => one === row.jenis)
  return kind && names.length ? { names, kind } : null
}
