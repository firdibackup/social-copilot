import 'server-only'
import type { Locale } from '@/i18n/locale-config'
import { AiLimitError, quotaSpentMessage, remainingCredits, TrialLimitError, trialStatus } from '../ai'
import type { AccountScope } from '../auth'
import { getBillingCatalog } from '../billing-catalog'
import { inspectCaption } from '../caption'
import { MIN_LEAD_MS, parseWibInput } from '../format'
import { freePublishProblem } from '../free-publish'
import { schedulePost } from '../posts'
import { hasStorageRoom } from '../storage-quota'
import { db } from '../supabase'
import { canMakeReels } from './access'
import { text, uuid } from './api'
import { coverAt } from './cover'
import { VIDEO_MAX_MS } from './doc'
import { parseLink } from './download'
import { VideoError } from './error'
import { assertExportLength, exportTerms } from './export-terms'
import { hitCredit } from './fetch-hit'
import { isRatio } from './image-prompt'
import type { ImagePayload, ImportPayload, SubtitlePayload, VoicePayload } from './job-runner'
import { dailyLimit, enqueueVideoJob, getVideoJob, openReelProject, reelDraft, retryVideoJob, saveReelDraft, scriptPayload } from './jobs'
import { createVideoAsset, loadVideoAssets, type NewVideoAsset } from './media'
import { providerFile, providerReady } from './media-search'
import { IMAGE_PROMPT_MAX, isVoice, MIN_RENDER_MS, REEL_UNITS, VOICE_TEXT_MAX, type MediaHit } from './options'
import { loadVideoProject } from './projects'
import { videoLabels } from './reel-labels'
import { saveReelPost } from './reel-post'
import { isReelLength, SCRIPT_MAX, scriptProblem } from './reel-text'
import { mayPublishReels } from './reel-publish'
import { repairSpoken } from './spoken'
import { docEndMs } from './timeline'

/** What the browser asks for, checked, then handed to the queue. The routes under /api/video call these. */

const whole = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : min

/** Refuses before anything is made when a reel can't be paid for; the charge itself happens in the worker. */
export async function assertReelAffordable(userId: string): Promise<void> {
  const trial = await trialStatus(userId)
  if (trial) {
    if (trial.contentUsed >= trial.contentLimit) throw new TrialLimitError()
    return
  }
  const [{ remaining, period }, { catalog }] = await Promise.all([remainingCredits(userId), getBillingCatalog()])
  if (remaining < catalog.rates.content + REEL_UNITS * catalog.rates.image) throw new AiLimitError(quotaSpentMessage(period))
}

/** Coba lagi of a Reels from a story, which asks its own switch again. Other work is asked for anew, so that its price and the day's limit are checked. */
export async function requestRetry(userId: string, id: string): Promise<void> {
  const job = await getVideoJob(userId, id)
  if (job?.kind !== 'reel') throw new VideoError('project_missing')
  if (!(await canMakeReels(userId))) throw new VideoError('reels_closed')
  if (job.error === 'story_sensitive') throw new VideoError(job.error)
  await retryVideoJob(userId, id)
}

/** Keeps the owner's changes to the script, whatever state they left it in. */
export async function requestSaveScript(scope: AccountScope, projectId: string, body: Record<string, unknown>): Promise<void> {
  await loadVideoProject(scope, projectId)
  const found = await reelDraft(scope.userId, projectId)
  if (!found) throw new VideoError('script_missing')
  if (typeof body.text !== 'string' || !body.text.trim()) throw new VideoError('script_short')
  if (body.text.length > SCRIPT_MAX) throw new VideoError('script_long')
  await saveReelDraft(scope.userId, found.jobId, { ...found.draft, text: body.text })
}

/** What a reel of this project is made with, once it may still be made: the switch, the price and that its story has no reel yet. */
async function openForReel(scope: AccountScope, payload: Record<string, unknown>): Promise<void> {
  if (!(await canMakeReels(scope.userId))) throw new VideoError('reels_closed')
  if (await openReelProject(scope, String(payload.trendId), ['reel'])) throw new VideoError('reel_exists')
  await assertReelAffordable(scope.userId)
}

/** Another script for the same story, short or long. The one before stays until the new one is there. */
export async function requestScript(scope: AccountScope, projectId: string, body: Record<string, unknown>): Promise<string> {
  if (!isReelLength(body.length)) throw new VideoError('script_missing')
  await loadVideoProject(scope, projectId)
  const payload = await scriptPayload(scope.userId, projectId)
  if (!payload) throw new VideoError('script_missing')
  await openForReel(scope, payload)
  return enqueueVideoJob(scope, { kind: 'script', projectId, payload: { ...payload, length: body.length } })
}

/** The owner's yes: the reel is made of exactly this text, and only now it costs credits. */
export async function requestReel(scope: AccountScope, projectId: string, body: Record<string, unknown>): Promise<string> {
  // Somebody who started on the video by hand keeps it.
  if ((await loadVideoProject(scope, projectId)).doc.clips.length) throw new VideoError('reel_exists')
  const found = await reelDraft(scope.userId, projectId)
  if (!found) throw new VideoError('script_missing')
  const script = typeof body.text === 'string' ? body.text : ''
  const problem = scriptProblem(script)
  if (problem) throw new VideoError(problem)
  await openForReel(scope, found.payload)
  await saveReelDraft(scope.userId, found.jobId, { ...found.draft, text: script })
  return enqueueVideoJob(scope, { kind: 'reel', projectId, payload: { ...found.payload, script } })
}

/** A search result as the browser sends it back: only the provider's own file address and a stated licence are taken. */
export function parseHit(value: unknown): MediaHit {
  const hit = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const { provider, kind } = hit
  if ((provider !== 'commons' && provider !== 'pexels' && provider !== 'pixabay') || !providerReady[provider]() || (kind !== 'image' && kind !== 'video')) throw new VideoError('bad_link')
  const [fileUrl, pageUrl, license] = [text(hit.fileUrl, 2000), text(hit.pageUrl, 2000), text(hit.license, 100)]
  if (!providerFile(provider, fileUrl) || !URL.canParse(pageUrl) || new URL(pageUrl).protocol !== 'https:') throw new VideoError('bad_link')
  if (!license) throw new VideoError('no_license')
  return {
    key: pageUrl, provider, kind, title: text(hit.title, 200), thumbUrl: '', fileUrl, pageUrl, author: text(hit.author, 100), license,
    width: 0, height: 0, durationMs: 0,
  }
}

/** A pasted link needs the owner's word that they may use the video; a search result carries its licence. `locale`: what the link's credit is written in. */
export async function requestImport(scope: AccountScope, body: Record<string, unknown>, locale: Locale): Promise<{ id: string; jobId: string }> {
  let asset: NewVideoAsset
  let payload: ImportPayload
  if (body.hit !== undefined) {
    const hit = parseHit(body.hit)
    asset = { kind: hit.kind, origin: hit.provider, title: hit.title, license: hit.license, credit: hitCredit(hit, locale), sourceUrl: hit.pageUrl }
    payload = { hit }
  } else {
    if (body.rights !== true) throw new VideoError('rights_missing')
    const url = parseLink(text(body.url, 2001))
    asset = { kind: 'video', origin: 'link', title: url.hostname, sourceUrl: url.href, rightsConfirmed: true }
    payload = { link: { url: url.href, startMs: whole(body.startMs, 0, 6 * 3_600_000), locale } }
  }
  return enqueueForAsset(scope, 'import', asset, payload)
}

/** A file that is still to come, and the job that makes it. */
async function enqueueForAsset(scope: AccountScope, kind: 'import' | 'image', asset: NewVideoAsset, payload: object): Promise<{ id: string; jobId: string }> {
  if (!(await hasStorageRoom(scope.userId, 0, 'video'))) throw new VideoError('storage')
  const id = await createVideoAsset(scope, asset)
  try {
    return { id, jobId: await enqueueVideoJob(scope, { kind, assetId: id, payload }) }
  } catch (error) {
    await db().from('video_assets').delete().eq('id', id).eq('user_id', scope.userId)
    throw error
  }
}

/** What a picture by AI costs, for the question before it is made: credits, or one of a free account's revisions. */
export async function imagePrice(userId: string): Promise<{ cost: number; left: number; trial: boolean }> {
  const trial = await trialStatus(userId)
  if (trial) return { cost: 1, left: Math.max(0, trial.limits.revision - trial.revisionUsed), trial: true }
  const [{ remaining }, { catalog }] = await Promise.all([remainingCredits(userId), getBillingCatalog()])
  return { cost: catalog.rates.image, left: remaining, trial: false }
}

export async function requestImage(scope: AccountScope, body: Record<string, unknown>, locale: Locale): Promise<{ id: string; jobId: string }> {
  const prompt = text(body.prompt, IMAGE_PROMPT_MAX)
  if (prompt.length < 3 || !isRatio(body.ratio)) throw new VideoError('image', 'permintaan')
  const price = await imagePrice(scope.userId)
  if (price.left < price.cost) throw new VideoError(price.trial ? 'trial' : 'quota')
  const payload: ImagePayload = { prompt, ratio: body.ratio, cost: price.trial ? 1 : price.cost }
  return enqueueForAsset(scope, 'image', { kind: 'image', origin: 'ai', title: prompt.slice(0, 80), credit: videoLabels(locale).illustrationAi }, payload)
}

/** Subtitles for what is said in `startMs`..`endMs` of one of the owner's files. */
export async function requestSubtitle(scope: AccountScope, body: Record<string, unknown>): Promise<string> {
  const [file] = (await loadVideoAssets(scope.userId, [uuid(body.assetId, 'asset_missing')])).files
  if (!file || file.status !== 'ready' || !file.has_audio) throw new VideoError('asset_missing')
  const length = file.duration_ms ?? 0
  const startMs = whole(body.startMs, 0, length)
  const endMs = body.endMs === undefined ? length : whole(body.endMs, 0, length)
  if (endMs - startMs < 500) throw new VideoError('no_speech')
  const payload: SubtitlePayload = { startMs, endMs, language: body.language === 'en' ? 'en' : 'id' }
  return enqueueVideoJob(scope, { kind: 'subtitle', assetId: file.id, payload })
}

export async function requestVoice(scope: AccountScope, body: Record<string, unknown>): Promise<string> {
  const line = repairSpoken(text(body.text, VOICE_TEXT_MAX))
  if (!line || !isVoice(body.voice)) throw new VideoError('voice', 'permintaan')
  if (!(await hasStorageRoom(scope.userId, 0, 'video'))) throw new VideoError('storage')
  const payload: VoicePayload = { text: line, voice: body.voice, ratePct: whole(body.ratePct ?? 0, -50, 50) }
  return enqueueVideoJob(scope, { kind: 'voice', payload })
}

export async function requestRender(scope: AccountScope, projectId: string, body: Record<string, unknown>): Promise<string> {
  const { doc } = await loadVideoProject(scope, projectId)
  const durationMs = docEndMs(doc)
  if (!durationMs) throw new VideoError('empty_doc')
  if (durationMs < MIN_RENDER_MS) throw new VideoError('too_short')
  if (durationMs > VIDEO_MAX_MS) throw new VideoError('over_limit')
  const terms = await exportTerms(scope.userId, projectId)
  assertExportLength(terms, durationMs)
  if (terms.left < terms.cost) throw terms.trial ? new TrialLimitError() : new VideoError('quota')
  return enqueueVideoJob(scope, { kind: 'render', projectId, payload: { coverAtMs: body.coverAtMs === undefined ? coverAt(doc) : whole(body.coverAtMs, 0, durationMs) } }, dailyLimit('render', terms.perDay))
}

/** The last render as a draft post, and at `at` (WIB, from a datetime-local input) on Instagram when one is given. */
export async function requestReelPost(scope: AccountScope, projectId: string, body: Record<string, unknown>, now = new Date()): Promise<{ postId: string }> {
  const caption = typeof body.caption === 'string' ? body.caption.trim() : ''
  if (inspectCaption(caption).errors.length) throw new VideoError('caption_long')
  const at = typeof body.at === 'string' && body.at ? parseWibInput(body.at) : null
  if (body.at && (!at || at.getTime() - now.getTime() < MIN_LEAD_MS)) throw new VideoError('time_invalid')
  if (!(await mayPublishReels(scope.userId))) throw new VideoError('publish_closed')
  const postId = await saveReelPost(scope, projectId, caption)
  if (at) {
    if (await freePublishProblem(scope.userId, postId)) throw new VideoError('trial')
    await schedulePost(scope.userId, postId, at)
  }
  return { postId }
}
