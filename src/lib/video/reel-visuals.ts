import 'server-only'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { AiOutputError, readJson, runLogged, snippetOf } from '../ai'
import { writerModel } from '../app-settings'
import type { BoostStory } from '../boost-script'
import { contactSheet, downloadThumb } from '../boost-visual'
import { writerCompletion } from '../content-ai'
import { describeError } from '../errors'
import { generateImage } from '../nine-router'
import { boostIllustrationPrompt } from '../template-job-options'
import { focusPoint } from './engine/server'
import { VideoError } from './error'
import { fetchHit, hitCredit } from './fetch-hit'
import type { JobContext } from './job-runner'
import { createVideoAsset, type NewVideoAsset } from './media'
import { searchMedia } from './media-search'
import type { MediaHit, ReelScene } from './options'
import { prepareFile } from './prepare'
import { cardScenes, fillSpeed, nextFill, type ReelVisual, type SceneVisuals } from './reel-doc'
import { buildReelPickMessages, type PickCandidate } from './reel-prompt'
import type { ReelScript } from './reel-script'

/** A news reel shows real things: pictures by AI only fill in, and never on a sensitive story. */
const AI_IMAGES_MAX = 4
const SHEET_MAX = 24
const PER_SCENE = 4
const DOWNLOADS = 6
/** A slow Commons leaves the later scenes to the next choice instead of holding up the reel. */
const SEARCH_MS = 75_000
/** Film for one scene is cut from the start of the file; a longer or heavier one isn't worth the wait. */
const FILM_MS = 20_000
const FILM_BYTES = 80 * 1024 * 1024

export interface NewsPhoto { bytes: Buffer; label: string; pageUrl: string }
interface Candidate extends PickCandidate { hit: MediaHit | null; thumb: Buffer }

export interface ReelPicks {
  /** Per scene, best first. */
  scenes: number[][]
  /** The same kind of place or thing, though not the very one: an empty scene may show it as an illustration. */
  general: number[]
}

/** The numbers it named (0-based). A number serves one place only. */
export function parseReelPicks(content: string, scenes: number, count: number): ReelPicks {
  const answer = readJson(content)
  const listed: unknown[] = Array.isArray(answer?.adegan) ? answer.adegan : []
  if (!answer) throw new AiOutputError(snippetOf(content))
  const taken = new Set<number>()
  const read = (row: unknown, max: number) => (Array.isArray(row) ? row : []).map(Number).filter((value) => {
    if (!Number.isInteger(value) || value < 1 || value > count || taken.has(value)) return false
    taken.add(value)
    return true
  }).slice(0, max).map((value) => value - 1)
  return { scenes: Array.from({ length: scenes }, (_, scene) => read(listed[scene], 3)), general: read(answer.umum, scenes) }
}

/** Free videos and photos for every scene, a scene's own searches in turn. A source that is down leaves scenes to the next choice. */
async function findCandidates(
  scenes: readonly ReelScene[], room: number, signal: AbortSignal, onProgress: (fraction: number) => void,
): Promise<{ hit: MediaHit; thumb: Buffer }[]> {
  const seen = new Set<string>()
  const answers = new Map<string, MediaHit[]>()
  const search = async (query: string, kind: 'image' | 'video') => {
    const key = `${kind}:${query.toLowerCase()}`
    const known = answers.get(key)
    if (known) return known
    if (Date.now() > until) return []
    const found = await searchMedia(query, kind, 6, signal).catch((error: unknown) => {
      signal.throwIfAborted()
      if (error instanceof VideoError) return []
      throw error
    })
    answers.set(key, found)
    return found
  }
  const until = Date.now() + SEARCH_MS
  const perScene: MediaHit[][] = []
  // One after another: Commons throttles parallel searches.
  for (const scene of scenes) {
    const mine: MediaHit[] = []
    const take = (hits: readonly MediaHit[], max: number) => {
      for (const hit of hits) {
        if (mine.length >= PER_SCENE + 1 || max <= 0) return
        if (seen.has(hit.key)) continue
        seen.add(hit.key); mine.push(hit); max--
      }
    }
    // A card and an AI picture are the script's own choice: nothing to look for.
    const queries = scene.picture === 'kartu_teks' || scene.picture === 'gambar_ai' ? [] : scene.queries
    for (const query of queries) take(await search(query, 'video'), 2)
    for (const query of queries) take(await search(query, 'image'), 3)
    perScene.push(mine)
    onProgress(perScene.length / scenes.length)
  }
  const wanted = Array.from({ length: PER_SCENE + 1 }, (_, rank) => perScene.flatMap((list) => list[rank] ?? [])).flat().slice(0, room)
  const shown: { hit: MediaHit; thumb: Buffer }[] = []
  for (let next = 0; next < wanted.length; next += DOWNLOADS) {
    signal.throwIfAborted()
    shown.push(...(await Promise.all(wanted.slice(next, next + DOWNLOADS).map((hit) =>
      downloadThumb(hit.thumbUrl).then((thumb) => [{ hit, thumb }], () => [])))).flat())
  }
  return shown
}

/**
 * What every scene shows, in the owner's order of trust: the story's own photo, free video and photos of it, then of
 * the same kind of thing (credited as an illustration), a few AI pictures, and pictures of the reel once more, cropped another way. Text cards only where the script wants one. One
 * picture that fails never costs the reel.
 */
export async function findReelVisuals(
  context: JobContext, story: BoostStory, { scenes, sensitive }: Pick<ReelScript, 'scenes' | 'sensitive'>, spansMs: readonly number[], photo: NewsPhoto | null,
  onProgress: (fraction: number) => void,
): Promise<SceneVisuals[]> {
  const { scope, dir, signal, job } = context
  const found = await findCandidates(scenes, SHEET_MAX - (photo ? 1 : 0), signal, (fraction) => onProgress(0.3 * fraction))
  const shown: Candidate[] = [
    ...(photo ? [{ title: story.title, kind: 'image' as const, news: true, hit: null, thumb: photo.bytes }] : []),
    ...found.map(({ hit, thumb }) => ({ title: hit.title, kind: hit.kind, news: false, hit, thumb })),
  ]
  onProgress(0.35)
  const none = (): ReelPicks => ({ scenes: scenes.map(() => []), general: [] })
  let picks = none()
  if (shown.length) {
    const sheet = await contactSheet(shown.map((item) => item.thumb))
    picks = await runLogged(scope.userId, 'content_slide', { purpose: 'reel_visual', projectId: job.project_id }, async () =>
      parseReelPicks(await writerCompletion(buildReelPickMessages(story, scenes, shown, sheet), signal, undefined, 'low'), scenes.length, shown.length),
    { model: writerModel(), logOutput: () => null }).catch((error: unknown) => {
      signal.throwIfAborted()
      // Unchecked pictures could show the wrong thing, so then the AI pictures and cards carry the reel.
      console.error('[video] pemilihan gambar gagal:', describeError(error))
      return none()
    })
  }
  onProgress(0.45)

  const store = async (source: string, id: string, asset: Omit<NewVideoAsset, 'kind' | 'file'>, wanted: 'image' | 'video', whole = false): Promise<ReelVisual> => {
    const file = await prepareFile(scope.userId, id, source, dir, { wanted, cutMs: FILM_MS, signal })
    const focus = await focusPoint(file.kind === 'image' ? source : join(dir, 'ready-poster.jpg')).catch(() => ({ x: 0.5, y: 0.5 }))
    await createVideoAsset(scope, { ...asset, kind: file.kind, file }, id)
    return { assetId: id, kind: file.kind === 'video' ? 'video' : 'image', durationMs: file.duration_ms, whole, focus, credit: asset.credit ?? '', sourceUrl: asset.sourceUrl ?? '' }
  }
  const make = async (candidate: Candidate, general = false): Promise<ReelVisual> => {
    const id = randomUUID()
    if (!candidate.hit) {
      const path = join(dir, id)
      await writeFile(path, photo!.bytes)
      return store(path, id, { origin: 'boost', title: story.title, credit: photo!.label, sourceUrl: photo!.pageUrl }, 'image', true)
    }
    const { hit } = candidate
    // A found picture is never from the event itself; on a fire or an accident it has to say so.
    const path = await fetchHit(hit, dir, signal, id, hit.kind === 'video' ? FILM_BYTES : undefined)
    return store(path, id, { origin: hit.provider, title: hit.title, license: hit.license, credit: `${general || sensitive ? 'Ilustrasi. ' : ''}${hitCredit(hit)}`, sourceUrl: hit.pageUrl }, hit.kind)
  }

  const attempt = (made: Promise<ReelVisual>, what: string): Promise<ReelVisual | null> => made.catch((error: unknown) => {
    signal.throwIfAborted()
    if (error instanceof VideoError && error.code === 'storage') throw error
    console.error(`[video] ${what} gagal disiapkan, pakai pilihan lain:`, describeError(error))
    return null
  })
  const draw = ({ onScreen, voice, scene: idea }: ReelScene): Promise<ReelVisual> => {
    const prompt = boostIllustrationPrompt(story.title, { title: onScreen, body: voice }, { scene: idea, shape: 'tall' })
    return runLogged(scope.userId, 'content_slide', { purpose: 'reel_image', projectId: job.project_id, prompt },
      () => generateImage({ prompt, size: '1088x1920', images: [], group: job.project_id ?? undefined }, undefined, signal), { logOutput: () => null })
      .then(async (b64) => {
        const id = randomUUID()
        const path = join(dir, id)
        await writeFile(path, Buffer.from(b64, 'base64'))
        return store(path, id, { origin: 'ai', title: onScreen || story.title, credit: 'Ilustrasi AI' }, 'image')
      })
  }

  const cards = cardScenes(scenes, sensitive)
  const visuals: ReelVisual[][] = scenes.map(() => [])
  let photoId: string | null = null
  // First what was found, for every scene, so an empty one knows both its neighbours.
  for (const [scene, span] of spansMs.entries()) {
    const mine = visuals[scene]
    const wanted = span > 5200 ? 2 : 1
    for (const index of cards[scene] ? [] : picks.scenes[scene]) {
      if (mine.length >= wanted) break
      const made = await attempt(make(shown[index]), 'satu gambar')
      if (made && !shown[index].hit) photoId = made.assetId
      if (made && (made.kind === 'image' || fillSpeed(made.durationMs, span / wanted + 500) !== null)) mine.push(made)
    }
    // One film that only fills half of a long scene would run out: it needs its own length then.
    if (mine.length === 1 && mine[0].kind === 'video' && fillSpeed(mine[0].durationMs, span + 500) === null) mine.pop()
    onProgress(0.45 + 0.3 * (scene + 1) / scenes.length)
    await context.check()
  }

  let drawn = 0
  // The scenes the script wants drawn keep their share.
  const empty = scenes.flatMap((_, scene) => (cards[scene] || visuals[scene].length ? [] : [scene]))
  let promised = sensitive ? 0 : Math.min(AI_IMAGES_MAX, empty.filter((scene) => scenes[scene].picture === 'gambar_ai').length)
  // The story's own photo, when no scene took it: the first empty one shows it.
  if (photo && photoId === null && empty.length) {
    const first = empty.find((scene) => scenes[scene].picture !== 'gambar_ai') ?? empty[0]
    const made = await attempt(make(shown[0]), 'foto berita')
    if (made) {
      photoId = made.assetId
      visuals[first].push(made)
    }
  }
  const general = picks.general.map((index) => shown[index]).filter((candidate) => candidate.hit)
  for (const [done, scene] of empty.entries()) {
    const wish = scenes[scene].picture === 'gambar_ai'
    if (wish && promised) promised--
    while (!wish && !visuals[scene].length && general.length) {
      const made = await attempt(make(general.shift()!, true), 'satu gambar umum')
      if (made && (made.kind === 'image' || fillSpeed(made.durationMs, spansMs[scene] + 500) !== null)) visuals[scene].push(made)
    }
    let failed = false
    while (!visuals[scene].length) {
      const next = nextFill(visuals, scene, spansMs[scene] + 500, { photoId, drawFirst: wish, mayDraw: !sensitive && !failed && drawn + promised < AI_IMAGES_MAX })
      if (next === null) break
      if (next !== 'draw') visuals[scene].push(next)
      else {
        drawn++
        const made = await attempt(draw(scenes[scene]), 'gambar AI')
        if (made) visuals[scene].push(made)
        else failed = true
      }
    }
    onProgress(0.75 + 0.25 * (done + 1) / empty.length)
    await context.check()
  }
  // A scene still empty means the reel has no picture at all: then its words stand on a moving gradient.
  return scenes.map((_, scene): SceneVisuals => {
    if (!cards[scene]) return { card: !visuals[scene].length, shots: visuals[scene] }
    const behind = nextFill(visuals, scene, spansMs[scene] + 500, { photoId: null, drawFirst: false, mayDraw: false })
    return { card: true, shots: behind && behind !== 'draw' ? [behind] : [] }
  })
}
