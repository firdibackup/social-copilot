import 'server-only'
import { mkdtemp, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Locale } from '@/i18n/locale-config'
import { runLogged } from '../ai'
import { imageModel, trialLimits } from '../app-settings'
import { signMediaUrls } from '../assets'
import type { AccountScope } from '../auth'
import { describeError } from '../errors'
import { GenerationCancelled, watchGeneration } from '../generation-cancellation'
import { generateImage } from '../nine-router'
import { isTransientSlideError } from '../slide-generation'
import { db, unwrap } from '../supabase'
import { VIDEO_SIZES, type CaptionWord, type ChromaKey, type VideoRatio } from './doc'
import { cutFilm, cutPhoto } from './cutout'
import { docKey } from './doc-key'
import { downloadLink, LINK_CLIP_MS, LINK_MAX_MS } from './download'
import { renderVideo, transcribe, TranscribeError } from './engine/server'
import { answered, VideoError } from './error'
import { assertExportLength, exportTerms } from './export-terms'
import { videoErrorCode } from './error-code'
import { fetchHit } from './fetch-hit'
import { cutSound, ffmpegPath, ffprobePath, probe } from './ffmpeg'
import { heavy } from './heavy'
import { editorImagePrompt, IMAGE_SIZES } from './image-prompt'
import { settleVideoJob, updateVideoJob, videoJobActive, type VideoJobRow } from './jobs'
import { finishVideoAsset, loadVideoAssets, type VideoAssetRow } from './media'
import { MIN_RENDER_MS, type AssetKind, type JobStep, type MediaHit, type VoiceName } from './options'
import { prepareFile } from './prepare'
import { deleteVideoProject, loadVideoProject, type StoredRender } from './projects'
import { makeReel, writeReelDraft, type ReelPayload } from './reel'
import { placePlannedPost } from './reel-plan'
import type { RenderFile } from './render'
import { removeVideoFiles, saveSigned, signVideoPaths, storeVideoFile } from './storage'
import { docAssetIds, docDurationMs } from './timeline'
import { speak } from './voice'

const HEARTBEAT_MS = 20_000
/** Before the second and third try. */
const RETRY_DELAYS_MS = [15_000, 45_000]
/** A render or a long upload needs room to work; below this the server itself would be in trouble. */
const MIN_FREE_BYTES = 2 * 1024 ** 3

/** What a handler gets: the job, an empty folder that is deleted afterwards, and a way to say how far it is. */
export interface JobContext {
  job: VideoJobRow
  scope: AccountScope
  dir: string
  signal: AbortSignal
  /** Throws when the job was cancelled or taken over: ask before storing anything. */
  check: () => Promise<void>
  report: (step: JobStep, progress: number) => void
}

/** Worth another try by itself. `fetch failed` is how Node says that Storage could not be reached. */
const isTransient = (error: unknown) => isTransientSlideError(error) || (error instanceof TypeError && error.message === 'fetch failed')

async function assetOf({ job, scope }: JobContext): Promise<VideoAssetRow> {
  const [row] = (await loadVideoAssets(scope.userId, [job.asset_id ?? ''].filter(Boolean))).files
  if (!row) throw new VideoError('asset_missing')
  return row
}

/** An uploaded file is checked and made usable; the file as it was sent is then deleted. */
async function runMedia(context: JobContext): Promise<unknown> {
  const { scope, dir, signal, report } = context
  const row = await assetOf(context)
  if (row.status === 'ready') return { assetId: row.id }
  report('fetching', 5)
  const source = join(dir, 'raw')
  const url = row.raw_path && (await signVideoPaths([row.raw_path])).get(row.raw_path)
  if (!url || !(await saveSigned(url, source, signal))) throw new VideoError('bad_file')
  report('converting', 15)
  const file = await prepareFile(scope.userId, row.id, source, dir, { wanted: row.kind, signal, onProgress: (done) => report('converting', 15 + done * 80) })
  await context.check()
  if (!(await finishVideoAsset(row.id, file))) await removeVideoFiles([file.storage_path, file.proxy_path, file.poster_path])
  await removeVideoFiles([row.raw_path]).catch((error: unknown) => console.error('[video] berkas mentah gagal dihapus:', describeError(error)))
  return { assetId: row.id }
}

export interface ImportPayload { link?: { url: string; startMs: number; locale?: Locale }; hit?: MediaHit }

/** A search result or a pasted link becomes a file of the owner's, with its credit. */
async function runImport(context: JobContext): Promise<unknown> {
  const { job, scope, dir, signal, report } = context
  const row = await assetOf(context)
  if (row.status === 'ready') return { assetId: row.id }
  const { link, hit } = job.payload as ImportPayload
  report('fetching', 10)
  let source: string
  let facts: Partial<Pick<VideoAssetRow, 'title' | 'license' | 'credit' | 'source_url'>> = {}
  let wanted: AssetKind = 'video'
  let startMs = 0
  if (hit) {
    source = await fetchHit(hit, dir, signal)
    wanted = hit.kind
  } else if (link) {
    const found = await downloadLink(link.url, dir, link.startMs, link.locale ?? 'id', signal)
    source = found.path
    wanted = found.kind
    startMs = found.startMs
    facts = { title: found.title || row.title, license: found.license, credit: found.credit, source_url: found.pageUrl }
  } else throw new VideoError('bad_link')
  report('converting', 40)
  const file = await prepareFile(scope.userId, row.id, source, dir, { wanted, startMs, cutMs: LINK_CLIP_MS, longestMs: link && LINK_MAX_MS, signal, onProgress: (done) => report('converting', 40 + done * 55) })
  await context.check()
  if (!(await finishVideoAsset(row.id, file, facts))) await removeVideoFiles([file.storage_path, file.proxy_path, file.poster_path])
  return { assetId: row.id }
}

export interface VoicePayload { text: string; voice: VoiceName; ratePct: number }

async function runVoice({ job, scope, dir, signal, report }: JobContext): Promise<unknown> {
  report('voice', 20)
  return speak(scope, job.payload as unknown as VoicePayload, dir, signal)
}

export interface ImagePayload { prompt: string; ratio: VideoRatio; cost: number }

/** A picture by AI for the editor. Charged only once its file can be used, so another try is never paid twice. */
async function runImage(context: JobContext): Promise<unknown> {
  const { job, scope, dir, signal, report } = context
  const row = await assetOf(context)
  if (row.status === 'ready') return { assetId: row.id }
  const { prompt, ratio, cost } = job.payload as unknown as ImagePayload
  report('painting', 10)
  await runLogged(scope.userId, 'slide_edit', { purpose: 'video_image', prompt }, async () => {
    const picture = await generateImage({ prompt: editorImagePrompt(prompt, ratio), size: IMAGE_SIZES[ratio], images: [] }, undefined, signal)
    const source = join(dir, 'picture')
    await writeFile(source, Buffer.from(picture, 'base64'))
    report('converting', 85)
    const file = await prepareFile(scope.userId, row.id, source, dir, { wanted: 'image', signal })
    await context.check()
    if (!(await finishVideoAsset(row.id, file))) {
      await removeVideoFiles([file.storage_path, file.proxy_path, file.poster_path])
      throw new VideoError('asset_missing')
    }
  }, {
    cost, model: await imageModel(), logOutput: () => null,
    onReserved: ({ reservation, trialUse }) => updateVideoJob(job, { reservation_id: reservation, trial_use: trialUse }),
  })
  return { assetId: row.id }
}

export interface SubtitlePayload { startMs: number; endMs: number; language: string }

/** The words spoken in a part of a file, timed from the file's start. */
async function runSubtitle(context: JobContext): Promise<{ assetId: string; language: string; words: CaptionWord[] }> {
  const { job, dir, signal, report } = context
  const row = await assetOf(context)
  if (row.status !== 'ready' || !row.has_audio) throw new VideoError('asset_missing')
  const { startMs, endMs, language } = job.payload as unknown as SubtitlePayload
  report('fetching', 5)
  const [source, part] = [join(dir, 'source'), join(dir, 'part.wav')]
  const url = row.storage_path && (await signVideoPaths([row.storage_path])).get(row.storage_path)
  if (!url || !(await saveSigned(url, source, signal))) throw new VideoError('asset_missing')
  await cutSound(source, part, startMs, endMs - startMs, signal)
  report('listening', 25)
  const heard = await heavy(signal, () => transcribe(part, { language, signal })).catch((error: unknown) => {
    signal.throwIfAborted()
    throw error instanceof TranscribeError ? new VideoError('subtitle', error.message) : error
  })
  if (!heard.words.length) throw new VideoError('no_speech')
  const words = heard.words.map((word) => ({ ...word, startMs: word.startMs + startMs, endMs: Math.min(endMs, word.endMs + startMs) }))
  return { assetId: row.id, language: heard.language, words }
}

export interface CutoutPayload { endMs?: number }

/** A photo or a part of a film without its background, as a file of its own. Free: the model runs here. */
async function runCutout(context: JobContext): Promise<unknown> {
  const { job, scope, dir, signal, report } = context
  const row = await assetOf(context)
  if (row.status === 'ready') return { assetId: row.id }
  report('fetching', 5)
  const { files: [film], photos: [photo] } = await loadVideoAssets(scope.userId, row.cut_from ? [row.cut_from] : [])
  const path = film?.storage_path ?? null
  const url = path ? (await signVideoPaths([path])).get(path) : photo && (await signMediaUrls([photo.storage_path]))[0]
  const [source, made] = [join(dir, 'source'), join(dir, 'cutout')]
  if (!url || !(await saveSigned(url, source, signal))) throw new VideoError('asset_missing')
  report('cutting', 10)
  let key: ChromaKey | null = null
  if (row.kind === 'image') await heavy(signal, () => cutPhoto(source, made, dir, signal))
  else {
    const info = await probe(source, signal)
    const part = { startMs: row.cut_start_ms, endMs: Math.min(info.durationMs, (job.payload as CutoutPayload).endMs ?? info.durationMs) }
    key = await heavy(signal, () => cutFilm(source, info, made, dir, part, signal, (done) => report('cutting', 10 + done * 70)))
  }
  report('converting', 80)
  const file = await prepareFile(scope.userId, row.id, made, dir, { wanted: row.kind, signal, onProgress: (done) => report('converting', 80 + done * 18) })
  await context.check()
  if (!(await finishVideoAsset(row.id, file, { cut_key: key }))) await removeVideoFiles([file.storage_path, file.proxy_path, file.poster_path])
  return { assetId: row.id }
}

/** The document's files on this machine, by asset id. One that is gone is left out: the render shows the background there. */
async function fetchFiles(userId: string, ids: readonly string[], dir: string, signal: AbortSignal): Promise<Record<string, RenderFile>> {
  const { files, photos } = await loadVideoAssets(userId, ids)
  const [urls, photoUrls] = await Promise.all([signVideoPaths(files.map((file) => file.storage_path)), signMediaUrls(photos.map((photo) => photo.storage_path))])
  const wanted = [
    ...files.flatMap((file) => file.status === 'ready' && file.storage_path ? [{ id: file.id, kind: file.kind, hasAudio: file.has_audio, url: urls.get(file.storage_path) }] : []),
    ...photos.map((photo, index) => ({ id: photo.id, kind: 'image' as const, hasAudio: false, url: photoUrls[index] })),
  ]
  const found: Record<string, RenderFile> = {}
  for (let next = 0; next < wanted.length; next += 4) {
    await Promise.all(wanted.slice(next, next + 4).map(async ({ id, kind, hasAudio, url }) => {
      const path = join(dir, id)
      if (url && await saveSigned(url, path, signal)) found[id] = { path, kind, hasAudio }
    }))
  }
  return found
}

/** The project as an MP4 with its cover. It replaces the project's last render. */
async function runRender(context: JobContext): Promise<void> {
  const { job, scope } = context
  const project = await loadVideoProject(scope, job.project_id ?? '')
  const durationMs = docDurationMs(project.doc)
  if (!durationMs) throw new VideoError('empty_doc')
  if (durationMs < MIN_RENDER_MS) throw new VideoError('too_short')
  const terms = await exportTerms(scope.userId, project.id)
  assertExportLength(terms, durationMs)
  // Written before the work: the charge of a finished job opens the free 24 hours or uses one of its repeats.
  await updateVideoJob(job, { charge: terms.charge })
  if (!terms.cost) return drawExport(context, project, durationMs)
  // Held now, taken once the file is stored, given back when it fails, is cancelled or its worker dies.
  await runLogged(scope.userId, 'video_export', { projectId: project.id, durationMs }, () => drawExport(context, project, durationMs), {
    model: 'video-worker', logOutput: () => null,
    onReserved: ({ reservation, trialUse }) => updateVideoJob(job, { reservation_id: reservation, trial_use: trialUse }),
  })
}

async function drawExport(context: JobContext, { doc, revision }: Awaited<ReturnType<typeof loadVideoProject>>, durationMs: number): Promise<void> {
  const { job, scope, dir, signal, report } = context
  report('preparing', 2)
  const files = await fetchFiles(scope.userId, docAssetIds(doc), dir, signal)
  const [outPath, coverPath] = [join(dir, 'out.mp4'), join(dir, 'cover.jpg')]
  const coverAtMs = Math.min(Math.max(0, Number(job.payload.coverAtMs) || 0), Math.max(0, durationMs - 100))
  await heavy(signal, async () => renderVideo({
    doc, files, workDir: await mkdtemp(join(dir, 'work-')), outPath, coverPath, coverAtMs, ffmpeg: ffmpegPath(), ffprobe: ffprobePath(),
    onProgress: (done) => report('drawing', 5 + done * 88), signal,
  }))
  report('saving', 95)
  await context.check()
  const { width, height } = VIDEO_SIZES[doc.ratio]
  const render: StoredRender = {
    path: `${scope.userId}/render/${job.id}.mp4`, coverPath: `${scope.userId}/render/${job.id}.jpg`, durationMs, width, height,
    bytes: (await stat(outPath)).size, revision, docKey: docKey(doc),
  }
  await storeVideoFile(render.path, outPath, 'video/mp4')
  await storeVideoFile(render.coverPath, coverPath, 'image/jpeg')
  let old: string[]
  try {
    old = answered(await db().rpc('finish_video_render', { p_id: job.id, p_lease: job.lease, p_render: render })) as string[]
  } catch (error) {
    if (error instanceof GenerationCancelled) await removeVideoFiles([render.path, render.coverPath]).catch(() => undefined)
    throw error
  }
  await removeVideoFiles(old.filter((path) => path !== render.path && path !== render.coverPath))
    .catch((error: unknown) => console.error('[video] render lama gagal dihapus, dibersihkan nanti:', describeError(error)))
  await placePlannedPost(job.id).catch((error: unknown) => console.error('[video] rencana posting gagal dibaca, dicoba lagi nanti:', describeError(error)))
}

const runScript = (context: JobContext) => writeReelDraft(context, context.job.payload as unknown as ReelPayload)

/** Says how far a job is, at most every two seconds; a step's name goes out at once. */
function reporter(job: VideoJobRow): JobContext['report'] {
  let last = { step: '' as JobStep, at: 0, progress: -1 }
  return (step, progress) => {
    const whole = Math.max(0, Math.min(99, Math.round(progress)))
    if (step === last.step && (whole === last.progress || Date.now() - last.at < 2000)) return
    last = { step, at: Date.now(), progress: whole }
    void updateVideoJob(job, { step, progress: whole }).catch(() => undefined)
  }
}

/** Runs one claimed job to its end. Never throws. `stopping` aborts when the process is told to stop: the job then waits for the next one. */
export async function processVideoJob(job: VideoJobRow, stopping: AbortSignal): Promise<void> {
  const beat = setInterval(() => {
    void updateVideoJob(job, { claimed_at: new Date().toISOString() }).catch(() => undefined)
  }, HEARTBEAT_MS)
  let watch: Awaited<ReturnType<typeof watchGeneration>> | undefined
  let dir = ''
  try {
    watch = await watchGeneration(() => videoJobActive(job.id, job.lease))
    dir = await mkdtemp(join(tmpdir(), 'sigap-video-'))
    const disk = await statfs(dir)
    if (disk.bavail * disk.bsize < MIN_FREE_BYTES) throw new VideoError('server', 'disk penuh')
    const context: JobContext = {
      job, scope: { userId: job.user_id, accountId: job.account_id }, dir, signal: AbortSignal.any([watch.signal, stopping]), check: watch.check, report: reporter(job),
    }
    // These two end the job in the same transaction that stores what they made.
    if (job.kind === 'reel') await makeReel(context, job.payload as unknown as ReelPayload)
    else if (job.kind === 'render') await runRender(context)
    else await settleVideoJob(job, 'ready', { result: await ({ script: runScript, media: runMedia, import: runImport, voice: runVoice, image: runImage, subtitle: runSubtitle, cutout: runCutout })[job.kind](context) })
  } catch (error) {
    try {
      if (error instanceof GenerationCancelled) {
        // Lets go of the job; a cancelled one stays cancelled.
        await settleVideoJob(job, 'pending')
        return
      }
      if (stopping.aborted) { await settleVideoJob(job, 'pending'); return }
      console.error(`[video] ${job.kind} gagal:`, describeError(error))
      const delay = RETRY_DELAYS_MS[job.attempts - 1]
      if (isTransient(error) && delay !== undefined) await settleVideoJob(job, 'pending', { next: new Date(Date.now() + delay) })
      else {
        const code = videoErrorCode(error)
        await settleVideoJob(job, 'failed', { error: job.kind === 'image' && (code === 'server' || code === 'refused') ? 'image' : code })
      }
    } catch (failure) {
      // It stays running and silent, so claim_video_job takes it again after 90 seconds.
      console.error('[video] status gagal disimpan:', describeError(failure))
    }
  } finally {
    watch?.stop()
    clearInterval(beat)
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function deleteUnused(assets: readonly VideoAssetRow[]): Promise<void> {
  for (const asset of assets) {
    // A project may have taken it meanwhile: the foreign key then refuses, and its files stay.
    const { error } = await db().from('video_assets').delete().eq('id', asset.id)
    if (!error) await removeVideoFiles([asset.raw_path, asset.storage_path, asset.proxy_path, asset.poster_path])
  }
}

/** Deletes what nothing uses any more, a day after it was made. Uploads and recordings stay until the owner deletes them. */
export async function sweepVideoFiles(): Promise<void> {
  await deleteUnused(unwrap(await db().rpc('video_unused_assets', { p_limit: 200 })) as VideoAssetRow[])
  const { videoDays } = await trialLimits()
  const expired = unwrap(await db().rpc('video_trial_expired', { p_days: videoDays, p_limit: 50 })) as { id: string; user_id: string; account_id: string; asset_ids: string[] }[]
  for (const project of expired) {
    console.log(`[video] proyek akun gratis dihapus, ${videoDays} hari setelah ekspor:`, project.id)
    try {
      await deleteVideoProject({ userId: project.user_id, accountId: project.account_id }, project.id)
      await deleteUnused((await loadVideoAssets(project.user_id, project.asset_ids)).files)
    } catch (error) {
      console.error('[video] proyek akun gratis gagal dihapus, dicoba lagi nanti:', describeError(error))
    }
  }
  const lost = unwrap(await db().rpc('video_lost_objects', { p_limit: 200 })) as string[]
  await removeVideoFiles(lost)
}
