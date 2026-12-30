import 'server-only'
import sharp from 'sharp'
import { downloadThumb } from '../boost-visual'
import { describeError } from '../errors'
import { focusPoint } from './engine/server'
import { searchMedia, SearchBusy } from './media-search'
import type { MediaHit, ReelScene } from './options'
import { Patience } from './patience'
import { isDim, pictureFlaw } from './picture-flaw'
import { otherOccasion, placesIn, saysName } from './reel-named'
import type { ReelHit, TikTok } from './tiktok'

export interface Point { x: number; y: number }
/** A picture found for the reel, `thumb` cropped the way the reel shows it, around `focus`. */
export interface Found { hit: ReelHit; thumb: Buffer; focus: Point }

const HITS = 8
const DOWNLOADS = 6
/**
 * How often a busy source is asked before the reel waits for it, with 1.5 and 3 seconds in between. On 28 Dec 2026
 * Commons refused every second question at random, so one refusal says little about the next.
 */
const ATTEMPTS = 3
const TIKTOK_SHARE = 2 / 3
/**
 * How much is asked of TikTok, two topics at once. A page with films takes about ten seconds. Four in ten topics have no
 * page (30 Dec 2026: "bakso" hasn't, "mie bakso" has) and say so within two, so they don't count as pages.
 */
const TIKTOK_PAGES = 14
const TIKTOK_ASKS = 30
/** The topics most scenes share come first, then each scene's own: those are the ones that show what its sentence names. */
const TIKTOK_SHARED = 4
/** Covers looked at before the judge sees any: most of them carry big words, a sticker or somebody's face. */
const TIKTOK_COVERS = 160
const TIKTOK_AT_ONCE = 2

/** The upright part of a picture that a clip shows around its focus. */
export function uprightPart(width: number, height: number, focus: Point): { left: number; top: number; width: number; height: number } {
  const wide = Math.min(width, Math.round(height * 9 / 16))
  const tall = Math.min(height, Math.round(width * 16 / 9))
  const start = (size: number, part: number, at: number) => Math.round(Math.min(size - part, Math.max(0, at * size - part / 2)))
  return { left: start(width, wide, focus.x), top: start(height, tall, focus.y), width: wide, height: tall }
}

/** Commons hands out resized copies freely, but only in these widths; whole originals it stops answering after a few. */
const COPIES = [1280, 1920, 3840]
/** Pixels across the upright part, of the 1080 a phone shows. A wide photo of 1280 leaves 400, and that looks out of focus. */
const ACROSS_MIN = 480
const FILM_ACROSS_MIN = 400

/** The copy of a found picture that still fills the screen after the crop; null when even the largest comes out blurred. */
export function sharpHit(hit: MediaHit): MediaHit | null {
  if (!hit.width || !hit.height) return hit
  const across = (width: number) => Math.min(width, width * hit.height / hit.width * 9 / 16)
  if (hit.kind === 'video') return across(hit.width) < FILM_ACROSS_MIN ? null : hit
  const copies = hit.provider === 'commons' && /\/1280px-/.test(hit.fileUrl) ? COPIES.filter((width) => width < hit.width) : []
  const copy = copies.find((width) => across(width) >= 1080) ?? copies.at(-1)
  if (across(copy ?? hit.width) < ACROSS_MIN) return null
  return copy ? { ...hit, fileUrl: hit.fileUrl.replace('/1280px-', `/${copy}px-`) } : hit
}

/** A small copy is never bigger than this, whatever its server sends. */
const THUMB_PIXELS = 24_000_000

/** A found picture as the reel will crop it, so it isn't chosen for something the crop leaves out. */
async function asShown(bytes: Buffer): Promise<{ thumb: Buffer; focus: Point }> {
  const { data, info } = await sharp(bytes, { limitInputPixels: THUMB_PIXELS }).rotate().toBuffer({ resolveWithObject: true })
  const focus = await focusPoint(data)
  return { focus, thumb: await sharp(data).extract(uprightPart(info.width, info.height, focus)).toBuffer() }
}

/**
 * The free pictures of one reel. What a source answered is kept for the whole reel, and a busy source never counts as
 * "nothing found": its words stay `waiting` and are asked again, one at a time and never sooner than it asked for.
 */
export class PictureSearch {
  private readonly answers = new Map<string, MediaHit[]>()
  private readonly waiting = new Set<string>()
  private readonly lost = new Map<string, ReelHit>()
  /** Before this no question goes out: the source asked for it, or refused too often. */
  private quietUntil = 0
  /** Where the news happens. */
  readonly places: readonly string[]
  /** What to look for on TikTok, by a scene's sentence; a sentence rewritten since takes everybody's. */
  topics: ReadonlyMap<string, readonly string[]> = new Map()
  /** Which of these covers are clean enough to show at all; null when nobody could tell. */
  sift: (thumbs: readonly Buffer[]) => Promise<number[] | null> = async () => null
  private readonly unclean = new Set<string>()
  constructor(private readonly signal: AbortSignal, private readonly patience: Patience, private readonly calm: boolean, private readonly news: string, private readonly tiktok: TikTok | null = null) {
    this.places = placesIn(news)
  }

  /** A photo from the very place of the news. What a search for the bare name of the place brings can be anything there. */
  private isNear(hit: MediaHit, query: string): boolean {
    return !this.places.some((place) => place.toLowerCase() === query.toLowerCase()) && saysName(`${hit.title} ${hit.about ?? ''}`, { names: [...this.places] })
  }

  /** The keywords of a scene; one that names the place of the news asks for its thing in that place first: "kebun teh Brebes". */
  private withPlace({ queries, voice, product }: ReelScene): string[] {
    const [place] = this.places.filter((name) => saysName(voice, { names: [name] }))
    if (!place || product || !queries.length || queries.some((query) => saysName(query, { names: [place] }) && query.toLowerCase() !== place.toLowerCase())) return queries
    const thing = queries.find((query) => query.toLowerCase() !== place.toLowerCase())
    return thing ? [`${thing} ${place}`, ...queries] : queries
  }

  /**
   * Whether something these scenes ask for was never answered: "no picture" may then only mean "nobody answered". What
   * other scenes still wait for doesn't count: nobody asks it again, and waiting for it would only eat the time.
   */
  isStuck(scenes: readonly ReelScene[]): boolean {
    return this.lost.size > 0 || scenes.some((scene) => this.withPlace(scene).some((query) => ['image', 'video'].some((kind) => this.waiting.has(`${kind}:${query.toLowerCase()}`))))
  }

  private async search(query: string, kind: 'image' | 'video', until: number): Promise<MediaHit[]> {
    const key = `${kind}:${query.toLowerCase()}`
    const before = this.answers.get(key)
    if (before) return before
    this.waiting.add(key)
    while (Date.now() < until && await this.patience.sit(Math.max(0, this.quietUntil - Date.now()), until)) {
      const found = await searchMedia(query, kind, HITS, this.signal, ATTEMPTS).catch((error: unknown) => {
        this.signal.throwIfAborted()
        if (error instanceof SearchBusy) return error
        throw error
      })
      if (Array.isArray(found)) {
        this.patience.answered()
        this.waiting.delete(key)
        const good = found.filter(this.fits).flatMap((hit) => sharpHit(hit) ?? [])
        this.answers.set(key, good)
        return good
      }
      this.quietUntil = Date.now() + this.patience.refused(found.waitMs)
    }
    return []
  }

  private fits = (hit: ReelHit) => !otherOccasion(`${hit.title} ${hit.about ?? ''}`, this.news)

  /** What TikTok had for each topic asked so far. */
  private readonly filmed = new Map<string, ReelHit[]>()
  /** TikTok films per scene. What most scenes wait for is asked first, then every scene's first topic before its second. */
  private async films(queries: readonly (readonly string[])[], until: number): Promise<ReelHit[][]> {
    const { tiktok } = this
    if (!tiktok) return []
    const wanted = new Map<string, number>()
    for (const topic of Array.from({ length: Math.max(0, ...queries.map((list) => list.length)) }, (_, turn) => turn).flatMap((turn) => queries.flatMap((list) => list[turn]?.toLowerCase() ?? []))) wanted.set(topic, (wanted.get(topic) ?? 0) + 1)
    const shared = [...wanted].sort(([, a], [, b]) => b - a).slice(0, TIKTOK_SHARED).map(([topic]) => topic)
    const { filmed } = this
    const waiting = [...new Set([...shared, ...wanted.keys()])].filter((topic) => !filmed.has(topic)).slice(0, TIKTOK_ASKS)
    // The film a reel is about comes back with every topic, so only a page that shows a new one counts.
    const seen = new Set<string>()
    let pages = 0
    await Promise.all(Array.from({ length: TIKTOK_AT_ONCE }, async () => {
      for (let topic = waiting.shift(); topic && pages < TIKTOK_PAGES; topic = waiting.shift()) {
        const hits = await tiktok.search(topic, until)
        const fresh = hits.filter((hit) => !seen.has(hit.key))
        for (const { key } of fresh) seen.add(key)
        if (fresh.length) pages++
        // Without an answer in time it is asked again next round.
        if (fresh.length || Date.now() < until) filmed.set(topic, hits.filter(this.fits))
      }
    }))
    return queries.map((list) => {
      const found = list.map((topic) => filmed.get(topic.toLowerCase()) ?? [])
      return Array.from({ length: Math.max(0, ...found.map((hits) => hits.length)) }, (_, rank) => found.flatMap((hits) => hits[rank] ?? [])).flat()
    })
  }

  private async look(hits: readonly ReelHit[]): Promise<Found[]> {
    const shown: Found[] = []
    for (let next = 0; next < hits.length; next += DOWNLOADS) {
      this.signal.throwIfAborted()
      shown.push(...(await Promise.all(hits.slice(next, next + DOWNLOADS).map(async (hit) => {
        const bytes = this.tiktok?.cover?.(hit) ?? await downloadThumb(hit.thumbUrl, hit.provider === 'tiktok' ? new URL(hit.thumbUrl).hostname : undefined).catch((error: unknown) => {
          console.error('[video] contoh gambar gagal diambil:', describeError(error))
          this.lost.set(hit.key, hit)
          return null
        })
        if (!bytes) return []
        this.lost.delete(hit.key)
        const seen = await asShown(bytes).catch(() => null)
        return seen && !(await pictureFlaw(seen.thumb, { calm: this.calm, night: hit.provider === 'tiktok' || isDim(hit.title) }).catch(() => 'rusak')) ? [{ hit, ...seen }] : []
      }))).flat())
    }
    return shown
  }

  private async clean(films: readonly Found[]): Promise<readonly Found[]> {
    const good = films.length ? await this.sift(films.map(({ thumb }) => thumb)) : null
    if (!good) return films
    for (const [index, { hit }] of films.entries()) if (!good.includes(index)) this.unclean.add(hit.key)
    return good.map((index) => films[index])
  }

  /** Photos and videos for these scenes, at most `room`, none of `known`, asked for until `until`. */
  async candidates(scenes: readonly ReelScene[], room: number, until: number, onProgress: (fraction: number) => void = () => {}, known: ReadonlySet<string> = new Set()): Promise<Found[]> {
    // An AI picture is the script's own choice: nothing to look for.
    const queries = scenes.map((scene) => (scene.picture === 'gambar_ai' ? [] : this.withPlace(scene)))
    const lists: MediaHit[][][] = scenes.map(() => [])
    const all = [...new Set([...this.topics.values()].flat())]
    const deal = (from: ReelHit[][], most: number) => {
      const wanted = new Map<string, ReelHit>()
      while (wanted.size < most && from.some((queue) => queue.length)) {
        for (const queue of from) {
          let hit = queue.shift()
          while (hit && (wanted.has(hit.key) || known.has(hit.key) || this.unclean.has(hit.key))) hit = queue.shift()
          if (hit && wanted.size < most) wanted.set(hit.key, hit)
        }
      }
      return [...wanted.values()]
    }
    const filming = this.films(all.length ? scenes.map(({ voice }) => (this.topics.get(voice) ?? all)) : queries, until)
      .then(async (found) => this.clean(await this.look(deal(found, TIKTOK_COVERS))))
    // Awaited further down; until then a cancelled reel may not leave it unhandled.
    filming.catch(() => {})
    // One after another, because Commons throttles parallel searches. What brings most comes first, for when the time runs
    // out: every scene's first two keywords for photos, then films, and a third keyword last.
    const asks = queries.flatMap((list, scene) => list.flatMap((query, turn) => [
      { scene, query, kind: 'image' as const, at: 2 * turn, rank: turn < 2 ? turn : 2 * turn - 1 },
      ...(turn < 2 ? [{ scene, query, kind: 'video' as const, at: 2 * turn + 1, rank: 2 * turn + 2 }] : []),
    ])).sort((a, b) => a.rank - b.rank)
    const from = Date.now()
    for (const [no, { scene, at, kind, query }] of asks.entries()) {
      lists[scene][at] = await this.search(query, kind, until)
      onProgress((no + 1) / asks.length)
    }
    if (this.waiting.size) console.warn(`[video] pencarian gambar: ${this.waiting.size} kata kunci belum terjawab setelah ${Math.round((Date.now() - from) / 1000)} detik`)
    // The scenes take turns, and a keyword two scenes share gives the second one its next results.
    // Every other one is from the place of the news, for as long as there are any.
    const queues = lists.map((found, scene) => {
      const queue = Array.from({ length: HITS }, (_, rank) => found.flatMap((list) => list[rank] ?? [])).flat()
      const near = queries[scene].flatMap((query, turn) => (found[2 * turn] ?? []).filter((hit) => this.isNear(hit, query)))
      return queue.flatMap((hit, at) => (near[at] ? [near[at], hit] : [hit]))
    })
    const films = (await filming).slice(0, Math.floor(room * TIKTOK_SHARE))
    // A cover that didn't load is no reason to wait for TikTok.
    for (const key of this.lost.keys()) if (key.startsWith('tiktok:')) this.lost.delete(key)
    const wanted = deal(queues, room - films.length)
    const shown = await this.look(wanted)
    // One missing file is a broken file; half of them is a server that wants to be left alone for a while.
    if (this.lost.size * 2 > wanted.length && await this.patience.sit(this.patience.refused(), until)) shown.push(...await this.look([...this.lost.values()]))
    if (this.lost.size * 2 <= wanted.length) this.lost.clear()
    return [...films, ...shown]
  }
}
