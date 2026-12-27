import 'server-only'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { AiOutputError, readJson, runLogged, snippetOf } from '../ai'
import { writerModel } from '../app-settings'
import type { BoostStory } from '../boost-script'
import { contactSheet, downloadThumb } from '../boost-visual'
import { VISUAL_BODY_BUDGET } from '../brand'
import { writerCompletion } from '../content-ai'
import { describeError } from '../errors'
import { generateImage } from '../nine-router'
import { focusPoint } from './engine/server'
import { VideoError } from './error'
import { fetchHit, hitCredit } from './fetch-hit'
import type { JobContext } from './job-runner'
import { createVideoAsset, type NewVideoAsset } from './media'
import { searchMedia } from './media-search'
import type { MediaHit, ReelScene } from './options'
import { prepareFile } from './prepare'
import { behindWords, cardScenes, cardsMax, fillSpeed, nextFill, showAgain, TWO_SHOTS_MS, type ReelVisual, type SceneVisuals } from './reel-doc'
import { forgedIn, framing, isBanned, parseReelReview, readDrawings, reviewFaults, reviewScore, type Drawings } from './reel-drawings'
import { buildReelDrawMessages, buildReelPickMessages, buildReelReviewMessages, drawingPrompt, FIT_MIN, type Drawing, type PickCandidate, type ReviewShot } from './reel-prompt'
import type { VideoDoc } from './doc'
import { hasQr } from './qr'
import { videoLabels } from './reel-labels'
import type { ReelScript } from './reel-script'

/** What decides which pictures a story may have. */
type Told = Pick<ReelScript, 'scenes' | 'sensitive' | 'crime' | 'mayDraw'>

/** Pictures by AI fill in where no free photo shows the sentence, never on a story of grief: a right drawing beats a photo of something else (CEO, 27 Dec 2026). */
const AI_IMAGES_MAX = 6
/** All drawings of one reel, those that replace a picture after the last look included. */
const DRAWN_MAX = 9
/** How often the director of the drawings is sent back to find another subject. */
const PLAN_TRIES = 3
/** How often the finished row of pictures is looked at; what is wrong is drawn anew in between. */
const REVIEWS = 3
/** After this many scenes whose picture by AI failed twice the channels are down: asking on only keeps the owner waiting. */
const AI_FAILS_MAX = 2
/** Numbered sheets the pictures are judged from: upright cells, big enough to see what a picture really shows. */
const SHEET = { cells: 12, width: 264, height: 440 }
const SHEET_MAX = 3 * SHEET.cells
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
  const answer = readJson(content)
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

/** A found picture as the reel will crop it, so it isn't chosen for something the crop leaves out. */
async function asShown(bytes: Buffer): Promise<{ thumb: Buffer; focus: Point }> {
  const { data, info } = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true })
  const focus = await focusPoint(data)
  return { focus, thumb: await sharp(data).extract(uprightPart(info.width, info.height, focus)).toBuffer() }
}

/** Below this mean brightness (0 to 255) a phone shows little more than a black screen behind the words. */
const DARK = 60
const tooDark = async (thumb: Buffer) => (await sharp(thumb).greyscale().stats()).channels[0].mean < DARK

/** How often a busy Commons is asked the same thing, with 1.5 and 3 seconds in between. */
const ATTEMPTS = 3

/** Free photos and videos for every scene. A source that is down leaves scenes to the next choice. */
async function findCandidates(
  scenes: readonly ReelScene[], room: number, signal: AbortSignal, onProgress: (fraction: number) => void, bright: boolean, known: ReadonlySet<string> = new Set(),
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
    answers.set(key, found ?? [])
    return found ?? []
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
      downloadThumb(hit.thumbUrl).then(asShown).then(async (seen) => (bright && await tooDark(seen.thumb) ? [] : [{ hit, ...seen }])).catch(() => [])))).flat())
  }
  return shown
}

/** The sheets as data URLs, in a lower quality when together they are too big for one request. */
async function sheetsOf(thumbs: readonly Buffer[]): Promise<string[]> {
  const { cells, width, height } = SHEET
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

/** The last look at the row. Without an answer the reel stays as it is. */
async function reviewPictures({ scope, signal, job }: Pick<JobContext, 'scope' | 'signal' | 'job'>, story: BoostStory, scenes: readonly ReelScene[], shots: readonly ReviewShot[], thumbs: readonly Buffer[]) {
  if (!shots.length) return []
  const sheets = await sheetsOf(thumbs)
  return runLogged(scope.userId, 'content_slide', { purpose: 'reel_review', projectId: job.project_id },
    async () => parseReelReview(await writerCompletion(buildReelReviewMessages(story, scenes, shots, sheets), signal, undefined, 'low'), shots.length),
    { model: writerModel(), logOutput: (rows) => ({ shots: rows.map((row, index) => ({ scene: shots[index].scene + 1, by: shots[index].by, ...row })) }) }).catch((error: unknown) => {
    signal.throwIfAborted()
    console.error('[video] pemeriksaan akhir gambar gagal:', describeError(error))
    return []
  })
}

/**
 * What to draw for these scenes, each another thing seen from another distance and angle. A scene whose subject keeps
 * coming back twice is left out; when the AI gives no answer at all, the script's own idea is drawn.
 */
async function planDrawings({ scope, signal, job }: Pick<JobContext, 'scope' | 'signal' | 'job'>, story: BoostStory, scenes: readonly ReelScene[], wanted: readonly number[], made: Drawings, taken: readonly string[], people: boolean, faults: string[] = []): Promise<Drawings> {
  const plans: Drawings = new Map()
  let answered = false
  let issues = faults
  for (let attempt = 0; attempt < PLAN_TRIES; attempt++) {
    const left = wanted.filter((scene) => !plans.has(scene))
    if (!left.length) break
    const all = new Map([...made, ...plans])
    const messages = buildReelDrawMessages(story, scenes, left, [...taken, ...[...all.values()].map(({ subject }) => subject)], issues, people)
    const read = await runLogged(scope.userId, 'content_slide', { purpose: 'reel_draw_plan', projectId: job.project_id },
      async () => readDrawings(await writerCompletion(messages, signal, undefined, 'low'), left, all, `${story.title} ${story.summary} ${story.article}`),
      { model: writerModel(), logOutput: (found) => ({ issues: found.issues, plans: [...found.plans].map(([scene, plan]) => ({ scene: scene + 1, ...plan })) }) }).catch((error: unknown) => {
      signal.throwIfAborted()
      console.error('[video] rencana gambar AI gagal:', describeError(error))
      return null
    })
    if (!read) continue
    answered = true
    issues = read.issues
    for (const [scene, plan] of read.plans) plans.set(scene, plan)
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

/**
 * What every scene shows, in the owner's order of trust: a picture that fits its sentence, the story's own photo, a few
 * AI pictures, and else its words over a blurred picture. No picture is in more than two scenes, nor in two in a row.
 * A named place never borrows the general picture that stood for another one, and no found or drawn picture has a QR
 * code a viewer could scan. At the end the whole row is looked at once more next to its sentences, and what doesn't
 * belong or looks like another picture is drawn anew. One picture that fails never costs the reel.
 */
export async function findReelVisuals(
  context: JobContext, story: BoostStory, script: Told, spansMs: readonly number[], photo: NewsPhoto | null,
  onProgress: (fraction: number) => void, language = 'id',
): Promise<SceneVisuals[]> {
  const { scope, dir, signal, job } = context
  const { scenes, sensitive, mayDraw } = script
  // A fraud is drawn without anybody in it.
  const people = !sensitive
  const labels = videoLabels(language)
  const found = await findCandidates(scenes, SHEET_MAX - (photo ? 1 : 0), signal, (fraction) => onProgress(0.3 * fraction), mayDraw)
  const candidate = ({ hit, thumb, focus }: (typeof found)[number]): Candidate => ({ title: hit.title, kind: hit.kind, news: false, hit, thumb, focus })
  const shown: Candidate[] = [
    ...(photo ? [{ title: story.title, kind: 'image' as const, news: true, hit: null, thumb: photo.bytes }] : []),
    ...found.map(candidate),
  ]
  onProgress(0.35)
  const picks = await judgePictures(context, story, script, shown)
  onProgress(0.45)

  const store = async (source: string, id: string, asset: Omit<NewVideoAsset, 'kind' | 'file'>, wanted: 'image' | 'video', { whole = false, focus: chosen }: { whole?: boolean; focus?: Point } = {}): Promise<ReelVisual> => {
    const file = await prepareFile(scope.userId, id, source, dir, { wanted, cutMs: FILM_MS, signal })
    const focus = chosen ?? await focusPoint(file.kind === 'image' ? source : join(dir, 'ready-poster.jpg')).catch(() => ({ x: 0.5, y: 0.5 }))
    await createVideoAsset(scope, { ...asset, kind: file.kind, file }, id)
    return { assetId: id, kind: file.kind === 'video' ? 'video' : 'image', durationMs: file.duration_ms, whole, focus, credit: asset.credit ?? '', sourceUrl: asset.sourceUrl ?? '' }
  }
  const refuseQr = async (path: string, kind: 'image' | 'video') => {
    if (await hasQr(path, kind, signal)) throw new Error('ada kode QR yang bisa dipindai')
  }
  const make = async (candidate: Candidate): Promise<ReelVisual> => {
    const id = randomUUID()
    if (!candidate.hit) {
      const path = join(dir, id)
      await writeFile(path, photo!.bytes)
      return store(path, id, { origin: 'boost', title: story.title, credit: photo!.label, sourceUrl: photo!.pageUrl }, 'image', { whole: true })
    }
    const { hit } = candidate
    // A found picture is never from the event itself; on a fire or an accident it has to say so.
    const path = await fetchHit(hit, dir, signal, id, hit.kind === 'video' ? FILM_BYTES : undefined)
    await refuseQr(path, hit.kind)
    return store(path, id, { origin: hit.provider, title: hit.title, license: hit.license, credit: `${sensitive ? `${labels.illustrationEvent} ` : ''}${hitCredit(hit, language)}`, sourceUrl: hit.pageUrl }, hit.kind, { focus: candidate.focus })
  }

  const attempt = (made: Promise<ReelVisual>, what: string): Promise<ReelVisual | null> => made.catch((error: unknown) => {
    signal.throwIfAborted()
    if (error instanceof VideoError && error.code === 'storage') throw error
    console.error(`[video] ${what} gagal disiapkan, pakai pilihan lain:`, describeError(error))
    return null
  })
  /** Per scene, what its picture by AI shows; and what each picture looks like, for the last look. */
  const made: Drawings = new Map()
  const drawings: ReelVisual[] = []
  const looks = new Map<string, { by: ReviewShot['by']; thumb: Buffer }>()
  const draw = (plan: Drawing): Promise<ReelVisual> => {
    const prompt = drawingPrompt(plan, [...made.values()].map(({ subject }) => subject).filter((subject) => subject !== plan.subject), people)
    return runLogged(scope.userId, 'content_slide', { purpose: 'reel_image', projectId: job.project_id, prompt },
      () => generateImage({ prompt, size: '1088x1920', images: [], group: job.project_id ?? undefined }, undefined, signal), { logOutput: () => null })
      .then(async (b64) => {
        const id = randomUUID()
        const path = join(dir, id)
        const bytes = Buffer.from(b64, 'base64')
        await writeFile(path, bytes)
        await refuseQr(path, 'image')
        looks.set(id, { by: 'ai', thumb: await sharp(bytes).resize({ width: SHEET.width * 2 }).jpeg().toBuffer() })
        return store(path, id, { origin: 'ai', title: plan.subject, credit: labels.illustrationAi }, 'image')
      })
  }

  let failed = 0
  /** A picture by AI, asked for once more when it fails. null: the scene needs something else. */
  const drawn = async (scene: number, plan: Drawing | undefined): Promise<ReelVisual | null> => {
    if (!plan || failed >= AI_FAILS_MAX || drawings.length >= DRAWN_MAX) return null
    const visual = await attempt(draw(plan), 'gambar AI') ?? await attempt(draw(plan), 'gambar AI (percobaan kedua)')
    if (visual) {
      made.set(scene, plan)
      drawings.push(visual)
    } else failed++
    return visual
  }

  /** What each picture shows, in the words of whoever looked at it: the drawings keep clear of it. */
  const sees = new Map<string, string>()
  const cards = cardScenes(scenes, sensitive)
  const visuals: ReelVisual[][] = scenes.map(() => [])
  const files = new Map<number, Promise<ReelVisual | null>>()
  const file = (index: number) => {
    const known = files.get(index) ?? attempt(make(shown[index]).then((visual) => {
      looks.set(visual.assetId, { by: shown[index].hit ? 'found' : 'news', thumb: shown[index].thumb })
      const seen = picks.seen.find((line) => line.startsWith(`${index + 1} `))
      if (seen) sees.set(visual.assetId, seen.slice(seen.indexOf(' ') + 1))
      return visual
    }), 'satu gambar')
    files.set(index, known)
    return known
  }
  /** Per general picture, the named place it stands for. */
  const standsFor = new Map<string, string>()
  const elsewhere = (scene: number, { assetId }: ReelVisual) => {
    const before = standsFor.get(assetId)
    return Boolean(before && picks.places[scene] && before !== picks.places[scene])
  }
  /** Shows the best of these in the scene; false when none is left, long enough and not seen too often. */
  const place = async (scene: number, options: readonly ReelPick[], ms: number): Promise<boolean> => {
    for (const { index, general } of options) {
      const made = await file(index)
      const visual = made && (made.kind === 'image' || fillSpeed(made.durationMs, ms + 500) !== null) ? showAgain(visuals, scene, made) : null
      if (!visual || (general && elsewhere(scene, visual))) continue
      if (general && picks.places[scene]) standsFor.set(visual.assetId, picks.places[scene])
      visuals[scene].push(general && !sensitive && shown[index].hit ? { ...visual, credit: `${labels.illustration} ${visual.credit}` } : visual)
      return true
    }
    return false
  }
  /** Pictures that may stand alone in this scene: never one of two things the sentence names side by side. */
  const alone = (scene: number, options: readonly ReelPick[]) => options.filter(({ shows }) => !shows.length || shows.length === picks.things[scene])
  /** The best picture for the scene, or one for each thing its sentence names. */
  const fill = async (scene: number, options: readonly ReelPick[]): Promise<boolean> => {
    const count = picks.things[scene]
    if (!count) return place(scene, options, spansMs[scene])
    if (await place(scene, options.filter(({ shows }) => shows.length === count), spansMs[scene])) return true
    for (let thing = 0; thing < count; thing++) {
      if (await place(scene, options.filter(({ shows }) => shows.length === 1 && shows[0] === thing), spansMs[scene] / count)) continue
      visuals[scene] = []
      break
    }
    return visuals[scene].length > 0 || place(scene, options.filter(({ shows }) => !shows.length), spansMs[scene])
  }
  const fresh = (scene: number) => picks.scenes[scene].filter(({ index }) => !files.has(index))
  const open = scenes.flatMap((_, scene) => (cards[scene] ? [] : [scene]))
  // The scene with the least choice first; then a second picture for the long ones; then one that fits here too, once more.
  for (const scene of [...open].sort((a, b) => picks.scenes[a].length - picks.scenes[b].length)) {
    await fill(scene, fresh(scene))
    await context.check()
  }
  onProgress(0.65)
  for (const scene of open) {
    if (visuals[scene].length === 1 && spansMs[scene] > TWO_SHOTS_MS) await place(scene, alone(scene, fresh(scene)), spansMs[scene] / 2)
    await context.check()
  }
  for (const scene of open) if (!visuals[scene].length) await fill(scene, picks.scenes[scene])
  onProgress(0.75)

  const seenIn = (rows: readonly (readonly ReelVisual[])[]) => [...new Set(rows.flat().map(({ assetId }) => assetId))].flatMap((assetId) => sees.get(assetId) ?? [])
  /**
   * Looks at the row as a viewer would and draws anew what is off. The next look compares: a new picture that shows its
   * sentence no better than the one it replaced gives the place back. A drawing that fails leaves the picture that was there.
   */
  const lastLook = async (): Promise<Set<string>> => {
    const banned = new Set<string>()
    const scores = new Map<string, number>()
    const before = new Map<string, ReelVisual>()
    for (let round = 1; round <= REVIEWS; round++) {
      const shots = scenes.flatMap((_, scene) => (blurred[scene] ? [] : visuals[scene].map(({ assetId }, at) => ({ scene, at, assetId, by: looks.get(assetId)!.by }))))
      const reviews = await reviewPictures(context, story, scenes, shots, shots.map(({ assetId }) => looks.get(assetId)!.thumb))
      const faults = reviewFaults(reviews, shots)
      reviews.forEach((review, index) => {
        if (!review) return
        sees.set(shots[index].assetId, review.sees)
        scores.set(shots[index].assetId, reviewScore(review, faults.get(index)))
        if (isBanned(review, shots[index].by)) banned.add(shots[index].assetId)
      })
      const wrong = [...faults.keys()].map((index) => shots[index])
      let changed = false
      const swap = (scene: number, assetId: string, visual: ReelVisual) => {
        visuals[scene] = visuals[scene].map((old) => (old.assetId === assetId ? visual : old))
        changed = true
      }
      for (const { scene, assetId } of wrong) {
        const old = before.get(assetId)
        if (old && (scores.get(old.assetId) ?? 0) >= (scores.get(assetId) ?? 0)) swap(scene, assetId, old)
      }
      if (!wrong.length || round === REVIEWS) return banned
      // One of two pictures in a long scene can simply go, unless the sentence names both.
      const spare = wrong.filter(({ scene, at }) => visuals[scene].length > 1 && !picks.things[scene] && !wrong.some((other) => other.scene === scene && other.at < at))
      // Read before a spare one goes: that moves the picture next to it.
      const redo = wrong.filter((shot) => !spare.includes(shot)).map(({ scene, at }) => ({ scene, old: visuals[scene][at] }))
      for (const { scene, at } of spare) visuals[scene] = visuals[scene].filter((_, index) => index !== at)
      const kept = shots.filter((shot) => !wrong.includes(shot)).map(({ assetId }) => sees.get(assetId) ?? '').filter(Boolean)
      const room = redo.length && failed < AI_FAILS_MAX && drawings.length < DRAWN_MAX
      const why = [...faults].map(([index, fault]) => `Adegan ${shots[index].scene + 1}: ${fault}.`)
      const better = room ? await planDrawings(context, story, scenes, [...new Set(redo.map(({ scene }) => scene))], made, kept, people, why) : new Map<number, Drawing>()
      for (const { scene, old } of redo) {
        const visual = await drawn(scene, better.get(scene))
        better.delete(scene)
        if (visual) {
          before.set(visual.assetId, old)
          swap(scene, old.assetId, visual)
        }
        await context.check()
      }
      changed ||= spare.length > 0
      if (!changed) return banned
    }
    return banned
  }

  const empty = open.filter((scene) => !visuals[scene].length)
  const own = photo && empty.length && !picks.rejected.has(0) ? await file(0) : null
  const plans = mayDraw && empty.length ? await planDrawings(context, story, scenes, empty, made, seenIn(visuals), people) : new Map<number, Drawing>()
  let asked = 0
  // The scenes the script wants drawn keep their share.
  let promised = !mayDraw ? 0 : Math.min(AI_IMAGES_MAX, empty.filter((scene) => scenes[scene].picture === 'gambar_ai').length)
  for (const [done, scene] of empty.entries()) {
    const wish = scenes[scene].picture === 'gambar_ai'
    if (wish && promised) promised--
    // In the middle a drawing of the sentence itself comes before a picture that was seen elsewhere in the reel.
    const middle = scene > 0 && scene < scenes.length - 1
    const ask = { photo: own, drawFirst: wish || middle || picks.places[scene] !== '', mayDraw: plans.has(scene) && asked + promised < AI_IMAGES_MAX }
    let next = nextFill(visuals, scene, ask)
    if (next === 'draw') {
      asked++
      next = await drawn(scene, plans.get(scene)) ?? nextFill(visuals, scene, { ...ask, mayDraw: false })
    }
    if (next && next !== 'draw' && !elsewhere(scene, next)) visuals[scene].push(next)
    onProgress(0.75 + 0.15 * (done + 1) / empty.length)
    await context.check()
  }
  // No drawing either: one more look for a free picture, now also for the scenes the script wanted drawn.
  const bare = !mayDraw ? [] : open.filter((scene) => !visuals[scene].length)
  if (bare.length) {
    const anything = [...new Set(scenes.flatMap(({ queries }) => queries.slice(0, 1)))]
    const wanted = bare.map((scene): ReelScene => ({ ...scenes[scene], picture: 'commons_foto', queries: scenes[scene].queries.length ? scenes[scene].queries : anything }))
    const seen = new Set(shown.flatMap(({ hit }) => hit?.key ?? []))
    const more = (await findCandidates(wanted, SHEET.cells, signal, () => {}, true, seen)).map(candidate)
    const again = await judgePictures(context, story, { ...script, scenes: wanted }, more)
    const from = shown.length
    shown.push(...more)
    for (const [at, scene] of bare.entries()) {
      picks.things[scene] = again.things[at]
      picks.places[scene] = again.places[at] || picks.places[scene]
      picks.scenes[scene] = again.scenes[at].map((pick) => ({ ...pick, index: pick.index + from }))
      await fill(scene, picks.scenes[scene])
      await context.check()
    }
  }
  onProgress(1)
  // Words over a blurred picture, or a moving gradient. Even a news photo full of text is fine behind them.
  const blurred = [...cards]
  for (const scene of open) {
    if (visuals[scene].length) continue
    const crowded = scene === 0 || blurred.filter(Boolean).length >= cardsMax(sensitive) || blurred[scene - 1] || blurred[scene + 1]
    // A sad story has no drawing to turn to: past its cards it borrows a picture of the same story, from the nearest scene.
    const near = picks.scenes.flatMap((options, from) => (from === scene ? [] : alone(from, options).map((pick) => ({ pick, far: Math.abs(from - scene) })))).sort((a, b) => a.far - b.far)
    blurred[scene] = !(sensitive && crowded && await place(scene, near.map(({ pick }) => pick), spansMs[scene]))
    // An ordinary story shows one of its own drawings once more, but never in a sentence about a named place.
    if (blurred[scene] && crowded && !picks.places[scene]) {
      const back = drawings.reduce<ReelVisual | null>((found, drawing) => found ?? showAgain(visuals, scene, drawing), null)
      if (back) {
        visuals[scene].push(back)
        blurred[scene] = false
      }
    }
    await context.check()
  }
  // Without enough pictures it would be a reel of text cards: better none, and the credits back.
  const refuseCards = () => {
    const cardCount = blurred.filter(Boolean).length
    const inARow = blurred.some((card, scene) => card && blurred[scene + 1])
    if (cardCount > cardsMax(sensitive) || (!sensitive && inARow)) throw new VideoError('no_pictures', `${cardCount} kartu dari ${scenes.length} adegan${inARow ? ', berurutan' : ''}`)
  }
  refuseCards()
  if (mayDraw) {
    // Still money, an emblem or another product after the last try: the story's own photo, a drawing of this reel, else words on a card.
    const banned = await lastLook()
    // The cards go to the drawings first, which may not stay; a photo of a similar thing says "Ilustrasi" and may.
    const onlyFound = (scene: number) => visuals[scene].every(({ assetId }) => looks.get(assetId)?.by === 'found')
    for (const scene of [...open].sort((a, b) => Number(onlyFound(a)) - Number(onlyFound(b)))) {
      const had = visuals[scene]
      if (!had.some(({ assetId }) => banned.has(assetId))) continue
      visuals[scene] = visuals[scene].filter(({ assetId }) => !banned.has(assetId))
      if (visuals[scene].length) continue
      const photograph = photo && !picks.rejected.has(0) ? await file(0) : null
      const others = picks.places[scene] ? [] : drawings.filter(({ assetId }) => !banned.has(assetId))
      const instead = [photograph, ...others].reduce<ReelVisual | null>((found, one) => found ?? (one && showAgain(visuals, scene, one)), null)
      const full = blurred.filter(Boolean).length >= cardsMax(sensitive) || blurred[scene - 1] || blurred[scene + 1]
      if (instead) visuals[scene].push(instead)
      // Past the cards it stays rather than costing the owner the reel.
      else if (full && had.every(({ assetId }) => looks.get(assetId)?.by === 'found')) visuals[scene] = had
      else blurred[scene] = true
    }
    refuseCards()
  }
  for (const [scene, card] of blurred.entries()) {
    if (!card) continue
    const behind = behindWords(visuals, scene, spansMs[scene] + 500) ?? (photo && await file(0).then((made) => made && showAgain(visuals, scene, made)))
    if (behind) visuals[scene].push(behind)
  }
  return scenes.map((_, scene) => ({ card: blurred[scene], shots: visuals[scene] }))
}

/** The story's own photo stands whole and still wherever it is the picture: no crop cuts its watermark or picks out a phone number. */
export function showWhole(doc: VideoDoc, scenes: readonly SceneVisuals[]): VideoDoc {
  const own = new Set(scenes.flatMap(({ card, shots }) => (card ? [] : shots.filter(({ whole }) => whole).map(({ assetId }) => assetId))))
  return { ...doc, clips: doc.clips.map((clip) => (clip.media.kind === 'image' && own.has(clip.media.assetId) ? { ...clip, fit: 'blur', zoom: 1, motion: 'none' } : clip)) }
}
