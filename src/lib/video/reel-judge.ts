import 'server-only'
import { AiOutputError, runLogged, snippetOf } from '../ai'
import { writerModel } from '../app-settings'
import type { BoostStory } from '../boost-script'
import { contactSheet } from '../boost-visual'
import { VISUAL_BODY_BUDGET } from '../brand'
import { writerCompletion } from '../content-ai'
import { describeError } from '../errors'
import type { JobContext } from './job-runner'
import type { ReelScene } from './options'
import type { Patience } from './patience'
import { forgedIn, framing, lastJson, parseReelReview, readDrawings, saidOf, type Drawings, type Review } from './reel-drawings'
import { readNamed, standsFor, type Named } from './reel-named'
import { FILM_TOPICS, buildFilmSiftMessages, buildFilmTopicMessages, buildReelDrawMessages, buildReelPickMessages, buildReelReviewMessages, FIT_MIN, type PickCandidate, type ReviewShot } from './reel-prompt'
import type { ReelScript } from './reel-script'

/** The three questions a reel asks the text model about its pictures: which fit, what to draw, and is it right now. */

/** What decides which pictures a story may have. */
export type Told = Pick<ReelScript, 'scenes' | 'sensitive' | 'crime' | 'mayDraw' | 'product'> & {
  /** The reel is made of film where it can be. */
  film?: boolean
}
/** `thumb` is a found picture cropped the way the reel shows it. */
export interface Shown extends PickCandidate { thumb: Buffer }

/** How often the director of the drawings is sent back to find another subject. */
const PLAN_TRIES = 3
/** Numbered sheets the pictures are judged from: upright cells, big enough to see what a picture really shows. */
export const SHEET = { cells: 12, width: 264, height: 440 }
/** Covers of films, smaller: here only what lies over the picture counts, and whose face fills it. */
const COVERS = { cells: 16, width: 200, height: 356 }
/** In one question; more are asked in two halves at once. */
const COVERS_MAX = 6 * COVERS.cells
/** Finished frames, bigger: whether a screen is blank or a word is lost only shows from close by. */
const FRAMES = { cells: 8, width: 300, height: 533 }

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
  /** Per scene, the kind, event, place or work its sentence names, which not every picture may stand for. */
  named: (Named | null)[]
  /** What it saw in each picture. */
  sees: Map<number, string>
  /** The same for the log: the way to find out why a reel shows what it shows. */
  seen: string[]
}

/**
 * `blames`: whether being recognised in this picture is enough to keep it out, whatever score it got. `tells`: what the
 * source says about it. `trusts`: whether the judge's word is enough that it shows the kind of thing the sentence names;
 * a caption on TikTok rarely names the dish on the table.
 */
export function parseReelPicks(content: string, scenes: number, count: number, blames: (index: number) => boolean = () => false, tells: (index: number) => string = () => '', trusts: (index: number) => boolean = () => false): ReelPicks {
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
    const row = adegan[scene] as { benda?: unknown; tempat?: unknown; khusus?: unknown; gambar?: unknown } | null | undefined
    const place = String(row?.tempat ?? '').trim().toLowerCase()
    const equal = names(row?.benda)
    // Two places side by side need no equal share: a real photo of one beats a drawing of neither.
    const things = equal.length > 1 && !equal.some((name) => place && (place.includes(name) || name.includes(place))) ? equal : []
    return { place, things, named: readNamed(row?.khusus), found: rows(Array.isArray(row) ? row : row?.gambar) }
  })
  const legible = new Map(pictures.map((row) => [row.index, String(row.terbaca ?? '')]))
  return {
    rejected,
    sees: new Map(pictures.map((row) => [row.index, String(row.isi ?? '').slice(0, 80)])),
    named: listed.map(({ named }) => named),
    seen: pictures.map((row) => `${row.index + 1}${rejected.has(row.index) ? 'x' : ''} ${String(row.isi ?? '').slice(0, 80)}${row.mirip ? ` (mirip ${String(row.mirip).slice(0, 40)})` : ''}`),
    things: listed.map(({ things }) => things.length),
    places: listed.map(({ place }) => place),
    scenes: listed.map(({ things, named, found }) => found
      .filter((row, at, all) => Number(row.cocok) >= FIT_MIN && !saidOf(row.lawan) && !rejected.has(row.index) && all.findIndex((other) => other.index === row.index) === at)
      .sort((one, other) => Number(other.cocok) - Number(one.cocok))
      .flatMap((row) => {
        const evidence = `${tells(row.index)} ${legible.get(row.index) ?? ''}`
        const stands = standsFor(named, evidence)
        return stands === 'no' && !trusts(row.index) ? [] : [{ index: row.index, fit: Number(row.cocok), general: row.umum === true || stands !== 'exact', shows: names(row.benda).map((name) => things.indexOf(name)).filter((thing) => thing >= 0) }]
      })),
  }
}

export const noPicks = (scenes: number): ReelPicks => {
  const each = <T>(value: () => T) => Array.from({ length: scenes }, value)
  return { scenes: each(() => []), things: each(() => 0), places: each(() => ''), named: each(() => null), rejected: new Set(), sees: new Map(), seen: [] }
}

/** The sheets as data URLs, in a lower quality when together they are too big for one request. */
async function sheetsOf(thumbs: readonly Buffer[], { cells, width, height } = SHEET): Promise<string[]> {
  for (let quality = 78; ; quality -= 12) {
    const sheets: string[] = []
    for (let from = 0; from < thumbs.length; from += cells) sheets.push(await contactSheet(thumbs.slice(from, from + cells), { from, width, height, quality }))
    if (quality < 40 || sheets.join('').length < VISUAL_BODY_BUDGET) return sheets
  }
}

/** What a question to the text model needs, and how long it may be waited for. */
export interface Asking { job: Pick<JobContext, 'scope' | 'job'>; signal: AbortSignal; patience: Patience }

/** How often a busy model is asked, and how often one that answered with something unreadable. */
const TRIES = 4
const UNREADABLE = 2

/** Asks until there is an answer: at once after a broken one, after a wait when nobody answered. null when it stays without. */
async function insist<T>({ patience, signal }: Asking, what: string, ask: () => Promise<T>): Promise<T | null> {
  for (let turn = 1, broken = 0; ; turn++) {
    try {
      const answer = await ask()
      patience.answered()
      return answer
    } catch (error) {
      console.error(`[video] ${what} gagal:`, describeError(error))
      const rest = patience.refused()
      if (signal.aborted) return null
      if (error instanceof AiOutputError ? ++broken >= UNREADABLE : turn >= TRIES || !await patience.sit(rest)) return null
    }
  }
}

/** Per scene, what to look for on TikTok; nothing when nobody answers, and the script's keywords are used. */
export async function filmTopics(asking: Asking, story: BoostStory, scenes: readonly ReelScene[]): Promise<string[][]> {
  const { job: { scope, job }, signal } = asking
  return await insist(asking, 'topik video TikTok', () => runLogged(scope.userId, 'content_slide', { purpose: 'reel_film_topics', projectId: job.project_id },
    async () => {
      const content = await writerCompletion(buildFilmTopicMessages(story, scenes), signal, undefined, 'low')
      const rows: unknown = lastJson(content)?.adegan
      if (!Array.isArray(rows)) throw new AiOutputError(snippetOf(content))
      return scenes.map((_, at) => (Array.isArray(rows[at]) ? rows[at] : []).flatMap((topic: unknown) => (typeof topic === 'string' && /[a-z]{2}/i.test(topic) ? [topic.trim().slice(0, 40)] : [])).slice(0, FILM_TOPICS))
    },
    { model: writerModel(), logOutput: (topics) => ({ topics }) })) ?? []
}

/** Which of these covers are free of big words, stickers and strangers' faces, in the same order; null when nobody could look at them. */
export async function cleanFilms(asking: Asking, covers: readonly Buffer[]): Promise<number[] | null> {
  if (covers.length > COVERS_MAX) {
    const half = Math.ceil(covers.length / 2)
    const [first, second] = await Promise.all([cleanFilms(asking, covers.slice(0, half)), cleanFilms(asking, covers.slice(half))])
    return first || second ? [...first ?? [], ...(second ?? []).map((index) => index + half)] : null
  }
  const { job: { scope, job }, signal } = asking
  const sheets = await sheetsOf(covers, COVERS)
  return insist(asking, 'penyaringan klip TikTok', () => runLogged(scope.userId, 'content_slide', { purpose: 'reel_film_sift', projectId: job.project_id },
    async () => {
      const content = await writerCompletion(buildFilmSiftMessages(covers.length, sheets), signal, undefined, 'low')
      const clean: unknown = lastJson(content)?.bersih
      if (!Array.isArray(clean)) throw new AiOutputError(snippetOf(content))
      return covers.flatMap((_, index) => (clean.some((no) => Number(no) === index + 1) ? [index] : []))
    },
    { model: writerModel(), logOutput: (clean) => ({ covers: covers.length, clean: clean.map((index) => index + 1) }) }))
}

/** Which pictures fit which sentence, judged from what they show; null when nobody could look at them. */
export async function judgePictures(asking: Asking, story: BoostStory, { scenes, sensitive, crime, film }: Told, shown: readonly Shown[]): Promise<ReelPicks | null> {
  if (!shown.length) return noPicks(scenes.length)
  const { job: { scope, job }, signal } = asking
  const sheets = await sheetsOf(shown.map((item) => item.thumb))
  const tells = (index: number) => [shown[index].title, shown[index].about].filter(Boolean).join(' ')
  return insist(asking, 'pemilihan gambar', () => runLogged(scope.userId, 'content_slide', { purpose: 'reel_visual', projectId: job.project_id },
    async () => parseReelPicks(await writerCompletion(buildReelPickMessages(story, scenes, shown, sheets, { sensitive, crime, film }), signal, undefined, 'low'), scenes.length, shown.length, (index) => crime && !shown[index].news, tells, (index) => !!film && shown[index].kind === 'video'),
    { model: writerModel(), logOutput: ({ scenes: fits, seen, named }) => ({ seen, named, scenes: fits.map((list) => list.map(({ index, fit, general }) => `${index + 1}${general ? 'u' : ''}=${fit}`).join(' ')) }) }))
}

/** What a viewer would say of the finished frames; null for one that got no mark. */
export async function reviewFrames(asking: Asking, story: BoostStory, scenes: readonly ReelScene[], shots: readonly ReviewShot[], frames: readonly Buffer[], sensitive: boolean): Promise<(Review | null)[]> {
  const { job: { scope, job }, signal } = asking
  const sheets = await sheetsOf(frames, FRAMES)
  return await insist(asking, 'pemeriksaan akhir gambar', () => runLogged(scope.userId, 'content_slide', { purpose: 'reel_review', projectId: job.project_id },
    async () => parseReelReview(await writerCompletion(buildReelReviewMessages(story, scenes, shots, sheets, sensitive), signal, undefined, 'low'), shots.length),
    { model: writerModel(), logOutput: (rows) => ({ shots: rows.map((row, index) => ({ scene: shots[index].scene + 1, by: shots[index].by, ...row })) }) })) ?? shots.map(() => null)
}

/**
 * What to draw for these scenes, each another thing seen from another distance and angle. A scene that can't be drawn, or
 * whose subject keeps coming back twice, is left out; when the AI gives no answer at all, the script's own idea is drawn.
 * `untilEnough`: the reel has no room for more scenes without a picture, so leaving one out is no answer.
 */
export async function planDrawings(asking: Asking, story: BoostStory, scenes: readonly ReelScene[], wanted: readonly number[], { made, taken, people, named = [], faults = [], untilEnough = false }: {
  made: Drawings; taken: readonly string[]; people: boolean; named?: readonly (Named | null)[]; faults?: string[]; untilEnough?: boolean
}): Promise<Drawings> {
  const { job: { scope, job }, signal } = asking
  const plans: Drawings = new Map()
  const without = new Set<number>()
  let answered = false
  let issues = faults
  for (let attempt = 0; attempt < PLAN_TRIES; attempt++) {
    const left = wanted.filter((scene) => !plans.has(scene) && !without.has(scene))
    if (!left.length) break
    const all = new Map([...made, ...plans])
    const messages = buildReelDrawMessages(story, scenes, left, [...taken, ...[...all.values()].map(({ subject }) => subject)], issues, people)
    const read = await insist(asking, 'rencana gambar AI', () => runLogged(scope.userId, 'content_slide', { purpose: 'reel_draw_plan', projectId: job.project_id },
      async () => readDrawings(await writerCompletion(messages, signal, undefined, 'low'), left, all, `${story.title} ${story.summary} ${story.article}`, untilEnough, named),
      { model: writerModel(), logOutput: (found) => ({ issues: found.issues, without: found.without.map((scene) => scene + 1), plans: [...found.plans].map(([scene, plan]) => ({ scene: scene + 1, ...plan })) }) }))
    if (!read) break
    answered = true
    issues = read.issues
    for (const [scene, plan] of read.plans) plans.set(scene, plan)
    for (const scene of read.without) without.add(scene)
  }
  if (!answered) {
    for (const scene of wanted) {
      const { voice, scene: idea } = scenes[scene]
      const plan = { subject: voice, kind: `scene ${scene}`, picture: idea || voice }
      if (!forgedIn(plan, named[scene]).length) plans.set(scene, { ...plan, ...framing(scene, {}, new Map([...made, ...plans])) })
    }
  }
  return plans
}
