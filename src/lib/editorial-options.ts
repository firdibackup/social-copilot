/**
 * The writing reference of a brand (Brand › Akun acuan tulisan): one public Instagram account in the same niche whose
 * best carousels show the script writer how a hook is paid off, how the content is ordered and how the CTA is
 * written. Only patterns are kept, never the account's facts, prices, promos, claims or words. Pure, shared by the
 * worker, the writer and the Brand page.
 */

export const EDITORIAL_STATUSES = ['pending', 'running', 'ready', 'none', 'failed'] as const
export type EditorialStatus = (typeof EDITORIAL_STATUSES)[number]

/** The patterns of one of the account's carousels. */
export interface EditorialExample {
  permalink: string | null
  likes: number | null
  comments: number | null
  /** Its likes and comments against the median of the account's carousels read (1 = typical); null without counts. */
  lift: number | null
  slides: number
  /** The hook's shape, not its words, e.g. "angka + kesalahan umum + akibatnya bagi pembaca". */
  hook: string
  /** What each slide does, in order. */
  structure: string[]
  /** The angle the post takes on its topic. */
  angle: string
  /** What the reader gets out of it. */
  benefit: string
  /** How the closing slide asks for an action. */
  cta: string
  /** The one thing worth adapting. */
  pattern: string
}

export interface EditorialCandidate {
  username: string
  followers: number | null
  fit: boolean
  reason: string
}

export interface EditorialReference {
  status: EditorialStatus
  requestedUsername: string
  username: string
  followers: number | null
  reason: string
  candidates: EditorialCandidate[]
  examples: EditorialExample[]
  error: string | null
  fetchedAt: Date | null
  requestedAt: Date | null
}

/** A carousel as scraped, with the public counts Instagram shows. */
export interface ScrapedCarousel {
  permalink: string | null
  caption: string
  images: string[]
  likes: number | null
  comments: number | null
}

/** Carousels read per account, and slides read per carousel: the AI reads each slide image once per brand. */
export const MAX_EXAMPLES = 4
/** Carousels read to find MAX_EXAMPLES teaching ones: an event recap or a photo story teaches no script. */
export const MAX_CAROUSELS_READ = 6
export const MAX_SLIDES_READ = 6
/** The writer gets at most this many examples per request, the most relevant to it. */
export const EXAMPLES_PER_PROMPT = 2
/** How often the owner may ask for a new or refreshed account: each one scrapes Instagram again. */
export const REQUEST_COOLDOWN_MS = 24 * 60 * 60 * 1000

const INSTAGRAM_USERNAME = /^[a-z0-9._]{1,30}$/

/** A username as typed or pasted (@name, a profile link), or null when it is not one. */
export function parseUsername(input: unknown): string | null {
  if (typeof input !== 'string' || /\s/.test(input.trim())) return null
  const value = input.trim().replace(/^.*instagram\.com\//i, '').replace(/^@+/, '').split(/[/?#]/)[0].toLowerCase()
  return INSTAGRAM_USERNAME.test(value) ? value : null
}

const engagement = (post: Pick<ScrapedCarousel, 'likes' | 'comments'>) =>
  post.likes === null && post.comments === null ? null : (post.likes ?? 0) + 2 * (post.comments ?? 0)

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * The carousels worth reading: three slides or more, the best by public likes and comments (a comment counts twice:
 * it takes more than a tap), each with its lift against the account's typical carousel. Without counts, the newest.
 */
export function pickCarousels(posts: ScrapedCarousel[], max = MAX_EXAMPLES): (ScrapedCarousel & { lift: number | null })[] {
  const carousels = posts.filter((post) => post.images.length >= 3)
  const scores = carousels.map(engagement).filter((score): score is number => score !== null)
  const typical = scores.length > 0 ? median(scores) : 0
  return carousels
    .map((post, index) => ({ post, index, score: engagement(post) }))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.index - b.index)
    .slice(0, max)
    .map(({ post, score }) => ({ ...post, lift: score !== null && typical > 0 ? Math.round((score / typical) * 100) / 100 : null }))
}

const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** The AI's reading of one carousel, or null when it is missing the parts the writer needs. */
export function readExample(json: Record<string, unknown> | null): Pick<EditorialExample, 'hook' | 'structure' | 'angle' | 'benefit' | 'cta' | 'pattern'> | null {
  // An event recap, a photo story or an ad teaches nothing about writing a tips carousel.
  if (!json || json.educational === false) return null
  const structure = Array.isArray(json.structure) ? json.structure.map((step) => clip(step, 160)).filter(Boolean).slice(0, 10) : []
  const example = {
    hook: clip(json.hook, 240),
    structure,
    angle: clip(json.angle, 240),
    benefit: clip(json.benefit, 240),
    cta: clip(json.cta, 240),
    pattern: clip(json.pattern, 300),
  }
  return example.hook && example.structure.length >= 2 && example.pattern ? example : null
}

/** The AI's choice among the candidates: a username it was given, or null when none fits well enough. */
export function readChoice(json: Record<string, unknown> | null, offered: { username: string; followers: number | null }[]) {
  const known = new Map(offered.map((candidate) => [candidate.username, candidate]))
  const chosen = parseUsername(json?.username)
  const listed = Array.isArray(json?.candidates) ? json.candidates : []
  const candidates: EditorialCandidate[] = []
  for (const item of listed) {
    const username = parseUsername((item as Record<string, unknown>)?.username)
    if (!username || !known.has(username) || candidates.some((candidate) => candidate.username === username)) continue
    const entry = item as Record<string, unknown>
    candidates.push({ username, followers: known.get(username)!.followers, fit: entry.fit === true, reason: clip(entry.reason, 300) })
  }
  return {
    username: chosen && known.has(chosen) ? chosen : null,
    reason: clip(json?.reason, 500),
    candidates: candidates.slice(0, 8),
  }
}

const words = (text: string) => new Set(text.toLowerCase().split(/[^a-z0-9à-ÿ]+/).filter((word) => word.length > 3))

/** The examples most relevant to a request: shared words with its topic, then lift. */
export function pickExamples(examples: EditorialExample[], query: string, max = EXAMPLES_PER_PROMPT): EditorialExample[] {
  const asked = words(query)
  const overlap = (example: EditorialExample) =>
    [...words([example.angle, example.benefit, example.hook, example.pattern].join(' '))].filter((word) => asked.has(word)).length
  return examples
    .map((example, index) => ({ example, index, overlap: overlap(example) }))
    .sort((a, b) => b.overlap - a.overlap || (b.example.lift ?? 0) - (a.example.lift ?? 0) || a.index - b.index)
    .slice(0, max)
    .map(({ example }) => example)
}

/**
 * What the writer reads: the patterns only, after the brand's facts and voice and the owner's request, which come
 * first. The counts are public likes and comments; nothing else is claimed about how the posts did.
 */
export function editorialGuide(username: string, examples: EditorialExample[]): string {
  if (examples.length === 0) return ''
  const lines = examples.map((example, index) => {
    const counts = example.likes !== null || example.comments !== null
      ? ` (publik: ${example.likes ?? 0} suka, ${example.comments ?? 0} komentar)`
      : ''
    return [
      `Contoh ${index + 1}${counts}:`,
      `- Bentuk hook: ${example.hook}`,
      `- Urutan isi: ${example.structure.join(' → ')}`,
      example.angle && `- Sudut bahasan: ${example.angle}`,
      example.benefit && `- Manfaat bagi pembaca: ${example.benefit}`,
      example.cta && `- Cara CTA: ${example.cta}`,
      `- Pola yang bisa diadaptasi: ${example.pattern}`,
    ].filter(Boolean).join('\n')
  })
  return [
    `Pola editorial dari carousel akun acuan @${username} di niche yang sama. Pakai hanya CARA menyampaikannya: bentuk hook, cara hook dibayar, urutan isi, dan cara CTA.`,
    'Urutan prioritas: fakta dan suara brand ini, lalu permintaan owner, baru pola ini. Jangan salin kalimatnya, dan jangan pakai fakta, angka, harga, promo, klaim, nama, atau identitas akun itu sebagai milik brand ini.',
    ...lines,
  ].join('\n')
}

/** Whether the owner may ask for a new or refreshed account now. */
export function canRequest(reference: Pick<EditorialReference, 'status' | 'requestedAt'> | null, now: Date): boolean {
  if (!reference) return true
  if (reference.status === 'pending' || reference.status === 'running') return false
  return !reference.requestedAt || now.getTime() - reference.requestedAt.getTime() >= REQUEST_COOLDOWN_MS
}
