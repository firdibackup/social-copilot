import 'server-only'
import { randomUUID } from 'node:crypto'
import { copyFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { AiOutputError, runLogged, snippetOf } from '../ai'
import { writerModel } from '../app-settings'
import type { BoostStory } from '../boost-script'
import { contactSheet, downloadThumb } from '../boost-visual'
import { VISUAL_BODY_BUDGET } from '../brand'
import { writerCompletion } from '../content-ai'
import { describeError } from '../errors'
import { generateImage } from '../nine-router'
import { focusPoint, wideFit } from './engine/server'
import { VideoError } from './error'
import { fetchHit, hitCredit } from './fetch-hit'
import type { JobContext } from './job-runner'
import { createVideoAsset, type NewVideoAsset } from './media'
import { searchMedia } from './media-search'
import type { MediaHit, ReelScene } from './options'
import { prepareFile } from './prepare'
import { isNight, pictureFlaw } from './picture-flaw'
import { cardFor, changesIn } from './reel-card-check'
import type { ReelCard } from './reel-cards'
import { cardsMax, CLOSER_ZOOM, fillSpeed, type ReelVisual, type SceneVisuals } from './reel-doc'
import { forgedIn, framing, lastJson, parseReelReview, readDrawings, reviewFaults, type Drawings } from './reel-drawings'
import { reelFrames } from './reel-frames'
import { buildReelDrawMessages, buildReelPickMessages, buildReelReviewMessages, drawingPrompt, FIT_MIN, type Drawing, type PickCandidate, type ReviewShot } from './reel-prompt'
import type { VideoDoc } from './doc'
import { hasQr } from './qr'
import { clipSpans } from './timeline'
import { videoLabels } from './reel-labels'
import type { ReelScript } from './reel-script'

/** What decides which pictures a story may have. */
type Told = Pick<ReelScript, 'scenes' | 'sensitive' | 'crime' | 'mayDraw'>

/** All drawings of one reel, those that replace a picture after the last look included. */
const DRAWN_MAX = 12
/** How often the director of the drawings is sent back to find another subject. */
const PLAN_TRIES = 3
/** How often the finished frames are looked at. What the last look turns down becomes a card. */
const REVIEWS = 4
/** How often at most, when that card would be one too many and cancel the reel: its scene gets another picture instead. */
const REVIEWS_MAX = 6
/** After this many scenes whose picture by AI failed twice the channels are down: asking on only keeps the owner waiting. */
const AI_FAILS_MAX = 2
/** A scene longer than this shows two pictures, when a second one fits. */
const TWO_PICTURES_MS = 5000
/** Numbered sheets the pictures are judged from: upright cells, big enough to see what a picture really shows. */
const SHEET = { cells: 12, width: 264, height: 440 }
const SHEET_MAX = 3 * SHEET.cells
/** Finished frames, bigger: whether a screen is blank or a word is lost only shows from close by. */
const FRAMES = { cells: 8, width: 300, height: 533 }
const HITS = 8
const DOWNLOADS = 6
/** A slow Commons leaves the later scenes to the next choice instead of holding up the reel. */
const SEARCH_MS = 90_000
/** Film for one scene is cut from the start of the file; a longer or heavier one isn't worth the wait. */
const FILM_MS = 20_000
const FILM_BYTES = 80 * 1024 * 1024

export interface NewsPhoto { bytes: Buffer; label: string; pageUrl: string }
interface Point { x: number; y: number }
/** `thumb` is a found picture cropped the way the reel shows it, around `focus`. */
interface Candidate extends PickCandidate { hit: MediaHit | null; thumb: Buffer; focus?: Point }

export interface ReelPick {
  index: number
  fit: number
  /** The same kind of thing, not the very one: shown as an illustration. */
  general: boolean
  /** Which of the scene's `things` it shows. */
  shows: number[]
}
export interface ReelPicks {
  /** Per scene, best first, only what fits its sentence. */
  scenes: ReelPick[][]
  /** Per scene, how many things its sentence names side by side ("Android dan iOS"): all are shown, or none on its own. */
  things: number[]
  /** Per scene, the place its sentence names, '' when it names none. */
  places: string[]
  rejected: Set<number>
  /** What it saw in each picture, for the log: the way to find out why a reel shows what it shows. */
  seen: string[]
}

/** `blames`: whether being recognised in this picture is enough to keep it out, whatever score it got. */
export function parseReelPicks(content: string, scenes: number, count: number, blames: (index: number) => boolean = () => false): ReelPicks {
  const answer = lastJson(content)
  if (!answer) throw new AiOutputError(snippetOf(content))
  const rows = (value: unknown) => (Array.isArray(value) ? value : []).flatMap((item): (Record<string, unknown> & { index: number })[] => {
    const no = Number(item?.no)
    return Number.isInteger(no) && no >= 1 && no <= count ? [{ ...item, index: no - 1 }] : []
  })
  const pictures = rows(answer.gambar)
  const rejected = new Set(pictures.filter((row) => row.tolak === true || (row.dikenali === true && blames(row.index))).map((row) => row.index))
  const names = (value: unknown) => Array.isArray(value) ? [...new Set(value.map((name) => String(name).trim().toLowerCase()).filter(Boolean))].slice(0, 3) : []
  const adegan: unknown[] = Array.isArray(answer.adegan) ? answer.adegan : []
  const listed = Array.from({ length: scenes }, (_, scene) => {
    const row = adegan[scene] as { benda?: unknown; tempat?: unknown; gambar?: unknown } | null | undefined
    const place = String(row?.tempat ?? '').trim().toLowerCase()
    const equal = names(row?.benda)
    // Two places side by side need no equal share: a real photo of one beats a drawing of neither.
    const things = equal.length > 1 && !equal.some((name) => place && (place.includes(name) || name.includes(place))) ? equal : []
    return { place, things, found: rows(Array.isArray(row) ? row : row?.gambar) }
  })
  return {
    rejected,
    seen: pictures.map((row) => `${row.index + 1}${rejected.has(row.index) ? 'x' : ''} ${String(row.isi ?? '').slice(0, 80)}${row.mirip ? ` (mirip ${String(row.mirip).slice(0, 40)})` : ''}`),
    things: listed.map(({ things }) => things.length),
    places: listed.map(({ place }) => place),
    scenes: listed.map(({ things, found }) => found
      .filter((row, at, all) => Number(row.cocok) >= FIT_MIN && !rejected.has(row.index) && all.findIndex((other) => other.index === row.index) === at)
      .sort((one, other) => Number(other.cocok) - Number(one.cocok))
      .map((row) => ({ index: row.index, fit: Number(row.cocok), general: row.umum === true, shows: names(row.benda).map((name) => things.indexOf(name)).filter((thing) => thing >= 0) }))),
  }
}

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

/** A wide picture cut to a square around its focus, so that the size kept of it is spent on what the reel shows. */
async function squared(path: string, focus: Point): Promise<Point> {
  const { data, info: { width, height } } = await sharp(path).rotate().toBuffer({ resolveWithObject: true })
  if (width <= height) return focus
  const left = Math.round(Math.min(width - height, Math.max(0, focus.x * width - height / 2)))
  await writeFile(path, await sharp(data).extract({ left, top: 0, width: height, height }).jpeg({ quality: 92 }).toBuffer())
  return { x: (focus.x * width - left) / height, y: focus.y }
}

/** The point of a picture that is seen at `aim` (shares of the frame) when a clip shows the picture around `focus`. */
export function pointAt(width: number, height: number, focus: Point, aim: Point): Point {
  const part = uprightPart(width, height, focus)
  return { x: (part.left + aim.x * part.width) / width, y: (part.top + aim.y * part.height) / height }
}

/** Where the closer shot of a picture aims, or nothing when so near it shows only shadow or a smooth face while the whole picture is fine. */
export async function closerPoint(picture: string | Buffer, focus: Point, aim: Point, calm = false): Promise<Point | undefined> {
  const { data, info: { width, height } } = await sharp(picture).rotate().toBuffer({ resolveWithObject: true })
  const whole = uprightPart(width, height, focus)
  const point = pointAt(width, height, focus, aim)
  const near = { width: Math.round(whole.width / CLOSER_ZOOM), height: Math.round(whole.height / CLOSER_ZOOM) }
  const start = (size: number, part: number, at: number) => Math.round(Math.min(size - part, Math.max(0, at * size - part / 2)))
  // A night picture is dark from afar too.
  const night = await pictureFlaw(await sharp(data).extract(whole).toBuffer(), { calm }) === 'gelap'
  const flaw = await pictureFlaw(await sharp(data).extract({ ...near, left: start(width, near.width, point.x), top: start(height, near.height, point.y) }).toBuffer(), { calm, night })
  return flaw ? undefined : point
}

/** A found picture as the reel will crop it, so it isn't chosen for something the crop leaves out. */
async function asShown(bytes: Buffer): Promise<{ thumb: Buffer; focus: Point }> {
  const { data, info } = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true })
  const focus = await focusPoint(data)
  return { focus, thumb: await sharp(data).extract(uprightPart(info.width, info.height, focus)).toBuffer() }
}

/** How often a busy Commons is asked the same thing, with 1.5 and 3 seconds in between. */
const ATTEMPTS = 3

/** Free photos and videos for every scene. A source that is down leaves scenes to the next choice. */
async function findCandidates(
  scenes: readonly ReelScene[], room: number, signal: AbortSignal, onProgress: (fraction: number) => void, calm: boolean, known: ReadonlySet<string> = new Set(),
): Promise<{ hit: MediaHit; thumb: Buffer; focus: Point }[]> {
  const until = Date.now() + SEARCH_MS
  const answers = new Map<string, MediaHit[]>()
  // Commons can be too busy for minutes: once it is, the next words are asked only once each, until one gets through.
  let busy = false
  let failed = 0
  let lostMs = 0
  const search = async (query: string, kind: 'image' | 'video') => {
    const key = `${kind}:${query.toLowerCase()}`
    const before = answers.get(key)
    if (before) return before
    if (Date.now() > until) return []
    const from = Date.now()
    const found = await searchMedia(query, kind, HITS, signal, busy ? 1 : ATTEMPTS).catch((error: unknown) => {
      signal.throwIfAborted()
      if (error instanceof VideoError) return null
      throw error
    })
    busy = !found
    if (!found) {
      failed++
      lostMs += Date.now() - from
    }
    const good = (found ?? []).flatMap((hit) => sharpHit(hit) ?? [])
    answers.set(key, good)
    return good
  }
  // A card and an AI picture are the script's own choice: nothing to look for.
  const queries = scenes.map((scene) => (scene.picture === 'kartu_teks' || scene.picture === 'gambar_ai' ? [] : scene.queries))
  const lists: MediaHit[][][] = scenes.map(() => [])
  const most = Math.max(...queries.map((list) => list.length), 1)
  // One after another, because Commons throttles parallel searches; every scene's first keyword before any second one.
  for (let turn = 0; turn < most; turn++) {
    for (const [scene, list] of queries.entries()) {
      if (list[turn]) lists[scene].push(await search(list[turn], 'image'), ...(turn < 2 ? [await search(list[turn], 'video')] : []))
      onProgress((turn + (scene + 1) / scenes.length) / most)
    }
  }
  if (failed) console.warn(`[video] pencarian gambar: ${failed} dari ${answers.size} kata kunci gagal, tertahan ${Math.round(lostMs / 1000)} detik`)
  // The scenes take turns, and a keyword two scenes share gives the second one its next results.
  const queues = lists.map((found) => Array.from({ length: HITS }, (_, rank) => found.flatMap((list) => list[rank] ?? [])).flat())
  const wanted = new Map<string, MediaHit>()
  while (wanted.size < room && queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      let hit = queue.shift()
      while (hit && (wanted.has(hit.key) || known.has(hit.key))) hit = queue.shift()
      if (hit && wanted.size < room) wanted.set(hit.key, hit)
    }
  }
  const hits = [...wanted.values()]
  const shown: { hit: MediaHit; thumb: Buffer; focus: Point }[] = []
  for (let next = 0; next < hits.length; next += DOWNLOADS) {
    signal.throwIfAborted()
    shown.push(...(await Promise.all(hits.slice(next, next + DOWNLOADS).map((hit) =>
      downloadThumb(hit.thumbUrl).then(asShown).then(async (seen) => (await pictureFlaw(seen.thumb, { calm, night: isNight(hit.title) }) ? [] : [{ hit, ...seen }])).catch(() => [])))).flat())
  }
  return shown
}

/** The sheets as data URLs, in a lower quality when together they are too big for one request. */
async function sheetsOf(thumbs: readonly Buffer[], { cells, width, height } = SHEET): Promise<string[]> {
  for (let quality = 78; ; quality -= 12) {
    const sheets: string[] = []
    for (let from = 0; from < thumbs.length; from += cells) sheets.push(await contactSheet(thumbs.slice(from, from + cells), { from, width, height, quality }))
    if (quality < 40 || sheets.join('').length < VISUAL_BODY_BUDGET) return sheets
  }
}

/** Which pictures fit which sentence, judged from what they show. */
async function judgePictures(
  { scope, signal, job }: Pick<JobContext, 'scope' | 'signal' | 'job'>, story: BoostStory, { scenes, sensitive, crime }: Told, shown: readonly Candidate[],
): Promise<ReelPicks> {
  const none = (): ReelPicks => ({ scenes: scenes.map(() => []), things: scenes.map(() => 0), places: scenes.map(() => ''), rejected: new Set(), seen: [] })
  if (!shown.length) return none()
  const sheets = await sheetsOf(shown.map((item) => item.thumb))
  const ask = async () =>
    parseReelPicks(await writerCompletion(buildReelPickMessages(story, scenes, shown, sheets, { sensitive, crime }), signal, undefined, 'low'), scenes.length, shown.length, (index) => crime && !shown[index].news)
  // One broken quote in so long an answer would cost the reel every picture it found: ask once more.
  const picked = () => ask().catch((error: unknown) => {
    if (error instanceof AiOutputError) return ask()
    throw error
  })
  return runLogged(scope.userId, 'content_slide', { purpose: 'reel_visual', projectId: job.project_id }, picked,
    { model: writerModel(), logOutput: ({ scenes: fits, seen }) => ({ seen, scenes: fits.map((list) => list.map(({ index, fit, general }) => `${index + 1}${general ? 'u' : ''}=${fit}`).join(' ')) }) }).catch((error: unknown) => {
    signal.throwIfAborted()
    // Unchecked pictures could show the wrong thing, so then the story's photo and the AI pictures carry the reel.
    console.error('[video] pemilihan gambar gagal:', describeError(error))
    return none()
  })
}

/** What a viewer would say of the finished frames; null for one that got no mark. Asked twice before nobody has looked. */
async function reviewFrames({ scope, signal, job }: Pick<JobContext, 'scope' | 'signal' | 'job'>, story: BoostStory, scenes: readonly ReelScene[], shots: readonly ReviewShot[], frames: readonly Buffer[]) {
  const sheets = await sheetsOf(frames, FRAMES)
  const ask = () => runLogged(scope.userId, 'content_slide', { purpose: 'reel_review', projectId: job.project_id },
    async () => parseReelReview(await writerCompletion(buildReelReviewMessages(story, scenes, shots, sheets), signal, undefined, 'low'), shots.length),
    { model: writerModel(), logOutput: (rows) => ({ shots: rows.map((row, index) => ({ scene: shots[index].scene + 1, by: shots[index].by, ...row })) }) }).catch((error: unknown) => {
    signal.throwIfAborted()
    console.error('[video] pemeriksaan akhir gambar gagal:', describeError(error))
    return null
  })
  return await ask() ?? await ask() ?? shots.map(() => null)
}

/**
 * What to draw for these scenes, each another thing seen from another distance and angle. A scene that can't be drawn, or
 * whose subject keeps coming back twice, is left out; when the AI gives no answer at all, the script's own idea is drawn.
 * `cardsFull`: the reel has no room for more cards, so "a card is better" is no answer.
 */
async function planDrawings({ scope, signal, job }: Pick<JobContext, 'scope' | 'signal' | 'job'>, story: BoostStory, scenes: readonly ReelScene[], wanted: readonly number[], made: Drawings, taken: readonly string[], people: boolean, faults: string[] = [], cardsFull = false): Promise<Drawings> {
  const plans: Drawings = new Map()
  const cards = new Set<number>()
  let answered = false
  let issues = faults
  for (let attempt = 0; attempt < PLAN_TRIES; attempt++) {
    const left = wanted.filter((scene) => !plans.has(scene) && !cards.has(scene))
    if (!left.length) break
    const all = new Map([...made, ...plans])
    const messages = buildReelDrawMessages(story, scenes, left, [...taken, ...[...all.values()].map(({ subject }) => subject)], issues, people)
    const read = await runLogged(scope.userId, 'content_slide', { purpose: 'reel_draw_plan', projectId: job.project_id },
      async () => readDrawings(await writerCompletion(messages, signal, undefined, 'low'), left, all, `${story.title} ${story.summary} ${story.article}`, cardsFull),
      { model: writerModel(), logOutput: (found) => ({ issues: found.issues, cards: found.cards.map((scene) => scene + 1), plans: [...found.plans].map(([scene, plan]) => ({ scene: scene + 1, ...plan })) }) }).catch((error: unknown) => {
      signal.throwIfAborted()
      console.error('[video] rencana gambar AI gagal:', describeError(error))
      return null
    })
    if (!read) continue
    answered = true
    issues = read.issues
    for (const [scene, plan] of read.plans) plans.set(scene, plan)
    for (const scene of read.cards) cards.add(scene)
  }
  if (!answered) {
    for (const scene of wanted) {
      const { onScreen, voice, scene: idea } = scenes[scene]
      const plan = { subject: onScreen || voice, kind: `scene ${scene}`, picture: idea || voice }
      if (!forgedIn(plan).length) plans.set(scene, { ...plan, ...framing(scene, {}, new Map([...made, ...plans])) })
    }
  }
  return plans
}

/** Three cards in a row, or more than half of the reel, is a slide show. The scenes to give a picture, the most pressing first. */
export function crowdedCards(cards: readonly boolean[]): number[] {
  const between = cards.flatMap((card, scene) => (card && cards[scene - 1] && cards[scene + 1] ? [scene] : []))
  if (cards.filter(Boolean).length <= cardsMax(cards.length)) return between
  return [...new Set([...between, ...cards.flatMap((card, scene) => (card ? [scene] : []))])]
}

/**
 * What every scene shows. A picture belongs to one scene, shows what its sentence says, and is judged twice: found ones
 * from numbered sheets, then every one from the finished frames, words included. What fails is replaced, and in the end
 * by a card: never kept. A product the news names is only shown by the news photo or a photo of exactly that product. On
 * a story of grief nothing is drawn, and the news photo may come back once. `assemble` lays the reel out for the frames.
 */
export async function findReelVisuals(
  context: JobContext, story: BoostStory, script: Told, spansMs: readonly number[], photo: NewsPhoto | null,
  assemble: (visuals: SceneVisuals[]) => VideoDoc, onProgress: (fraction: number) => void, language = 'id',
): Promise<SceneVisuals[]> {
  const { scope, dir, signal, job } = context
  const { scenes, sensitive, mayDraw } = script
  // A fraud is drawn without anybody in it.
  const people = !sensitive
  const labels = videoLabels(language)
  /** Numbers that changed are shown side by side, which only a card does. */
  const numbers = scenes.map(({ voice, picture }) => picture === 'kartu_teks' && changesIn(voice).length > 0)
  const wish = [...numbers]
  // The script's other cards keep one place free for a scene that finds no picture.
  for (const [scene, { picture }] of scenes.entries()) {
    if (picture !== 'kartu_teks' || !scene || wish[scene] || wish.filter(Boolean).length >= cardsMax(scenes.length) - 1) continue
    const next = wish.with(scene, true)
    if (!crowdedCards(next).length) wish[scene] = true
  }
  const open = scenes.flatMap((_, scene) => (wish[scene] ? [] : [scene]))
  const found = await findCandidates(scenes, SHEET_MAX - (photo ? 1 : 0), signal, (fraction) => onProgress(0.3 * fraction), !mayDraw)
  const candidate = ({ hit, thumb, focus }: (typeof found)[number]): Candidate => ({ title: hit.title, kind: hit.kind, news: false, hit, thumb, focus })
  const shown: Candidate[] = [
    ...(photo ? [{ title: story.title, kind: 'image' as const, news: true, hit: null, thumb: photo.bytes }] : []),
    ...found.map(candidate),
  ]
  onProgress(0.35)
  const picks = await judgePictures(context, story, script, shown)
  onProgress(0.45)

  /** Per asset: where it came from, what it shows, and the still that stands for it in a frame. */
  const looks = new Map<string, { by: ReviewShot['by']; sees: string; path: string }>()
  const store = async (source: string, id: string, by: ReviewShot['by'], sees: string, asset: Omit<NewVideoAsset, 'kind' | 'file'>, wanted: 'image' | 'video', { whole = false, focus: chosen }: { whole?: boolean; focus?: Point } = {}): Promise<ReelVisual> => {
    const file = await prepareFile(scope.userId, id, source, dir, { wanted, cutMs: FILM_MS, signal })
    const poster = join(dir, 'ready-poster.jpg')
    const focus = chosen ?? await focusPoint(file.kind === 'image' ? source : poster).catch(() => ({ x: 0.5, y: 0.5 }))
    await createVideoAsset(scope, { ...asset, kind: file.kind, file }, id)
    const still = file.kind === 'image' ? source : `${source}-still.jpg`
    // The next film writes its poster over this one.
    if (still !== source) await copyFile(poster, still)
    looks.set(id, { by, sees, path: still })
    const wide = whole && file.kind === 'image' ? await wideFit(source, focus).catch(() => undefined) : undefined
    return { assetId: id, kind: file.kind === 'video' ? 'video' : 'image', durationMs: file.duration_ms, whole, ...(wide && { wide }), focus, credit: asset.credit ?? '', sourceUrl: asset.sourceUrl ?? '' }
  }
  const refuseQr = async (path: string, kind: 'image' | 'video') => {
    if (await hasQr(path, kind, signal)) throw new Error('ada kode QR yang bisa dipindai')
  }
  const make = async (index: number): Promise<ReelVisual> => {
    const { hit, focus } = shown[index]
    const line = picks.seen.find((one) => one.startsWith(`${index + 1} `)) ?? ''
    const sees = line.slice(line.indexOf(' ') + 1)
    const id = randomUUID()
    if (!hit) {
      const path = join(dir, id)
      await writeFile(path, photo!.bytes)
      return store(path, id, 'news', sees, { origin: 'boost', title: story.title, credit: photo!.label, sourceUrl: photo!.pageUrl }, 'image', { whole: true })
    }
    // A found picture is never from the event itself; on a fire or an accident it has to say so.
    const path = await fetchHit(hit, dir, signal, id, hit.kind === 'video' ? FILM_BYTES : undefined)
    await refuseQr(path, hit.kind)
    return store(path, id, 'found', sees, { origin: hit.provider, title: hit.title, license: hit.license, credit: `${sensitive ? `${labels.illustrationEvent} ` : ''}${hitCredit(hit, language)}`, sourceUrl: hit.pageUrl }, hit.kind, { focus: hit.kind === 'image' ? await squared(path, focus ?? { x: 0.5, y: 0.5 }) : focus })
  }
  const attempt = <T>(made: Promise<T>, what: string): Promise<T | null> => made.catch((error: unknown) => {
    signal.throwIfAborted()
    if (error instanceof VideoError && error.code === 'storage') throw error
    console.error(`[video] ${what} gagal disiapkan, pakai pilihan lain:`, describeError(error))
    return null
  })

  const visuals: ReelVisual[][] = scenes.map(() => [])
  const files = new Map<number, Promise<ReelVisual | null>>()
  const file = (index: number) => {
    const known = files.get(index) ?? attempt(make(index), 'satu gambar')
    files.set(index, known)
    return known
  }
  const news = photo && !picks.rejected.has(0) ? 0 : -1
  /** One picture, one scene. Only the photo of a sad story comes back, once and not right away. */
  const unused = (scene: number, index: number) => {
    if (!files.has(index)) return true
    if (!sensitive || index !== news) return false
    const at = visuals.flatMap((list, other) => (list.some(({ whole }) => whole) ? [other] : []))
    return at.length < 2 && at.every((other) => Math.abs(other - scene) > 1)
  }
  const options = (scene: number) => picks.scenes[scene].filter(({ index, general }) => unused(scene, index) && !(scenes[scene].product && general))
  /** Shows the best of these in the scene; false when none can be fetched or is long enough. */
  const place = async (scene: number, from: readonly ReelPick[], ms: number): Promise<boolean> => {
    for (const { index, general } of from) {
      const visual = await file(index)
      if (!visual || (visual.kind === 'video' && fillSpeed(visual.durationMs, ms + 500) === null)) continue
      visuals[scene].push(general && !sensitive && shown[index].hit ? { ...visual, credit: `${labels.illustration} ${visual.credit}` } : visual)
      return true
    }
    return false
  }
  /** The best picture for the scene, or one for each thing its sentence names. */
  const fill = async (scene: number): Promise<boolean> => {
    const count = picks.things[scene]
    if (!count) return place(scene, options(scene), spansMs[scene])
    if (await place(scene, options(scene).filter(({ shows }) => shows.length === count), spansMs[scene])) return true
    for (let thing = 0; thing < count; thing++) {
      if (await place(scene, options(scene).filter(({ shows }) => shows.length === 1 && shows[0] === thing), spansMs[scene] / count)) continue
      visuals[scene] = []
      break
    }
    return visuals[scene].length > 0 || place(scene, options(scene).filter(({ shows }) => !shows.length), spansMs[scene])
  }
  // The scene with the least choice first; then a second picture for the long ones.
  for (const scene of [...open].sort((a, b) => picks.scenes[a].length - picks.scenes[b].length)) {
    await fill(scene)
    await context.check()
  }
  if (!wish[0] && !visuals[0].length && news >= 0 && unused(0, news)) await place(0, [{ index: news, fit: 0, general: false, shows: [] }], spansMs[0])
  for (const scene of open) {
    if (visuals[scene].length !== 1 || spansMs[scene] <= TWO_PICTURES_MS || picks.things[scene]) continue
    await place(scene, options(scene), spansMs[scene] / 2)
    await context.check()
  }
  onProgress(0.6)

  /** Per scene, what its picture by AI shows. */
  const made: Drawings = new Map()
  let drawings = 0
  let failed = 0
  /** A picture by AI, asked for once more when it fails or comes out empty, dark or blurred. null: the scene needs something else. */
  const drawn = async (scene: number, plan: Drawing): Promise<boolean> => {
    const prompt = drawingPrompt(plan, [...made.values()].map(({ subject }) => subject), people)
    let answered = false
    for (let turn = 0; turn < 2 && failed < AI_FAILS_MAX && drawings < DRAWN_MAX; turn++) {
      const b64 = await attempt(runLogged(scope.userId, 'content_slide', { purpose: 'reel_image', projectId: job.project_id, prompt },
        () => generateImage({ prompt, size: '1088x1920', images: [], group: job.project_id ?? undefined }, undefined, signal), { logOutput: () => null }), 'gambar AI')
      if (!b64) continue
      answered = true
      drawings++
      const id = randomUUID()
      const path = join(dir, id)
      const visual = await attempt((async () => {
        const bytes = Buffer.from(b64, 'base64')
        await writeFile(path, bytes)
        const flaw = await pictureFlaw(bytes, { night: isNight(`${plan.subject} ${plan.picture}`) })
        if (flaw) throw new Error(`gambar ${flaw}`)
        await refuseQr(path, 'image')
        return store(path, id, 'ai', plan.subject, { origin: 'ai', title: plan.subject, credit: labels.illustrationAi }, 'image')
      })(), 'gambar AI')
      if (!visual) continue
      made.set(scene, plan)
      visuals[scene] = [visual]
      return true
    }
    if (!answered) failed++
    return false
  }
  const seen = () => visuals.flat().flatMap(({ assetId }) => looks.get(assetId)?.sees || [])
  /** Draws these scenes; those the director or the image channels leave empty stay so. `cardsFull`: only until the cards fit. */
  const drawAll = async (wanted: readonly number[], why: string[] = [], cardsFull = false, onEach: (fraction: number) => void = () => {}) => {
    if (!mayDraw || !wanted.length || failed >= AI_FAILS_MAX || drawings >= DRAWN_MAX) return
    const plans = await planDrawings(context, story, scenes, wanted, made, seen(), people, why, cardsFull)
    for (const [at, scene] of wanted.entries()) {
      const plan = !cardsFull || crowd().includes(scene) ? plans.get(scene) : undefined
      if (plan) await drawn(scene, plan)
      onEach((at + 1) / wanted.length)
      await context.check()
    }
  }
  const empty = () => open.filter((scene) => !visuals[scene].length && !scenes[scene].product)
  await drawAll(empty(), [], false, (fraction) => onProgress(0.6 + 0.2 * fraction))
  const crowd = () => crowdedCards(visuals.map((list) => !list.length))
  // No drawing either, and too many cards: one more look for a free picture, now also for the scenes the script wanted drawn.
  const bare = crowd().length ? empty() : []
  if (bare.length) {
    const anything = [...new Set(scenes.flatMap(({ queries }) => queries.slice(0, 1)))]
    const wanted = bare.map((scene): ReelScene => ({ ...scenes[scene], picture: 'commons_foto', queries: scenes[scene].queries.length ? scenes[scene].queries : anything }))
    const known = new Set(shown.flatMap(({ hit }) => hit?.key ?? []))
    const more = (await findCandidates(wanted, SHEET.cells, signal, () => {}, !mayDraw, known)).map(candidate)
    const again = await judgePictures(context, story, { ...script, scenes: wanted }, more)
    const from = shown.length
    shown.push(...more)
    picks.seen.push(...again.seen.map((line) => `${parseInt(line, 10) + from} ${line.slice(line.indexOf(' ') + 1)}`))
    for (const [at, scene] of bare.entries()) {
      picks.things[scene] = again.things[at]
      picks.scenes[scene] = again.scenes[at].map((pick) => ({ ...pick, index: pick.index + from }))
      await fill(scene)
      if (!visuals[scene].length && sensitive && news >= 0 && unused(scene, news)) await place(scene, [{ index: news, fit: 0, general: false, shows: [] }], spansMs[scene])
      await context.check()
    }
  }
  onProgress(0.8)

  /** The reel as it stands: a scene without a picture is a card, of another kind than its neighbours. */
  const standing = (): SceneVisuals[] => {
    const cards: (ReelCard | null)[] = []
    for (const [scene, line] of scenes.entries()) cards.push(visuals[scene].length ? null : cardFor(line, [cards[scene - 1], visuals[scene + 1]?.length ? null : scenes[scene + 1]?.card]))
    return cards.map((card, scene) => ({ card, shots: visuals[scene] }))
  }
  const starts = spansMs.map((_, scene) => spansMs.slice(0, scene).reduce((sum, ms) => sum + ms, 0))
  for (let round = 1; round <= REVIEWS_MAX; round++) {
    const last = round >= REVIEWS
    const shots = scenes.flatMap((_, scene) => visuals[scene].map(({ assetId }) => ({ scene, assetId, by: looks.get(assetId)!.by })))
    const doc = assemble(standing())
    const clips = clipSpans(doc).map(({ startMs, endMs }, index) => ({ startMs, endMs, media: doc.clips[index].media }))
    const moments = shots.map(({ scene, assetId }) => {
      const clip = clips.find(({ media, startMs }) => media.kind !== 'color' && media.assetId === assetId && startMs >= starts[scene] - 500)!
      return Math.round(clip.startMs + 0.6 * (clip.endMs - clip.startMs))
    })
    const frames = shots.length ? await reelFrames(doc, new Map([...looks].map(([id, { path }]) => [id, path])), moments) : []
    const reviews = shots.length ? await reviewFrames(context, story, scenes, shots, frames) : []
    const nobody = reviews.every((review) => !review)
    const faults = reviewFaults(reviews, shots)
    // One the answer skipped is looked at again before it goes.
    if (!last && !nobody) for (const index of faults.keys()) if (!reviews[index]) faults.delete(index)
    const skipped = reviews.some((review) => !review)
    for (const [index, review] of reviews.entries()) {
      if (!review) continue
      const { scene, assetId } = shots[index]
      const look = looks.get(assetId)!
      look.sees = review.sees
      const { aim } = review
      const shot = visuals[scene].find((visual) => visual.assetId === assetId)
      if (aim && shot) shot.close = await closerPoint(look.path, shot.focus, aim, sensitive)
    }
    const why: string[] = []
    const gone = new Set<number>()
    for (const [index, fault] of faults) {
      const { scene, assetId } = shots[index]
      why.push(`Adegan ${scene + 1}: ${fault}.`)
      made.delete(scene)
      gone.add(scene)
      // One of two pictures in a long scene can simply go, unless the sentence names both.
      visuals[scene] = picks.things[scene] ? [] : visuals[scene].filter((visual) => visual.assetId !== assetId)
    }
    onProgress(0.8 + 0.2 * round / REVIEWS_MAX)
    // Past the usual rounds only for a reel that would be cancelled over what this one took away.
    if (nobody || round === REVIEWS_MAX || (last && !crowd().length)) break
    const before = visuals.flat().length
    const left = [...gone].filter((scene) => !visuals[scene].length).sort((a, b) => a - b)
    for (const scene of left) await fill(scene)
    await drawAll(left.filter((scene) => !visuals[scene].length && !scenes[scene].product), why)
    // Too many cards: those that could have been a picture are planned after all, and drawn until it is enough.
    const soft = crowd().filter((scene) => !numbers[scene] && !scenes[scene].product)
    if (soft.length) await drawAll(soft, why, true)
    await context.check()
    if (visuals.flat().length === before && !skipped) break
  }
  onProgress(1)
  // Without enough pictures it would be a reel of cards: better none, and the credits back.
  if (crowd().length) throw new VideoError('no_pictures', `${visuals.filter((list) => !list.length).length} kartu dari ${scenes.length} adegan`)
  return standing()
}
