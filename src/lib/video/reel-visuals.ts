import 'server-only'
import { randomUUID } from 'node:crypto'
import { copyFile, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { runLogged } from '../ai'
import type { BoostStory } from '../boost-script'
import { describeError } from '../errors'
import { generateImage, imageChannelsOpenIn, isRefusedPrompt } from '../nine-router'
import type { VideoDoc } from './doc'
import { focusPoint, wideFit } from './engine/server'
import { VideoError } from './error'
import { fetchHit, hitCredit } from './fetch-hit'
import { poster, probe, silentCopy } from './ffmpeg'
import type { JobContext } from './job-runner'
import { createVideoAsset, type NewVideoAsset } from './media'
import { FILM_SHARE, type JobStep, type ReelScene } from './options'
import { Patience } from './patience'
import { isDark, isDim, isNight, measurePicture, pictureFlaw } from './picture-flaw'
import { isTwin, lookOf, type PictureLook } from './picture-twin'
import { prepareFile } from './prepare'
import { hasQr } from './qr'
import { cardFor, changesIn } from './reel-card-check'
import type { ReelCard } from './reel-cards'
import { cardsMax, CLOSER_ZOOM, fillSpeed, type ReelVisual, type SceneVisuals } from './reel-doc'
import { reviewFaults, type Drawings } from './reel-drawings'
import { reelFrames } from './reel-frames'
import { cleanFilms, filmTopics, judgePictures, noPicks, planDrawings, reviewFrames, SHEET, type Asking, type ReelPick, type Shown, type Told } from './reel-judge'
import { videoLabels } from './reel-labels'
import { namesElsewhere, saysName, showsProduct, standsFor, tellsFact } from './reel-named'
import { drawingPrompt, FIT_MIN, type Drawing, type ReviewShot } from './reel-prompt'
import { PictureSearch, uprightPart, type Found, type Point } from './reel-search'
import type { ReelHit, TikTok } from './tiktok'
import { clipSpans } from './timeline'

/** The whole picture stage, waiting for busy services included. The reel is made in the background, so it may wait, but not for ever. */
const LIMIT_MS = 12 * 60_000
/** Until here new pictures are asked for; what is left is for looking at the finished frames. */
const ASK_MS = 9.5 * 60_000
/** On top of that, for the finished frames only: searching that ran late never lets a picture into the reel that nobody looked at. */
const LOOK_MS = 2.5 * 60_000
/** How long one round of searching may take before the reel goes on with what it has. */
const SEARCH_MS = 2 * 60_000
/** Between two rounds of asking services that were busy. */
const REST_MS = 15_000
/** Another script for the empty scenes needs a writer, a voice and one more look. */
const REVISE_MS = 2 * 60_000
/** How often a busy service is asked for one thing before the reel tries something else first. */
const ASKS = 4
const FILE_TRIES = 3
/** Brighter than this adds nothing to a picture that opens or closes the reel. */
const BRIGHT = 160
/** All drawings of one reel, those that replace a picture after the last look included. */
const DRAWN_MAX = 12
/** How often the finished frames are looked at. What the last look turns down becomes a card. */
const REVIEWS = 4
/** How often at most, when that card would be one too many and cancel the reel: its scene gets another picture instead. */
const REVIEWS_MAX = 6
/** A scene longer than this shows two pictures, when a second one fits. */
const TWO_PICTURES_MS = 5000
/** In a sad story a sentence with somebody's age is about the victim, and no stranger in a photo may be taken for them. */
const VICTIM = /\b\d{1,3}[ -](?:tahun|years? old|year-old)\b/i
/** The words under a news photo of somebody with the product in hand. */
const IN_HAND = /\b(?:menggenggam|memegang|menunjukkan|memperlihatkan|memamerkan|mencoba|hold(?:s|ing)?|show(?:s|ing))\b/i
const SHEET_MAX = 3 * SHEET.cells
const FILM_SHEET_MAX = 4 * SHEET.cells
/** Film for one scene is cut from the start of the file; a longer or heavier one isn't worth the wait. */
const FILM_MS = 20_000
const FILM_BYTES = 80 * 1024 * 1024
/** Above 1440p upright: no film we ask for is that big, and decoding it could take all memory. */
const FILM_PIXELS = 4_000_000
/** The middle of what a scene shows of a film: its cover is often another moment of it. */
const FILM_STILL_MS = 4400
/** A TikTok film may show once more, from here on: another moment of the same concert, past what its first scene took. */
const AGAIN_MS = 10_000

/** `main`: the photo above the article, which stands for the story; the others stand in its text. */
export interface NewsPhoto { bytes: Buffer; label: string; pageUrl: string; main: boolean; caption: string }
/** `again`: the candidate whose film this is another moment of. */
interface Candidate extends Shown { hit: ReelHit | null; focus?: Point; photo?: NewsPhoto; again?: number }

/** The script after its empty scenes were written again: `from` is the old number of an unchanged scene, null for a new one. */
export interface Revised { scenes: ReelScene[]; spansMs: number[]; from: (number | null)[] }
/** Asks for that, given the scenes without a picture and what the pictures nobody uses show; without `pictures` it only leaves those scenes out. null: the script stays. */
export type Revise = (bare: readonly number[], pictures: readonly string[] | null) => Promise<Revised | null>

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

/** Three cards in a row, or more than half of the reel, is a slide show. The scenes to give a picture, the most pressing first. */
export function crowdedCards(cards: readonly boolean[]): number[] {
  const between = cards.flatMap((card, scene) => (card && cards[scene - 1] && cards[scene + 1] ? [scene] : []))
  if (cards.filter(Boolean).length <= cardsMax(cards.length)) return between
  return [...new Set([...between, ...cards.flatMap((card, scene) => (card ? [scene] : []))])]
}

/**
 * Whether the reel may go out with these cards, null being a picture: half of it, or up to 60 per cent when nothing
 * better was found, as long as it opens with a picture and no two cards of one kind stand side by side.
 */
export function tolerable(cards: readonly (Pick<ReelCard, 'kind'> | null)[]): boolean {
  const count = cards.filter(Boolean).length
  if (cards.some((card, scene) => card && cards[scene - 1] && cards[scene + 1])) return false
  if (count <= cardsMax(cards.length)) return true
  return count <= Math.floor(cards.length * 3 / 5) && !cards[0] && cards.every((card, scene) => !card || card.kind !== cards[scene - 1]?.kind)
}

/** A file whose server was busy or silent is worth asking for again; one that is gone or refused isn't. */
const isBusyFile = (error: unknown) => error instanceof VideoError && error.code === 'source_failed' && !/HTTP 4(?!08|29)\d\d?/.test(error.message)

/**
 * What every scene shows. A picture belongs to one scene, shows what its sentence says, and is judged twice: found ones
 * from numbered sheets, then every one from the finished frames, words included. What fails is replaced, and in the end
 * by a card: never kept. A product the news names is only shown by the news photo or a photo of exactly that product. On
 * a story of grief nothing is drawn, and the news photo may come back once, as may the news photos of a single product. A busy service is waited for; a scene that
 * stays empty is written again once (`revise`). `assemble` lays the reel out for the frames. With `tiktok`, film comes first.
 */
export async function findReelVisuals(
  context: JobContext, story: BoostStory, script: Told, spans: readonly number[], photos: readonly NewsPhoto[],
  assemble: (visuals: SceneVisuals[]) => VideoDoc, onProgress: (fraction: number, step: JobStep) => void, language = 'id', revise?: Revise, tiktok: TikTok | null = null,
): Promise<SceneVisuals[]> {
  const { scope, dir, signal, job } = context
  const { sensitive, mayDraw } = script
  /** Numbers that changed are shown side by side, which only a card does. */
  const showsChange = ({ voice, picture }: ReelScene) => picture === 'kartu_teks' && changesIn(voice).length > 0
  /** On a story about one product every scene is about it, so no other one passes for it in the scenes that don't name it. */
  const productOnly = (lines: ReelScene[]) => (script.product
    ? lines.map((line): ReelScene => ({ ...line, picture: line.picture === 'gambar_ai' ? 'commons_foto' : line.picture, ...(!line.product && { product: script.product, queries: [script.product!, ...line.queries].slice(0, 3) }) })) : lines)
  /** Where film is to be had, a card stands only for what a card alone can show. */
  const settled = (lines: ReelScene[]) => (tiktok
    ? productOnly(lines).map((line): ReelScene => (line.picture === 'kartu_teks' && line.queries.length && !showsChange(line) ? { ...line, picture: 'commons_foto' } : line)) : productOnly(lines))
  let scenes = settled(script.scenes)
  let spansMs = [...spans]
  // A fraud is drawn without anybody in it.
  const people = !sensitive
  const labels = videoLabels(language)

  let done = 0
  const tell = (fraction: number, step: JobStep = 'visuals') => { done = Math.max(done, fraction); onProgress(done, step) }
  const start = Date.now()
  const patience = (until: number) => new Patience(until, signal, () => tell(done, 'visuals_waiting'))
  /** Each service its own, so that one that is down doesn't slow down the asking of another. */
  const sources = patience(start + ASK_MS)
  const painter = patience(start + ASK_MS)
  const judge = patience(start + LIMIT_MS)
  const askingFor = (ms: number, patient: Patience): Asking => ({ job: context, signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]), patience: patient })
  const asking = askingFor(LIMIT_MS, judge)
  const looking = askingFor(LIMIT_MS + LOOK_MS, patience(start + LIMIT_MS + LOOK_MS))

  let numbers = scenes.map(showsChange)
  let wish = [...numbers]
  // The script's other cards keep one place free for a scene that finds no picture.
  for (const [scene, { picture }] of scenes.entries()) {
    if (picture !== 'kartu_teks' || !scene || wish[scene] || wish.filter(Boolean).length >= cardsMax(scenes.length) - 1) continue
    const next = wish.with(scene, true)
    if (!crowdedCards(next).length) wish[scene] = true
  }
  const open = () => scenes.flatMap((_, scene) => (wish[scene] ? [] : [scene]))

  const search = new PictureSearch(signal, sources, !mayDraw, `${story.summary} ${story.article}`, tiktok)
  const { places } = search
  search.sift = (thumbs) => cleanFilms(askingFor(ASK_MS, sources), thumbs)
  if (tiktok) search.topics = new Map((await filmTopics(askingFor(ASK_MS, sources), story, scenes)).flatMap((topics, scene) => (topics.length ? [[scenes[scene].voice, topics]] : [])))
  const candidate = ({ hit, thumb, focus }: Found): Candidate => ({ title: hit.title, about: hit.about, kind: hit.kind, news: false, source: /^tiktok:[^:]+:/.test(hit.key), hit, thumb, focus })
  const shown: Candidate[] = [
    ...photos.map((photo): Candidate => ({ title: photo.main ? story.title : photo.caption || 'foto di dalam artikel', about: photo.caption, kind: 'image', news: true, hit: null, thumb: photo.bytes, photo })),
    ...(await search.candidates(scenes, (tiktok ? FILM_SHEET_MAX : SHEET_MAX) - photos.length, start + SEARCH_MS, (fraction) => tell(0.3 * fraction))).map(candidate),
  ]
  tell(0.35)
  const told = (lines: ReelScene[]): Told => ({ ...script, scenes: lines, film: !!tiktok })
  const judged = await judgePictures(asking, story, told(scenes), shown)
  let picks = judged ?? noPicks(scenes.length)
  // The caption is sure of what the first look only guesses at; the look at the finished frames still decides.
  for (const index of picks.rejected) if (script.product && IN_HAND.test(shown[index].photo?.caption ?? '') && showsProduct(shown[index].photo!.caption, script.product)) picks.rejected.delete(index)
  let unjudged = !judged
  tell(0.45)

  /** Per asset: where it came from, what it shows, and the still that stands for it in a frame. */
  const looks = new Map<string, { by: ReviewShot['by']; sees: string; about?: string; film: boolean; path: string; twin?: Promise<PictureLook | null> }>()
  const store = async (source: string, id: string, by: ReviewShot['by'], sees: string, asset: Omit<NewVideoAsset, 'kind' | 'file'>, wanted: 'image' | 'video', { whole = false, focus: chosen, about, still }: { whole?: boolean; focus?: Point; about?: string; still?: string } = {}): Promise<ReelVisual> => {
    const file = await prepareFile(scope.userId, id, source, dir, { wanted, cutMs: FILM_MS, signal })
    const seenAs = file.kind === 'image' ? source : still ?? `${source}-still.jpg`
    // The next film writes its poster over this one.
    if (file.kind !== 'image' && !still) await copyFile(join(dir, 'ready-poster.jpg'), seenAs)
    const focus = chosen ?? await focusPoint(seenAs).catch(() => ({ x: 0.5, y: 0.5 }))
    await createVideoAsset(scope, { ...asset, kind: file.kind, file }, id)
    looks.set(id, { by, sees, about, film: !!still, path: seenAs })
    const wide = whole && file.kind === 'image' ? await wideFit(source, focus).catch(() => undefined) : undefined
    return { assetId: id, kind: file.kind === 'video' ? 'video' : 'image', durationMs: file.duration_ms, whole, ...(wide && { wide }), focus, credit: asset.credit ?? '', sourceUrl: asset.sourceUrl ?? '' }
  }
  const refuseQr = async (path: string, kind: 'image' | 'video') => {
    if (await hasQr(path, kind, signal)) throw new Error('ada kode QR yang bisa dipindai')
  }
  /** The films that are here, by candidate. */
  const films = new Map<number, { assetId: string; path: string; durationMs: number }>()
  /** A TikTok film, without its sound: only what is seen of it was looked at, and the music in it is somebody's. */
  const film = async (hit: ReelHit, id: string, sees: string, index: number): Promise<ReelVisual> => {
    const [raw, path, still] = [`${id}-asli`, id, `${id}-still.jpg`].map((name) => join(dir, name))
    const { again } = shown[index]
    if (again !== undefined) await silentCopy(films.get(again)!.path, path, FILM_MS, FILM_BYTES, signal, AGAIN_MS)
    else try {
      await tiktok!.save(hit, raw)
      await silentCopy(raw, path, FILM_MS, FILM_BYTES, signal)
    } finally {
      await rm(raw, { force: true })
    }
    const { kind, durationMs, width, height } = await probe(path, signal)
    if (kind !== 'video' || width * height > FILM_PIXELS) throw new Error('bukan video')
    await refuseQr(path, 'video')
    await poster(path, still, Math.min(FILM_STILL_MS, Math.round(0.6 * durationMs)), signal)
    const flaw = await pictureFlaw(await readFile(still), { calm: sensitive, night: true })
    if (flaw) throw new Error(`video ${flaw}`)
    const visual = await store(path, id, 'found', sees, { origin: 'link', title: hit.title, license: hit.license, credit: hitCredit(hit, language), sourceUrl: hit.pageUrl }, 'video', { about: hit.title, still })
    films.set(index, { assetId: id, path, durationMs })
    return visual
  }
  const make = async (index: number): Promise<ReelVisual> => {
    const { hit, focus, photo, about, again } = shown[index]
    const sees = picks.sees.get(again ?? index) ?? ''
    const id = randomUUID()
    if (!hit) {
      const path = join(dir, id)
      await writeFile(path, photo!.bytes)
      return store(path, id, 'news', sees, { origin: 'boost', title: story.title, credit: photo!.label, sourceUrl: photo!.pageUrl }, 'image', { whole: true, about })
    }
    if (hit.provider === 'tiktok') return film(hit, id, sees, index)
    // A found picture is never from the event itself; on a fire or an accident it has to say so.
    const path = await fetchHit({ ...hit, provider: hit.provider }, dir, signal, id, hit.kind === 'video' ? FILM_BYTES : undefined)
    await refuseQr(path, hit.kind)
    return store(path, id, 'found', sees, { origin: hit.provider, title: hit.title, license: hit.license, credit: `${sensitive ? `${labels.illustrationEvent} ` : ''}${hitCredit(hit, language)}`, sourceUrl: hit.pageUrl }, hit.kind,
      { focus: hit.kind === 'image' ? await squared(path, focus ?? { x: 0.5, y: 0.5 }) : focus, about: [hit.title, about].filter(Boolean).join('. ') })
  }
  const attempt = <T>(made: Promise<T>, what: string, failed: (error: unknown) => void = () => {}): Promise<T | null> => made.catch((error: unknown) => {
    signal.throwIfAborted()
    if (error instanceof VideoError && error.code === 'storage') throw error
    console.error(`[video] ${what} gagal disiapkan, pakai pilihan lain:`, describeError(error))
    failed(error)
    return null
  })

  let visuals: ReelVisual[][] = scenes.map(() => [])
  const files = new Map<number, Promise<ReelVisual | null>>()
  /** Pictures that fit but whose server was busy, and how often it was asked. */
  const stalled = new Map<number, number>()
  const file = (index: number) => {
    const known = files.get(index) ?? attempt(make(index), 'satu gambar', (error) => { if (isBusyFile(error)) stalled.set(index, (stalled.get(index) ?? 0) + 1) })
      .then((visual) => { if (visual) stalled.delete(index); return visual })
    files.set(index, known)
    return known
  }
  const news = () => (photos[0]?.main && !picks.rejected.has(0) ? 0 : -1)
  const opener: ReelPick = { index: 0, fit: 0, general: false, shows: [] }
  /** What may come back: the main photo of a sad story, and the news photos of a story about one product, which often has no other. */
  const comesBack = (index: number) => (sensitive ? index === news() : !!script.product && !!shown[index].photo)
  /** One picture, one scene. What comes back does so once and not right away. */
  const unused = async (scene: number, index: number) => {
    if (!files.has(index)) return true
    if (!comesBack(index)) return false
    const id = (await files.get(index))?.assetId
    const at = visuals.flatMap((list, other) => (list.some(({ assetId }) => assetId === id) ? [other] : []))
    return at.length < 2 && at.every((other) => Math.abs(other - scene) > 1)
  }
  const lookAt = (id: string) => {
    const look = looks.get(id)!
    return look.twin ??= lookOf(look.path).catch((error: unknown) => {
      console.error('[video] gambar tidak bisa dibandingkan:', describeError(error))
      return null
    })
  }
  /** Whether the reel already shows this picture, from another address or cut another way. */
  const isShown = async (id: string) => {
    const mine = await lookAt(id)
    for (const { assetId } of visuals.flat()) {
      const other = assetId === id ? null : await lookAt(assetId)
      if (mine && other && isTwin(mine, other)) return true
    }
    return false
  }
  const evidence = (index: number) => `${shown[index].title} ${shown[index].about ?? ''}`
  const isFilm = (index: number) => shown[index].kind === 'video'
  const isAgain = (index: number) => Number(shown[index].again !== undefined)
  const isTikTok = (index: number) => shown[index].hit?.provider === 'tiktok'
  /** Whether the reel still needs film. The shots of a scene share its time. */
  const wantsFilm = () => !!tiktok && visuals.reduce((sum, list, scene) => sum + spansMs[scene] * list.filter(({ kind }) => kind === 'video').length / Math.max(1, list.length), 0)
    < FILM_SHARE * spansMs.reduce((sum, ms) => sum + ms, 0)
  const later = new Map<number, number>()
  /** Another moment of the films among these that show elsewhere, not right before or after. */
  const moments = (scene: number, from: readonly ReelPick[]): ReelPick[] => from.flatMap((pick) => {
    const first = films.get(pick.index)
    const at = visuals.flatMap((list, other) => (first && list.some(({ assetId }) => assetId === first.assetId) ? [other] : []))
    if (!first || isAgain(pick.index) || !at.length || at.some((other) => Math.abs(other - scene) < 2) || first.durationMs < AGAIN_MS + spansMs[scene]) return []
    if (!later.has(pick.index)) later.set(pick.index, shown.push({ ...shown[pick.index], again: pick.index }) - 1)
    return [{ ...pick, index: later.get(pick.index)! }]
  })
  /** What fits the scene, the best first; of two that fit as well, the one from the place of the news. Film goes first while the reel needs it. */
  const options = (scene: number) => [...picks.scenes[scene], ...(wantsFilm() ? moments(scene, picks.scenes[scene]) : [])].filter(({ general, index }) => !(scenes[scene].product && general)
    && (!script.product || !shown[index].hit || showsProduct(evidence(index), script.product)))
    .map((pick) => ({ pick, near: shown[pick.index].hit && saysName(evidence(pick.index), { names: [...places] }) ? 1 : 0 }))
    .sort((a, b) => (wantsFilm() ? Number(isFilm(b.pick.index)) - Number(isFilm(a.pick.index)) : 0) || isAgain(a.pick.index) - isAgain(b.pick.index) || b.pick.fit - a.pick.fit || b.near - a.near).map(({ pick }) => pick)
  /** The opening and the closing picture are what a viewer stays for and remembers: bright ones first, a dark one never. */
  const isEnd = (scene: number) => !sensitive && (scene === 0 || scene === scenes.length - 1)
  const lights = new Map<number, number>()
  const brightest = async (from: readonly ReelPick[]) => {
    for (const { index } of from) if (!lights.has(index)) lights.set(index, (await measurePicture(shown[index].thumb)).light)
    const worth = ({ index, fit }: ReelPick) => fit + Math.min(lights.get(index)!, BRIGHT) / 50
    return from.filter(({ index }) => !isDark(lights.get(index)!, { night: isTikTok(index) || isDim(evidence(index)), end: !!shown[index].hit })).sort((a, b) => (wantsFilm() ? Number(isFilm(b.index)) - Number(isFilm(a.index)) : 0) || worth(b) - worth(a))
  }
  /** Shows the best of these in the scene; false when none can be fetched or is long enough. */
  const place = async (scene: number, from: readonly ReelPick[], ms: number): Promise<boolean> => {
    if (scene && sensitive && VICTIM.test(`${scenes[scene].voice} ${scenes[scene].onScreen}`)) return false
    for (const { index, general } of isEnd(scene) ? await brightest(from) : from) {
      if (!await unused(scene, index)) continue
      const visual = await file(index)
      if (!visual || (visual.kind === 'video' && fillSpeed(visual.durationMs, ms + 500) === null)) continue
      if (await isShown(visual.assetId)) {
        console.warn(`[video] adegan ${scene + 1}: gambar ${index + 1} kembar dengan yang sudah dipakai, dilewati`)
        continue
      }
      const { onScreen } = scenes[scene]
      const named = picks.named[scene]
      const untitled = sensitive && shown[index].hit !== null
        && (namesElsewhere(onScreen, evidence(index), places) || (named?.kind === 'tempat' && standsFor(named, evidence(index), onScreen) === 'no'))
      visuals[scene].push({ ...visual, ...(untitled ? { untitled } : {}), ...(general && !sensitive && shown[index].hit ? { credit: `${labels.illustration} ${visual.credit}` } : {}) })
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
  /**
   * Film of the event or its crowd that is left when every scene took its own, then another moment of one that shows. It
   * stands there as an illustration, and the look at the finished frames decides.
   */
  const spareFilm = (scene: number) => {
    if (scenes[scene].product || picks.things[scene]) return []
    const crowd = [...new Map(picks.scenes.flat().filter(({ index, general }) => general && isTikTok(index)).map((pick) => [pick.index, pick])).values()]
      .filter(({ index }) => standsFor(picks.named[scene], evidence(index), scenes[scene].onScreen) !== 'no').sort((a, b) => b.fit - a.fit)
    return [...crowd, ...moments(scene, crowd)].filter(({ index }) => !files.has(index))
  }
  /** The scene with the least choice first; a story of grief may open with its photo and show it once more. */
  const fillAll = async (wanted: readonly number[]) => {
    for (const scene of [...wanted].sort((a, b) => picks.scenes[a].length - picks.scenes[b].length)) {
      if (!visuals[scene].length) await fill(scene)
      await context.check()
    }
    for (const scene of wanted) if (!visuals[scene].length && wantsFilm()) await place(scene, spareFilm(scene), spansMs[scene])
  }
  await fillAll(open())
  if (!wish[0] && !visuals[0].length && news() >= 0) await place(0, [opener], spansMs[0])
  for (const scene of open()) {
    if (visuals[scene].length !== 1 || spansMs[scene] <= TWO_PICTURES_MS || picks.things[scene]) continue
    // Next to a film only another film: a photo would take half of its time.
    await place(scene, options(scene).filter(({ index }) => !tiktok || visuals[scene][0].kind === 'image' || isFilm(index)), spansMs[scene] / 2)
    await context.check()
  }
  tell(0.6)

  /** Per scene, what its picture by AI shows. */
  let made: Drawings = new Map()
  let drawings = 0
  /** No channel answered, however long it was waited for. A later round tries again. */
  let aiDown = false
  /** One picture by AI, from any channel that has quota; null when this prompt is refused or no channel answers. */
  const paint = async (prompt: string): Promise<string | null> => {
    for (let ask = 1; ; ask++) {
      try {
        const image = await runLogged(scope.userId, 'content_slide', { purpose: 'reel_image', projectId: job.project_id, prompt },
          () => generateImage({ prompt, size: '1088x1920', images: [], group: job.project_id ?? undefined, everyChannel: true }, undefined, AbortSignal.any([signal, AbortSignal.timeout(painter.leftMs)])), { logOutput: () => null })
        painter.answered()
        return image
      } catch (error) {
        signal.throwIfAborted()
        console.error('[video] gambar AI gagal:', describeError(error))
        if (isRefusedPrompt(error)) return null
        if (!await painter.sit(painter.refused(await imageChannelsOpenIn())) || ask >= ASKS) aiDown = true
        if (aiDown) return null
      }
    }
  }
  /** A picture by AI, asked for once more when it comes out empty, dark, blurred or like another one. */
  const drawn = async (scene: number, plan: Drawing): Promise<boolean> => {
    const prompt = drawingPrompt(plan, [...made.values()].map(({ subject }) => subject), people)
    for (let turn = 0; turn < 2 && !aiDown && !painter.over && drawings < DRAWN_MAX; turn++) {
      const b64 = await paint(prompt)
      if (!b64) continue
      drawings++
      const id = randomUUID()
      const path = join(dir, id)
      const visual = await attempt((async () => {
        const bytes = Buffer.from(b64, 'base64')
        await writeFile(path, bytes)
        const flaw = await pictureFlaw(bytes, { night: isNight(`${plan.subject} ${plan.picture}`), end: isEnd(scene) })
        if (flaw) throw new Error(`gambar ${flaw}`)
        await refuseQr(path, 'image')
        return store(path, id, 'ai', plan.subject, { origin: 'ai', title: plan.subject, credit: labels.illustrationAi }, 'image')
      })(), 'gambar AI')
      if (!visual || await isShown(id)) continue
      made.set(scene, plan)
      visuals[scene] = [visual]
      return true
    }
    return false
  }
  const seen = () => visuals.flat().flatMap(({ assetId }) => looks.get(assetId)?.sees || [])
  const crowd = () => crowdedCards(visuals.map((list) => !list.length))
  /** Neither a product nor a real work is ever drawn: a made-up one would pass for it. */
  const drawable = (scene: number) => !scenes[scene].product && picks.named[scene]?.kind !== 'karya'
  /** Draws these scenes; those the director or the image channels leave empty stay so. `cardsFull`: only until the cards fit. */
  const drawAll = async (listed: readonly number[], faults: string[] = [], cardsFull = false, onEach: (fraction: number) => void = () => {}) => {
    const wanted = listed.filter((scene) => !visuals[scene].length && drawable(scene))
    if (!mayDraw || !wanted.length || aiDown || painter.over || drawings >= DRAWN_MAX) return
    const plans = await planDrawings(asking, story, scenes, wanted, { made, taken: seen(), people, named: picks.named, faults, cardsFull })
    for (const [at, scene] of wanted.entries()) {
      const plan = !cardsFull || crowd().includes(scene) ? plans.get(scene) : undefined
      if (plan) await drawn(scene, plan)
      onEach((at + 1) / wanted.length)
      await context.check()
    }
  }
  const empty = () => open().filter((scene) => !visuals[scene].length)
  await drawAll(empty(), [], false, (fraction) => tell(0.6 + 0.15 * fraction))

  /** What the empty scenes are looked for with, those the script wanted drawn or on a card too. */
  const sought = (): ReelScene[] => {
    const anything = [...new Set(scenes.flatMap(({ queries }) => queries.slice(0, 1)))]
    return empty().map((scene) => ({ ...scenes[scene], picture: 'commons_foto', queries: scenes[scene].queries.length ? scenes[scene].queries : anything }))
  }
  /** Another look for the empty scenes, now also for those the script wanted drawn, with what was too busy to answer before. */
  const lookAgain = async () => {
    for (const [index, tries] of stalled) if (tries < FILE_TRIES) files.delete(index)
    const bare = empty()
    const wanted = sought()
    const known = new Set(shown.flatMap(({ hit }) => hit?.key ?? []))
    const more = (await search.candidates(wanted, (tiktok ? 2 : 1) * SHEET.cells, Date.now() + SEARCH_MS, undefined, known)).map(candidate)
    // Nobody could look at the first ones: now all of them.
    const from = unjudged ? 0 : shown.length
    const asked = unjudged ? [...shown, ...more] : more
    const again = asked.length ? await judgePictures(asking, story, told(wanted), asked) : null
    if (again) {
      shown.splice(from, Infinity, ...asked)
      unjudged = false
      for (const index of again.rejected) picks.rejected.add(index + from)
      for (const [index, sees] of again.sees) picks.sees.set(index + from, sees)
      for (const [at, scene] of bare.entries()) {
        const fresh = again.scenes[at].map((pick) => ({ ...pick, index: pick.index + from }))
        // What fitted before stays a choice, unless its things are counted another way now.
        if (fresh.length) picks.scenes[scene] = [...fresh, ...(again.things[at] || picks.things[scene] ? [] : picks.scenes[scene])]
        if (fresh.length) picks.things[scene] = again.things[at]
        picks.named[scene] ??= again.named[at]
      }
    }
    await fillAll(bare)
    // On a product only where the cards crowd: the middle of a row of them first.
    const tried = new Set<number>()
    const bald = () => (sensitive ? empty() : crowd().filter((scene) => empty().includes(scene))).find((scene) => !tried.has(scene))
    for (let scene = bald(); scene !== undefined; scene = bald()) {
      tried.add(scene)
      const back = photos.flatMap((_, index) => (comesBack(index) && !picks.rejected.has(index) ? [{ ...opener, index }] : []))
      // One not shown yet goes before one that comes back.
      await place(scene, back.sort((a, b) => Number(files.has(a.index)) - Number(files.has(b.index))), spansMs[scene])
    }
  }
  const fileWaits = () => [...stalled.values()].some((tries) => tries < FILE_TRIES)
  /** Something that never got an answer may still bring a picture. */
  const waits = () => search.isStuck(sought()) || fileWaits() || unjudged || aiDown
  /** Leaves the busy services alone for a while; false when there is no time left for it. */
  const rested = async () => {
    const elsewhere = search.isStuck(sought()) || fileWaits() || unjudged
    return sources.sit(Math.max(REST_MS, elsewhere ? 0 : await imageChannelsOpenIn()))
  }
  /** Looks again while there are too many cards: at once when `fresh`, else only for what a busy service still owes, after a rest. */
  const hunt = async (fresh = false) => {
    for (let round = fresh ? 1 : 2; crowd().length && (round === 1 || (waits() && await rested())); round++) {
      await lookAgain()
      if (round > 1) aiDown = false
      if (round > 1) await drawAll(empty())
    }
  }
  await hunt(true)
  tell(0.78)

  /** Per scene, how often a look took its picture away. */
  let misses = scenes.map(() => 0)
  /** A sentence went whose keywords the search never answered: it can't be asked for any more, but it may be why pictures are missing. */
  let unanswered = false
  /** Puts another script in place, with the pictures of the scenes that stayed. */
  const rearrange = (next: Revised) => {
    const moved = <T>(list: readonly T[], otherwise: () => T) => next.from.map((old) => (old === null ? otherwise() : list[old]))
    unanswered ||= search.isStuck(sought())
    scenes = settled(next.scenes)
    spansMs = next.spansMs
    wish = moved(wish, () => false).map((one, scene) => one || showsChange(scenes[scene]))
    numbers = scenes.map(showsChange)
    visuals = moved(visuals, () => [])
    misses = moved(misses, () => 0)
    picks = { ...picks, scenes: moved(picks.scenes, () => []), things: moved(picks.things, () => 0), places: moved(picks.places, () => ''), named: moved(picks.named, () => null) }
    made = new Map(next.from.flatMap((old, scene) => (old !== null && made.has(old) ? [[scene, made.get(old)!] as const] : [])))
  }
  let revised = false
  /** The scenes that found nothing are written again, once, around the pictures that are left, and get theirs. */
  const adjust = async () => {
    if (revised || !revise || judge.leftMs < REVISE_MS) return
    revised = true
    const bare = scenes.flatMap((_, scene) => (visuals[scene].length || numbers[scene] ? [] : [scene]))
    const spare = shown.flatMap((_, index) => (files.has(index) || picks.rejected.has(index) || !picks.sees.get(index) ? [] : [index]))
    if (!bare.length) return
    tell(done, 'rewriting')
    const next = await revise(bare, spare.map((index) => [picks.sees.get(index), shown[index].about || shown[index].title].filter(Boolean).join(' / ')))
    if (!next) return
    rearrange(next)
    const fresh = next.from.flatMap((old, scene) => (old === null && !wish[scene] ? [scene] : []))
    const again = fresh.length ? await judgePictures(asking, story, told(fresh.map((scene) => scenes[scene])), spare.map((index) => shown[index])) : null
    for (const [at, scene] of fresh.entries()) {
      if (!again) break
      picks.scenes[scene] = again.scenes[at].map((pick) => ({ ...pick, index: spare[pick.index] }))
      picks.things[scene] = again.things[at]
      picks.named[scene] = again.named[at]
    }
    await fillAll(fresh)
    await drawAll(fresh)
    // The new sentences have keywords of their own.
    if (!sources.over) await hunt(true)
  }
  if (crowd().length) await adjust()
  tell(0.8)

  /** Titles that tell nothing: the picture stands without one. */
  const idle = new Set<string>()
  /** The reel as it stands: a scene without a picture is a card, of another kind than its neighbours. */
  const standing = (left = scenes.map((_, scene) => scene)): SceneVisuals[] => {
    const [lines, shots] = [left.map((scene) => scenes[scene]), left.map((scene) => visuals[scene].map((shot) => (idle.has(scenes[scene].onScreen) ? { ...shot, untitled: true } : shot)))]
    const cards: (ReelCard | null)[] = []
    for (const [scene, line] of lines.entries()) cards.push(shots[scene].length ? null : cardFor(line, [cards[scene - 1], shots[scene + 1]?.length ? null : lines[scene + 1]?.card]))
    return cards.map((card, scene) => ({ card, shots: shots[scene] }))
  }
  const fits = (reel: readonly SceneVisuals[]) => tolerable(reel.map(({ card }) => card))
  /** Rather than no reel at all: without one or two middle scenes that found no picture, those with a number last. */
  const shorten = async () => {
    const bare = scenes.flatMap((_, scene) => (scene && scene < scenes.length - 1 && !visuals[scene].length && !numbers[scene] ? [scene] : []))
      .sort((a, b) => Number(/\d/.test(scenes[a].voice)) - Number(/\d/.test(scenes[b].voice)) || b - a)
    const pairs = bare.flatMap((one, at) => bare.slice(at + 1).map((other) => [one, other]))
    for (const out of [...bare.map((one) => [one]), ...pairs]) {
      if (!fits(standing(scenes.flatMap((_, scene) => (out.includes(scene) ? [] : [scene]))))) continue
      const next = await revise?.(out, null)
      if (next) return rearrange(next)
    }
  }
  /**
   * Pictures that fitted their sentence in an earlier look. One point less later doesn't undo that: the model's marks wander
   * that much, and further for a film, of which it sees one frame. A flaw found later still takes either away.
   */
  const passed = new Set<string>()
  for (let round = 1; round <= REVIEWS_MAX; round++) {
    const last = round >= REVIEWS || sources.over
    const starts = spansMs.map((_, scene) => spansMs.slice(0, scene).reduce((sum, ms) => sum + ms, 0))
    const shots = scenes.flatMap((_, scene) => visuals[scene].map(({ assetId }) => ({ scene, assetId, by: looks.get(assetId)!.by, about: looks.get(assetId)!.about, film: looks.get(assetId)!.film })))
    const doc = assemble(standing())
    const clips = clipSpans(doc).map(({ startMs, endMs }, index) => ({ startMs, endMs, media: doc.clips[index].media }))
    const moments = shots.map(({ scene, assetId }) => {
      const clip = clips.find(({ media, startMs }) => media.kind !== 'color' && media.assetId === assetId && startMs >= starts[scene] - 500)!
      return Math.round(clip.startMs + 0.6 * (clip.endMs - clip.startMs))
    })
    const frames = shots.length ? await reelFrames(doc, new Map([...looks].map(([id, { path }]) => [id, path])), moments) : []
    const reviews = (shots.length ? await reviewFrames(looking, story, scenes.map((scene, index) => (idle.has(scene.onScreen) || visuals[index].some(({ untitled }) => untitled) ? { ...scene, onScreen: '' } : scene)), shots, frames, sensitive) : [])
      .map((review, index) => review && (review.fit < FIT_MIN && (review.fit === FIT_MIN - 1 || shots[index].film) && passed.has(shots[index].assetId) ? { ...review, fit: FIT_MIN } : review))
    await context.check()
    const nobody = reviews.every((review) => !review)
    const faults = reviewFaults(reviews, shots)
    // One the answer skipped is looked at again before it goes.
    if (!last && !nobody) for (const index of faults.keys()) if (!reviews[index]) faults.delete(index)
    const skipped = reviews.some((review) => !review)
    for (const [index, review] of reviews.entries()) if (review && !faults.has(index)) passed.add(shots[index].assetId)
    for (const [index, review] of reviews.entries()) {
      if (!review) continue
      const { scene, assetId } = shots[index]
      const look = looks.get(assetId)!
      look.sees = review.sees
      if (review.idle && scene && scenes[scene].onScreen && !tellsFact(scenes[scene].onScreen, `${story.title}. ${story.summary} ${story.article}`)) idle.add(scenes[scene].onScreen)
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
    tell(0.8 + 0.2 * round / REVIEWS_MAX)
    // Past the usual rounds only for a reel that would be cancelled over what this one took away. What comes in is always looked at.
    if (nobody || round === REVIEWS_MAX || judge.over || (last && !crowd().length)) break
    const before = new Set(visuals.flat().map(({ assetId }) => assetId))
    const left = [...gone].filter((scene) => !visuals[scene].length).sort((a, b) => a - b)
    for (const scene of left) misses[scene]++
    // Film that is still left goes before a drawing or a card.
    await fillAll(left)
    // A sentence no picture suited twice is written again, if the reel needs one there, before more are drawn for it.
    const hard = revised || !revise ? [] : left.filter((scene) => !visuals[scene].length && misses[scene] >= 2)
    await drawAll(left.filter((scene) => !hard.includes(scene)), why)
    if (hard.length && crowd().length) await adjust()
    // Too many cards: those that could have been a picture are planned after all, and drawn until it is enough.
    const soft = crowd().filter((scene) => !numbers[scene])
    if (soft.length) await drawAll(soft, revised ? [] : why, true)
    // What the look took away may be waiting at a service that was too busy before.
    await hunt()
    if (crowd().length) await adjust()
    await context.check()
    if (visuals.flat().every(({ assetId }) => before.has(assetId)) && !skipped) break
  }
  tell(1)
  if (!fits(standing())) await shorten()
  const reel = standing()
  if (fits(reel)) return reel
  // Without enough pictures it would be a reel of cards: better none, and the credits back. Never the story's fault when nobody answered.
  const down = [(unanswered || search.isStuck(sought())) && 'pencarian', stalled.size && 'berkas gambar', mayDraw && painter.failing && 'gambar AI', (judge.failing || looking.patience.failing) && 'pemeriksaan'].filter(Boolean)
  throw new VideoError(down.length ? 'pictures_busy' : 'no_pictures', `${reel.filter(({ card }) => card).length} kartu dari ${scenes.length} adegan${down.length ? `, tidak menjawab: ${down.join(', ')}` : ''}`)
}
