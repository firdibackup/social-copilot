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
import { fillSpeed, type ReelVisual } from './reel-doc'
import { buildReelPickMessages, type PickCandidate } from './reel-prompt'
import type { ReelScript } from './reel-script'

/** Two pictures by AI at most (owner, 27 Dec 2026): a news reel shows real things. */
const AI_IMAGES_MAX = 2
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

/** Per scene, the numbers it named, best first (0-based). A number serves one scene only. */
export function parseReelPicks(content: string, scenes: number, count: number): number[][] {
  const answer = readJson(content)
  const listed: unknown[] = Array.isArray(answer?.adegan) ? answer.adegan : []
  if (!answer) throw new AiOutputError(snippetOf(content))
  const taken = new Set<number>()
  return Array.from({ length: scenes }, (_, scene) => {
    const row: unknown[] = Array.isArray(listed[scene]) ? listed[scene] : []
    return row.map(Number).filter((value) => {
      if (!Number.isInteger(value) || value < 1 || value > count || taken.has(value)) return false
      taken.add(value)
      return true
    }).slice(0, 3).map((value) => value - 1)
  })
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
 * What every scene shows, in the owner's order of trust: the story's own photo, free video and photos, at most two AI
 * pictures, and nothing (a colour card) when none fits. One picture that fails never costs the reel.
 */
export async function findReelVisuals(
  context: JobContext, story: BoostStory, { scenes, sensitive }: Pick<ReelScript, 'scenes' | 'sensitive'>, spansMs: readonly number[], photo: NewsPhoto | null,
  onProgress: (fraction: number) => void,
): Promise<ReelVisual[][]> {
  const { scope, dir, signal, job } = context
  const found = await findCandidates(scenes, SHEET_MAX - (photo ? 1 : 0), signal, (fraction) => onProgress(0.3 * fraction))
  const shown: Candidate[] = [
    ...(photo ? [{ title: story.title, kind: 'image' as const, news: true, hit: null, thumb: photo.bytes }] : []),
    ...found.map(({ hit, thumb }) => ({ title: hit.title, kind: hit.kind, news: false, hit, thumb })),
  ]
  onProgress(0.35)
  let picks: number[][] = scenes.map(() => [])
  if (shown.length) {
    const sheet = await contactSheet(shown.map((item) => item.thumb))
    picks = await runLogged(scope.userId, 'content_slide', { purpose: 'reel_visual', projectId: job.project_id }, async () =>
      parseReelPicks(await writerCompletion(buildReelPickMessages(story, scenes, shown, sheet), signal, undefined, 'low'), scenes.length, shown.length),
    { model: writerModel(), logOutput: () => null }).catch((error: unknown) => {
      signal.throwIfAborted()
      // Unchecked pictures could show the wrong thing, so then the AI pictures and cards carry the reel.
      console.error('[video] pemilihan gambar gagal:', describeError(error))
      return scenes.map(() => [])
    })
  }
  onProgress(0.45)

  const store = async (source: string, id: string, asset: Omit<NewVideoAsset, 'kind' | 'file'>, wanted: 'image' | 'video', whole = false): Promise<ReelVisual> => {
    const file = await prepareFile(scope.userId, id, source, dir, { wanted, cutMs: FILM_MS, signal })
    const focus = await focusPoint(file.kind === 'image' ? source : join(dir, 'ready-poster.jpg')).catch(() => ({ x: 0.5, y: 0.5 }))
    await createVideoAsset(scope, { ...asset, kind: file.kind, file }, id)
    return { assetId: id, kind: file.kind === 'video' ? 'video' : 'image', durationMs: file.duration_ms, whole, focus, credit: asset.credit ?? '', sourceUrl: asset.sourceUrl ?? '' }
  }
  const make = async (candidate: Candidate): Promise<ReelVisual> => {
    const id = randomUUID()
    if (!candidate.hit) {
      const path = join(dir, id)
      await writeFile(path, photo!.bytes)
      return store(path, id, { origin: 'boost', title: story.title, credit: photo!.label, sourceUrl: photo!.pageUrl }, 'image', true)
    }
    const { hit } = candidate
    const path = await fetchHit(hit, dir, signal, id, hit.kind === 'video' ? FILM_BYTES : undefined)
    return store(path, id, { origin: hit.provider, title: hit.title, license: hit.license, credit: hitCredit(hit), sourceUrl: hit.pageUrl }, hit.kind)
  }

  const visuals: ReelVisual[][] = []
  let drawn = 0
  // The scenes the script wants drawn keep their share of the two.
  let promised = Math.min(AI_IMAGES_MAX, scenes.filter((scene) => scene.picture === 'gambar_ai').length)
  for (const [scene, span] of spansMs.entries()) {
    const mine: ReelVisual[] = []
    const wanted = span > 5200 ? 2 : 1
    for (const index of scenes[scene].picture === 'kartu_teks' ? [] : picks[scene]) {
      if (mine.length >= wanted) break
      const made = await make(shown[index]).catch((error: unknown) => {
        signal.throwIfAborted()
        if (error instanceof VideoError && error.code === 'storage') throw error
        console.error('[video] satu gambar gagal disiapkan, pakai pilihan lain:', describeError(error))
        return null
      })
      if (made && (made.kind === 'image' || fillSpeed(made.durationMs, span / wanted + 500) !== null)) mine.push(made)
    }
    // One film that only fills half of a long scene would run out: it needs its own length then.
    if (mine.length === 1 && mine[0].kind === 'video' && fillSpeed(mine[0].durationMs, span + 500) === null) mine.pop()
    const { picture } = scenes[scene]
    if (picture === 'gambar_ai' && promised) promised--
    // The end goes back to the picture the reel opened with.
    if (!mine.length && scene === spansMs.length - 1 && visuals[0]?.[0]?.kind === 'image') mine.push(visuals[0][0])
    if (!mine.length && !sensitive && picture !== 'kartu_teks' && drawn + promised < AI_IMAGES_MAX) {
      drawn++
      const { onScreen, voice, scene: idea } = scenes[scene]
      const prompt = boostIllustrationPrompt(story.title, { title: onScreen, body: voice }, { scene: idea, shape: 'tall' })
      const made = await runLogged(scope.userId, 'content_slide', { purpose: 'reel_image', projectId: job.project_id, prompt },
        () => generateImage({ prompt, size: '1088x1920', images: [], group: job.project_id ?? undefined }, undefined, signal), { logOutput: () => null })
        .then(async (b64) => {
          const id = randomUUID()
          const path = join(dir, id)
          await writeFile(path, Buffer.from(b64, 'base64'))
          return store(path, id, { origin: 'ai', title: onScreen || story.title, credit: 'Ilustrasi AI' }, 'image')
        }).catch((error: unknown) => {
          signal.throwIfAborted()
          if (error instanceof VideoError && error.code === 'storage') throw error
          console.error('[video] gambar AI gagal, pakai kartu warna:', describeError(error))
          return null
        })
      if (made) mine.push(made)
    }
    visuals.push(mine)
    onProgress(0.45 + 0.55 * (scene + 1) / scenes.length)
    await context.check()
  }
  return visuals
}
