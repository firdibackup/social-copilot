import 'server-only'
import { remainingCredits, AiLimitError, quotaSpentMessage, runLogged, TrialLimitError, trialStatus } from './ai'
import type { ContentLanguage } from './ai-language'
import { imageModel } from './app-settings'
import { deleteAsset, listProductGroups, loadAssetBytes } from './assets'
import { loadAttachment, removeAttachment, saveAttachment, type Attachment } from './attachments'
import { getBillingCatalog } from './billing-catalog'
import { reviseSlide } from './content-ai'
import { postLook } from './content-jobs'
import { describeError } from './errors'
import { GenerationCancelled, queuedEditActive, watchGeneration } from './generation-cancellation'
import { drawImage, imageLog } from './image-ai'
import type { ImageFormat } from './image-options'
import { RouterApiError } from './nine-router'
import { PHOTO_BACK } from './photo-edit-options'
import { isEditable } from './post-status'
import { getPost } from './posts'
import { editTrail, isEditError, type EditErrorCode, type EditStep, type SlideEdit } from './slide-edit-options'
import { isTransientSlideError, storeSlideImage } from './slide-generation'
import { toReferenceDataUrl } from './slide-image'
import { composeScene, shownChanges } from './slide-photos'
import { findSlideByAsset } from './slides'
import { StorageFullError } from './storage-quota'
import { db, unwrap } from './supabase'

/**
 * A slide revised in the background. The click only queues a job (enqueue_slide_edit); the worker rewrites the slide's
 * text, draws it again from its current image and swaps it into the post, so it lands even when the owner leaves the
 * page, the connection drops or the site is deployed meanwhile. One click is one job, and a job is charged once: every
 * attempt that fails, or whose worker died, gives its quota back before the next one starts.
 */

/** How often the worker says it is still on a job; claim_slide_edit retakes one silent for 90 seconds. */
const HEARTBEAT_MS = 20_000
/** A busy or unreachable AI is asked again after these waits, as long as the owner hasn't waited MAX_AGE_MS already. */
const RETRY_DELAYS_MS = [15_000, 45_000]
const MAX_AGE_MS = 3 * 60_000
/** How long the editor still hears about a finished revision, to say so after the owner was away. */
const READY_MS = 10 * 60_000
/** How wide the slide goes to the image model: wider than a reference, so edit after edit stays sharp. */
const EDIT_WIDTH = 1080
/** How many of the slide's earlier instructions an edit is told to keep. */
const TRAIL_LIMIT = 5

interface Payload {
  instruction: string
  language: ContentLanguage
  attachmentPath: string | null
}

export interface SlideEditJobRow {
  id: string
  user_id: string
  account_id: string
  post_id: string
  asset_id: string
  payload: Payload
  lease: string
  attempts: number
  created_at: string
}

/** What became of a click: the revision waits, runs already, or was cancelled before it got here. */
export type QueueAnswer = 'queued' | 'repeat' | 'busy' | 'cancelled'

/** A revision that can't start or finish for a reason the owner can read. */
export class SlideEditError extends Error {
  override name = 'SlideEditError'
  constructor(readonly code: EditErrorCode) { super(`Revisi slide: ${code}`) }
}

const REFUSALS: Record<string, EditErrorCode> = {
  post_locked: 'locked', slide_not_found: 'changed', invalid_media: 'changed', version_not_found: 'changed',
}

/** The SQL functions' `raise exception` codes as errors of this queue; anything else stays a database error. */
function answered<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (!error) return data
  if (error.message === 'generation_cancelled') throw new GenerationCancelled()
  const code = REFUSALS[error.message]
  throw code ? new SlideEditError(code) : new Error(`Supabase: ${error.message}`)
}

/** Refuses at the click what the worker would refuse a moment later, so the upgrade dialog opens at once. */
export async function assertSlideEditAffordable(userId: string): Promise<void> {
  const trial = await trialStatus(userId)
  if (trial) {
    if (trial.revisionUsed >= trial.limits.revision) throw new TrialLimitError()
    return
  }
  const [{ remaining, period }, { catalog }] = await Promise.all([remainingCredits(userId), getBillingCatalog()])
  if (remaining < catalog.rates.slide_edit) throw new AiLimitError(quotaSpentMessage(period))
}

export async function enqueueSlideEdit(
  userId: string, accountId: string,
  edit: { id: string; postId: string; assetId: string; instruction: string; language: ContentLanguage; attachment: Pick<Attachment, 'bytes'> | null },
): Promise<QueueAnswer> {
  const attachmentPath = edit.attachment ? await saveAttachment(userId, edit.attachment) : null
  let answer: QueueAnswer | undefined
  try {
    const payload: Payload = { instruction: edit.instruction, language: edit.language, attachmentPath }
    answer = answered(await db().rpc('enqueue_slide_edit', {
      p_user_id: userId, p_account_id: accountId, p_post_id: edit.postId, p_asset_id: edit.assetId, p_id: edit.id, p_payload: payload,
    })) as QueueAnswer
  } finally {
    if (attachmentPath && answer !== 'queued') await dropAttachment(attachmentPath)
  }
  // The new revision takes the place of the failed one the editor was showing.
  if (answer === 'queued') {
    await close(userId, (jobs) => jobs.eq('post_id', edit.postId).eq('asset_id', edit.assetId).neq('id', edit.id))
      .catch((error: unknown) => console.error('[revisi] revisi lama gagal ditutup:', describeError(error)))
  }
  return answer
}

/** Coba lagi: the failed revision with its own instruction and attachment. */
export async function retrySlideEdit(userId: string, accountId: string, id: string): Promise<QueueAnswer> {
  return answered(await db().rpc('retry_slide_edit', { p_user_id: userId, p_account_id: accountId, p_id: id })) as QueueAnswer
}

/** Takes a failed revision off the editor. */
export async function dismissSlideEdit(userId: string, id: string): Promise<void> {
  await close(userId, (jobs) => jobs.eq('id', id))
}

const failedOf = (userId: string) =>
  db().from('slide_edit_jobs').update({ status: 'cancelled' }).eq('user_id', userId).eq('status', 'failed')

async function close(userId: string, which: (jobs: ReturnType<typeof failedOf>) => ReturnType<typeof failedOf>): Promise<void> {
  const rows = unwrap(await which(failedOf(userId)).select('payload')) as { payload: Partial<Payload> }[]
  for (const { payload } of rows) if (payload.attachmentPath) await dropAttachment(payload.attachmentPath)
}

/** Removes the attachment of a revision cancelled while it waited; a running one is cleared up by the worker. */
export async function forgetCancelledEdit(userId: string, id: string): Promise<void> {
  const row = unwrap(await db().from('slide_edit_jobs').select('payload').eq('id', id).eq('user_id', userId)
    .eq('status', 'cancelled').is('lease', null).maybeSingle()) as { payload: Partial<Payload> } | null
  if (row?.payload.attachmentPath) await dropAttachment(row.payload.attachmentPath)
}

async function dropAttachment(path: string): Promise<void> {
  await removeAttachment(path).catch((error: unknown) => console.error('[revisi] lampiran gagal dibersihkan:', describeError(error)))
}

interface EditRow {
  id: string
  asset_id: string
  result_asset_id: string | null
  status: string
  error_code: string | null
  payload: Partial<Payload>
  created_at: string
}

/** The post's revisions the editor shows: waiting or running, failed and not yet dealt with, and just finished. */
export async function listSlideEdits(userId: string, postId: string, now: Date): Promise<SlideEdit[]> {
  const rows = unwrap(await db().from('slide_edit_jobs')
    .select('id, asset_id, result_asset_id, status, error_code, payload, created_at')
    .eq('user_id', userId).eq('post_id', postId).not('asset_id', 'is', null)
    .or(`status.in.(pending,running,failed),and(status.eq.ready,finished_at.gt.${new Date(now.getTime() - READY_MS).toISOString()})`)
    .order('created_at')) as EditRow[]
  return rows.map((row) => ({
    id: row.id,
    assetId: row.asset_id,
    resultAssetId: row.result_asset_id,
    status: row.status === 'failed' || row.status === 'ready' ? row.status : 'active',
    errorCode: row.status !== 'failed' ? null : isEditError(row.error_code) ? row.error_code : 'server',
    instruction: row.payload.instruction ?? '',
    createdAt: row.created_at,
  }))
}

/**
 * The post's finished AI edits whose two images still exist, oldest first: what Urungkan and Ulangi step through and
 * what a new edit keeps. A layer save may have deleted an image an edit started from; that step is gone with it.
 */
export async function listEditSteps(userId: string, postId: string): Promise<EditStep[]> {
  const rows = unwrap(await db().from('slide_edit_jobs')
    .select('asset_id, result_asset_id, payload')
    .eq('user_id', userId).eq('post_id', postId).eq('status', 'ready')
    .not('asset_id', 'is', null).not('result_asset_id', 'is', null)
    .order('finished_at')) as { asset_id: string; result_asset_id: string; payload: Partial<Payload> }[]
  if (!rows?.length) return []
  const ids = [...new Set(rows.flatMap((row) => [row.asset_id, row.result_asset_id]))]
  const kept = unwrap(await db().from('assets').select('id').eq('user_id', userId).in('id', ids)) as { id: string }[]
  const existing = new Set(kept.map((asset) => asset.id))
  return rows
    .filter((row) => existing.has(row.asset_id) && existing.has(row.result_asset_id))
    .map((row) => ({ from: row.asset_id, to: row.result_asset_id, instruction: row.payload.instruction ?? '' }))
}

/** Puts an earlier or later AI version of a slide back in its place; the images and their prompts are all kept. */
export async function restoreSlideVersion(userId: string, postId: string, assetId: string, targetAssetId: string): Promise<'done' | 'busy'> {
  const { error } = await db().rpc('restore_slide_version', {
    p_user_id: userId, p_post_id: postId, p_asset_id: assetId, p_target_asset_id: targetAssetId,
  })
  if (error?.message === 'edit_in_progress') return 'busy'
  answered({ data: null, error })
  return 'done'
}

/** The worker's next revision, or null when none waits. */
export async function claimSlideEdit(): Promise<SlideEditJobRow | null> {
  const rows = unwrap(await db().rpc('claim_slide_edit')) as SlideEditJobRow[] | null
  return rows?.[0] ?? null
}

export function slideEditErrorCode(error: unknown): EditErrorCode {
  if (error instanceof SlideEditError) return error.code
  if (error instanceof TrialLimitError) return 'trial'
  if (error instanceof AiLimitError) return 'quota'
  if (error instanceof StorageFullError) return 'storage'
  if (error instanceof RouterApiError) {
    if (error.status === 429) return 'busy'
    if (error.status === 0) return 'connection'
    if (error.status === 200 || error.status === 400) return 'refused'
  }
  return 'server'
}

/** A change to a job by the attempt that holds it; one retaken after 90 silent seconds changes nothing. */
async function update(job: SlideEditJobRow, values: Record<string, unknown>, statuses = ['running']): Promise<void> {
  unwrap(await db().from('slide_edit_jobs').update(values).eq('id', job.id).eq('lease', job.lease).in('status', statuses))
}

/** Never throws: a failure waits for its next try, or ends the job with why. */
export async function processSlideEditJob(job: SlideEditJobRow): Promise<void> {
  const beat = setInterval(() => {
    void update(job, { claimed_at: new Date().toISOString() }).catch(() => undefined)
  }, HEARTBEAT_MS)
  let watch: Awaited<ReturnType<typeof watchGeneration>> | undefined
  const { attachmentPath } = job.payload
  try {
    watch = await watchGeneration(() => queuedEditActive(job.id, job.lease))
    await makeRevision(job, watch)
    if (attachmentPath) await dropAttachment(attachmentPath)
  } catch (error) {
    // runLogged has given back what this attempt held.
    const released = { lease: null, reservation_id: null, trial_use: null }
    try {
      if (error instanceof GenerationCancelled) {
        if (attachmentPath && await isCancelled(job.id)) await dropAttachment(attachmentPath)
        await update(job, released, ['cancelled'])
        return
      }
      console.error('[revisi] slide gagal direvisi:', describeError(error))
      const delay = RETRY_DELAYS_MS[job.attempts - 1]
      const waited = Date.now() - Date.parse(job.created_at)
      if (isTransientSlideError(error) && delay !== undefined && waited + delay < MAX_AGE_MS) {
        await update(job, { ...released, status: 'pending', next_attempt_at: new Date(Date.now() + delay).toISOString() })
      } else {
        // The attachment stays, for Coba lagi.
        await update(job, { ...released, status: 'failed', error_code: slideEditErrorCode(error), finished_at: new Date().toISOString() })
      }
    } catch (failure) {
      // It stays running and silent, so claim_slide_edit takes it again after 90 seconds.
      console.error('[revisi] status gagal disimpan:', describeError(failure))
    }
  } finally {
    watch?.stop()
    clearInterval(beat)
  }
}

const isCancelled = async (id: string) =>
  Boolean(unwrap(await db().from('slide_edit_jobs').select('id').eq('id', id).eq('status', 'cancelled').maybeSingle()))

/** The AI rewrites the slide's text and scene, then draws it again from its current image. One charge covers both. */
async function makeRevision(job: SlideEditJobRow, watch: Awaited<ReturnType<typeof watchGeneration>>): Promise<void> {
  const { user_id: userId, account_id: accountId, post_id: postId, asset_id: assetId } = job
  const { instruction, language, attachmentPath } = job.payload
  const [post, source, { palette, language: postLanguage }] = await Promise.all([getPost(userId, postId), findSlideByAsset(userId, assetId), postLook(userId, postId)])
  const index = post ? post.media.findIndex((item) => item.assetId === assetId) : -1
  if (!post || index < 0) throw new SlideEditError('changed')
  if (!isEditable(post)) throw new SlideEditError('locked')
  const media = post.media[index]
  // An uploaded photo has no prompt: it keeps its own shape, square when it isn't portrait.
  const format: ImageFormat = source?.format ?? (media.width >= media.height ? '1:1' : '4:5')
  const kept = {
    format,
    role: source?.role ?? null,
    referenceImageId: source?.referenceImageId ?? null,
    includeLogo: source?.includeLogo ?? false,
    example: source?.example ?? null,
  }
  // The owner's products and what they asked of this slide before: an edit keeps both unless told otherwise.
  const [groups, steps] = await Promise.all([listProductGroups(userId, accountId), listEditSteps(userId, postId)])
  const products = groups.map(({ id, title, description, photos }) => ({ id, title, description, photos }))
  let newAssetId: string | null = null
  try {
    await runLogged(userId, 'slide_edit', { postId, assetId, instruction, attachment: attachmentPath !== null }, async () => {
      const [attachment, bytes] = await Promise.all([
        attachmentPath ? loadAttachment(userId, attachmentPath) : null,
        loadAssetBytes(userId, assetId),
      ])
      if (!bytes) throw new SlideEditError('changed')
      const [seen, image] = await Promise.all([toReferenceDataUrl(bytes), toReferenceDataUrl(bytes, EDIT_WIDTH)])
      // "Kembali ke foto asli": nothing to reword, only the photo itself goes back in its place.
      const back = Object.values(PHOTO_BACK).includes(instruction) && source?.photoChanges
        ? { headline: source.headline, scene: source.scene, change: "The picture in image1 that was drawn from the owner's photo goes: its whole place becomes the PHOTO AREA. Text, colours and layout stay as they are.", changesPhoto: false, productGroupIds: source.productGroupIds, photoIds: source.photoIds }
        : null
      // A slide we didn't write (a template's, an upload) may hold more text than one of ours.
      const { change, changesPhoto, productGroupIds, photoIds, ...revised } = back ?? await reviseSlide({ headline: source?.headline ?? '', scene: source?.scene ?? '' }, instruction, {
        current: seen, attachment, single: post.media.length === 1 || !source, language,
        products, productGroupIds: source?.productGroupIds ?? [], photoIds: source?.photoIds ?? [], history: editTrail(steps, assetId, TRAIL_LIMIT),
      }, watch.signal)
      await watch.check()
      // A photo that stays keeps what the AI changed in it, so a later retry does not go back to the original.
      const photoChanges = back ? {} : Object.fromEntries(Object.entries(source?.photoChanges ?? {}).filter(([id]) => photoIds.includes(id)))
      const drawn = await drawImage(userId, accountId, {
        ...revised,
        format,
        referenceImageId: kept.referenceImageId,
        example: kept.example,
        productGroupIds,
        photoIds,
        photoChanges,
        attachedPhoto: source?.attachmentPath,
        includeLogo: kept.includeLogo,
        siblingImage: null,
        edit: { image, instruction, change, changesPhoto },
        attachment: attachment ? { dataUrl: attachment, note: instruction } : null,
        slide: post.media.length > 1 ? { index: index + 1, count: post.media.length, role: kept.role } : null,
        palette,
        language: postLanguage,
        postId,
      }, watch.signal)
      await watch.check()
      newAssetId = await storeSlideImage(userId, accountId, drawn, format, kept.includeLogo)
      answered(await db().rpc('finish_slide_edit', { p_user_id: userId, p_id: job.id, p_replacement: {
        lease: job.lease, postId, oldAssetId: assetId, newAssetId, ...revised, scene: composeScene(revised.scene, photoIds, shownChanges(photoChanges, drawn.kept)), ...kept,
        productGroupId: productGroupIds[0] ?? null, productGroupIds,
      } }))
      newAssetId = null
      return drawn
    }, {
      model: await imageModel(),
      logOutput: imageLog,
      onReserved: ({ reservation, trialUse }) => update(job, { reservation_id: reservation, trial_use: trialUse }),
    })
  } catch (error) {
    if (newAssetId) {
      await deleteAsset(userId, newAssetId)
        .catch((failure: unknown) => console.error('[revisi] gambar sementara gagal dibersihkan:', describeError(failure)))
    }
    throw error
  }
}
