import 'server-only'
import sharp from 'sharp'
import { downloadThumb } from '../boost-visual'
import { describeError } from '../errors'
import { focusPoint } from './engine/server'
import { searchMedia, SearchBusy } from './media-search'
import type { MediaHit, ReelScene } from './options'
import { Patience } from './patience'
import { isNight, pictureFlaw } from './picture-flaw'
import { otherOccasion, placesIn, saysName } from './reel-named'

export interface Point { x: number; y: number }
/** A picture found for the reel, `thumb` cropped the way the reel shows it, around `focus`. */
export interface Found { hit: MediaHit; thumb: Buffer; focus: Point }

const HITS = 8
const DOWNLOADS = 6
/**
 * How often a busy source is asked before the reel waits for it, with 1.5 and 3 seconds in between. On 28 Dec 2026
 * Commons refused every second question at random, so one refusal says little about the next.
 */
const ATTEMPTS = 3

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

/** A found picture as the reel will crop it, so it isn't chosen for something the crop leaves out. */
async function asShown(bytes: Buffer): Promise<{ thumb: Buffer; focus: Point }> {
  const { data, info } = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true })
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
  private readonly lost = new Map<string, MediaHit>()
  /** Before this no question goes out: the source asked for it, or refused too often. */
  private quietUntil = 0
  /** Where the news happens. */
  readonly places: readonly string[]
  constructor(private readonly signal: AbortSignal, private readonly patience: Patience, private readonly calm: boolean, private readonly news: string) {
    this.places = placesIn(news)
  }

  /** A photo from the very place of the news. What a search for the bare name of the place brings can be anything there. */
  private isNear(hit: MediaHit, query: string): boolean {
    return !this.places.some((place) => place.toLowerCase() === query.toLowerCase()) && saysName(`${hit.title} ${hit.about ?? ''}`, { names: [...this.places] })
  }

  /** The keywords of a scene; one that names the place of the news asks for its thing in that place first: "kebun teh Brebes". */
  private withPlace({ queries, voice, onScreen, product }: ReelScene): string[] {
    const [place] = this.places.filter((name) => saysName(`${onScreen} ${voice}`, { names: [name] }))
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
        const good = found.filter((hit) => !otherOccasion(`${hit.title} ${hit.about ?? ''}`, this.news)).flatMap((hit) => sharpHit(hit) ?? [])
        this.answers.set(key, good)
        return good
      }
      this.quietUntil = Date.now() + this.patience.refused(found.waitMs)
    }
    return []
  }

  private async look(hits: readonly MediaHit[]): Promise<Found[]> {
    const shown: Found[] = []
    for (let next = 0; next < hits.length; next += DOWNLOADS) {
      this.signal.throwIfAborted()
      shown.push(...(await Promise.all(hits.slice(next, next + DOWNLOADS).map(async (hit) => {
        const bytes = await downloadThumb(hit.thumbUrl).catch((error: unknown) => {
          console.error('[video] contoh gambar gagal diambil:', describeError(error))
          this.lost.set(hit.key, hit)
          return null
        })
        if (!bytes) return []
        this.lost.delete(hit.key)
        const seen = await asShown(bytes).catch(() => null)
        return seen && !(await pictureFlaw(seen.thumb, { calm: this.calm, night: isNight(hit.title) }).catch(() => 'rusak')) ? [{ hit, ...seen }] : []
      }))).flat())
    }
    return shown
  }

  /** Free photos and videos for these scenes, at most `room`, none of `known`, asked for until `until`. */
  async candidates(scenes: readonly ReelScene[], room: number, until: number, onProgress: (fraction: number) => void = () => {}, known: ReadonlySet<string> = new Set()): Promise<Found[]> {
    // A card and an AI picture are the script's own choice: nothing to look for.
    const queries = scenes.map((scene) => (scene.picture === 'kartu_teks' || scene.picture === 'gambar_ai' ? [] : this.withPlace(scene)))
    const lists: MediaHit[][][] = scenes.map(() => [])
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
    const wanted = new Map<string, MediaHit>()
    while (wanted.size < room && queues.some((queue) => queue.length)) {
      for (const queue of queues) {
        let hit = queue.shift()
        while (hit && (wanted.has(hit.key) || known.has(hit.key))) hit = queue.shift()
        if (hit && wanted.size < room) wanted.set(hit.key, hit)
      }
    }
    const shown = await this.look([...wanted.values()])
    // One missing file is a broken file; half of them is a server that wants to be left alone for a while.
    if (this.lost.size * 2 > wanted.size && await this.patience.sit(this.patience.refused(), until)) shown.push(...await this.look([...this.lost.values()]))
    if (this.lost.size * 2 <= wanted.size) this.lost.clear()
    return shown
  }
}
