'use server'

import { getLocale } from 'next-intl/server'
import type { Locale } from '@/i18n/locale-config'

import { getTranslations } from 'next-intl/server'

import { refresh } from 'next/cache'
import { aiErrorMessage, AiLimitError, loadBrandContext, trialCredits, TrialLimitError, trialScripts } from '@/lib/ai'
import { trialLimits } from '@/lib/app-settings'
import { getContentLanguage } from '@/lib/brand'
import { readAttachment, readPicture, removeAttachment, removeUnusedAttachment, saveAttachment } from '@/lib/attachments'
import { readAttachmentRole } from '@/lib/attachment-options'
import { listProductGroups } from '@/lib/assets'
import { requireAccount } from '@/lib/auth'
import { lengthOf } from '@/lib/brand-options'
import { SCRIPTS_PER_CONTENT, trialLimitMessage } from '@/lib/billing-options'
import { CAPTION_MAX_LENGTH } from '@/lib/caption'
import { isProvisionalAccount } from '@/lib/connection'
import { truncate } from '@/lib/content-basics'
import { editCaption, IDEA_MAX_LENGTH } from '@/lib/content-ai'
import { enqueueContentJob, getContentJob, releaseFailedScript } from '@/lib/content-jobs'
import { MAX_SLIDES, parseContentRequest, parseInstruction } from '@/lib/content-options'
import { isTextDensity } from '@/lib/density-options'
import { getDensityDefault } from '@/lib/density'
import { describeError } from '@/lib/errors'
import { GenerationCancelled } from '@/lib/generation-cancellation'
import { addBriefedIdea, deleteIdea, getIdea, IDEA_BRIEF_MAX, saveIdeaScript, setIdeaAttachment } from '@/lib/ideas'
import { enqueueIdeaJob, getActiveIdeaJob, getIdeaJob, type IdeaJobState } from '@/lib/idea-jobs'
import { instagramLoginMessage } from '@/lib/instagram-login'
import { isUuid } from '@/lib/params'
import { parseScript, scriptHeadline, type ScriptSlide } from '@/lib/script-options'
import { matchScriptPhotos, placeAttachedPhoto } from '@/lib/slide-photos'
import {
  ContentError,
  deletePost,
  getPost,
  PostLockedError,
  saveCaption,
  savePost,
} from '@/lib/posts'
import { chargePostAgain, returnPostCharge } from '@/lib/post-charge'
import { reopenAsScript } from '@/lib/post-to-script'
import { isEditable } from '@/lib/post-status'
import {
  assertSlideEditAffordable,
  dismissSlideEdit,
  enqueueSlideEdit,
  restoreSlideVersion,
  retrySlideEdit,
  SlideEditError,
} from '@/lib/slide-edit-jobs'
import { FileTooLargeError, hasStorageRoom, StorageFullError } from '@/lib/storage-quota'
import { storageFullMessage } from '@/lib/storage-quota-options'
import {
  deleteUnfinishedSlide,
  hasSlidesInProgress,
  postsOfSlides,
  retrySlide,
} from '@/lib/slides'
import { db, unwrap } from '@/lib/supabase'

/** A message for the owner, or null when it worked. */
type ActionError = string | null

export type CreateResult = { postId: string } | { error: string }
export type CaptionResult = { caption: string } | { error: string }
export type SaveResult = { postId: string } | { error: string }
export type ScriptResult = { postId: string } | { error: string }



type Json = Record<string, unknown>

/** Ten full slides and an intro, with room for one that is still too long: that is when the owner asks for fewer. */
const SCRIPT_TEXT_MAX_LENGTH = 10_000

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null
const MAX_MEDIA = 10
/** What of a long topic stays with the idea as its facts. */

/** Textareas submit CRLF; count newlines once, as the editor and Instagram do. */
const captionOf = (value: unknown) => (typeof value === 'string' ? value.replace(/\r\n/g, '\n') : '')

/**
 * Persist a draft and its job before returning; AI and billing run in the worker.
 * The request key and source idea are deduplicated atomically in the database.
 */
export async function createContentAction(input: unknown): Promise<CreateResult> {
  const t = await getTranslations('editor.contentActions')
  const locale = await getLocale()

  const { userId, accountId } = await requireAccount()
  if (isProvisionalAccount(accountId)) return { error: instagramLoginMessage(locale) }
  const parsed = parseContentRequest(input, locale)
  if ('error' in parsed) return parsed
  const requestKey = isObject(input) ? input.requestKey : null
  if (!isUuid(requestKey)) return { error: t('message1') }
  if (!(await hasStorageRoom(userId))) return { error: storageFullMessage(await getLocale()) }

  try {
    // The script is the composer's text: it sets the slides' text and how many are paid for.
    const scripted = isObject(input) && input.script != null ? parseScript(input.script, locale) : null
    if (scripted && 'error' in scripted) return scripted
    const script = scripted?.script ?? null
    const brand = await loadBrandContext(userId)
    const pillarId = brand?.strategy?.pillars.some((pillar) => pillar.id === parsed.request.pillarId)
      ? parsed.request.pillarId
      : null
    const request = { ...parsed.request, ...(script ? { slides: script.length } : {}), pillarId }
    const existing = unwrap(await db().from('content_jobs').select('post_id, kind').eq('user_id', userId)
      .eq('account_id', accountId).eq(request.ideaId ? 'idea_id' : 'request_key', request.ideaId ?? requestKey).maybeSingle()) as
      { post_id: string; kind: string } | null
    if (existing?.kind === 'content') return { postId: existing.post_id }
    // The worker charges the trial atomically; this only spares a draft that could never be made.
    const trial = await trialCredits(userId)
    if (trial !== null && trial < 1) return { error: trialLimitMessage(locale) }
    const maxSlides = trial === null ? null : (await trialLimits()).maxSlides
    if (maxSlides !== null && request.slides > maxSlides) return { error: t('trialSlides', { count: maxSlides }) }
    const attachment = await readAttachment(isObject(input) ? input.attachment : null)
    if (attachment && 'error' in attachment) return attachment
    const attachmentRole = !attachment ? null : readAttachmentRole(isObject(input) ? input.attachmentRole : null)
      ?? (request.ideaId ? (await getIdea(userId, request.ideaId))?.attachment?.role : null) ?? null
    const attachmentPath = attachment ? await saveAttachment(userId, attachment) : null
    if (request.ideaId) await releaseFailedScript(userId, accountId, request.ideaId)
    const postId = await enqueueContentJob(userId, accountId, requestKey, request.ideaId, 'content', {
      request, script, attachmentPath, attachmentRole,
    }, locale)
    // A concurrent request may have won with a different attachment; remove only this unused upload.
    if (attachmentPath) {
      try {
        const job = await getContentJob(userId, postId)
        if (job && job.payload.attachmentPath !== attachmentPath) await removeAttachment(attachmentPath)
        else if (request.ideaId) await setIdeaAttachment(userId, request.ideaId, { path: attachmentPath, role: attachmentRole })
      } catch (error) { console.error('[buat] lampiran antrean gagal dibersihkan:', describeError(error)) }
    }
    return { postId }
  } catch (error) {
    if (error instanceof StorageFullError) return { error: storageFullMessage(await getLocale()) }
    if (error instanceof FileTooLargeError || error instanceof ContentError) return { error: error.message }
    console.error('[buat] konten gagal dibuat:', describeError(error))
    return { error: aiErrorMessage(error) }
  }
}

/** The owner's Coba lagi: the post's failed slides, or one of them, go back to the worker's queue. They were paid with the post. */
export async function retrySlidesAction(slideIds: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')

  const { userId } = await requireAccount()
  if (!Array.isArray(slideIds) || slideIds.length === 0 || slideIds.length > MAX_SLIDES || !slideIds.every(isUuid)) return t('message2')
  if (!(await hasStorageRoom(userId))) return storageFullMessage(await getLocale())
  try {
    const postIds = await postsOfSlides(userId, slideIds)
    let queued = 0
    try {
      for (const postId of postIds) await chargePostAgain(userId, postId)
      for (const slideId of slideIds) if (await retrySlide(userId, slideId)) queued += 1
    } finally {
      // Nothing waits for the worker, so nothing would give the credits back later.
      if (queued === 0) for (const postId of postIds) await returnPostCharge(userId, postId)
    }
    if (queued === 0) return t('message3')
  } catch (error) {
    if (error instanceof TrialLimitError) return trialLimitMessage(await getLocale())
    if (error instanceof AiLimitError) return error.message
    console.error('[buat] slide gagal diantrekan:', describeError(error))
    return t('message4')
  }
  refresh()
  return null
}

/** A carousel the image service made no picture of, back as its script: the idea to open, for a design without AI pictures. */
export async function reopenScriptAction(postId: unknown): Promise<{ ideaId: string } | { error: string }> {
  const t = await getTranslations('editor.contentActions')
  const { userId } = await requireAccount()
  if (!isUuid(postId)) return { error: t('message2') }
  try {
    const ideaId = await reopenAsScript(userId, postId)
    return ideaId ? { ideaId } : { error: t('message3') }
  } catch (error) {
    console.error('[buat] skrip gagal dibuka lagi:', describeError(error))
    return { error: t('message4') }
  }
}

/** Drops a waiting or failed slide from the post. */
export async function deleteSlideAction(slideId: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')

  const { userId } = await requireAccount()
  if (!isUuid(slideId)) return t('message2')
  try {
    if (!(await deleteUnfinishedSlide(userId, slideId))) return t('message5')
  } catch (error) {
    console.error('[buat] slide gagal dihapus:', describeError(error))
    return t('message6')
  }
  refresh()
  return null
}

/** Why a revision can't start, for the owner; the upgrade and storage dialogs open on the same words. */
async function editRefusal(error: unknown): Promise<string> {
  const t = await getTranslations('editor.contentActions')
  if (error instanceof AiLimitError) return error instanceof TrialLimitError ? trialLimitMessage(await getLocale()) : error.message
  if (error instanceof GenerationCancelled) return t('message11')
  if (error instanceof SlideEditError) return t(error.code === 'locked' ? 'message7' : 'message9')
  if (error instanceof StorageFullError) return storageFullMessage(await getLocale())
  if (error instanceof FileTooLargeError) return error.message
  console.error('[buat] revisi slide gagal diantrekan:', describeError(error))
  return t('editNotQueued')
}

/**
 * Queues the remake of one slide as the owner asked, with the image they attached, if any; the worker makes it
 * (processSlideEditJob). `operationId` is the click: sending it again, after a dropped connection, queues nothing new.
 */
export async function editSlideAction(input: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  const postId = isObject(input) ? input.postId : null
  const assetId = isObject(input) ? input.assetId : null
  const operationId = isObject(input) ? input.operationId : null
  if (!isUuid(postId) || !isUuid(assetId) || !isUuid(operationId)) return t('message2')
  const instruction = parseInstruction(isObject(input) ? input.instruction : null, locale)
  if (typeof instruction !== 'string') return instruction.error
  try {
    if (!(await hasStorageRoom(userId))) return storageFullMessage(locale)
    const attachment = await readAttachment(isObject(input) ? input.attachment : null)
    if (attachment && 'error' in attachment) return attachment.error
    await assertSlideEditAffordable(userId)
    const answer = await enqueueSlideEdit(userId, accountId, {
      id: operationId, postId, assetId, instruction, attachment,
      language: await getContentLanguage(userId, accountId, locale),
    })
    if (answer === 'busy') return t('editRunning')
    if (answer === 'cancelled') return t('message11')
  } catch (error) {
    return editRefusal(error)
  }
  refresh()
  return null
}

/** Coba lagi on a failed revision: the same instruction and attachment, as a new charge (the failed one was given back). */
export async function retrySlideEditAction(id: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')
  const { userId, accountId } = await requireAccount()
  if (!isUuid(id)) return t('message2')
  try {
    if (!(await hasStorageRoom(userId))) return storageFullMessage(await getLocale())
    await assertSlideEditAffordable(userId)
    if (await retrySlideEdit(userId, accountId, id) === 'busy') return t('editRunning')
  } catch (error) {
    return editRefusal(error)
  }
  refresh()
  return null
}

/**
 * Urungkan or Ulangi on an AI-edited slide: `targetAssetId` is the version the edit started from, or the one it drew.
 * Nothing is drawn or charged; the other version stays, so the owner can step back again.
 */
export async function restoreSlideVersionAction(input: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')
  const { userId } = await requireAccount()
  const postId = isObject(input) ? input.postId : null
  const assetId = isObject(input) ? input.assetId : null
  const targetAssetId = isObject(input) ? input.targetAssetId : null
  if (!isUuid(postId) || !isUuid(assetId) || !isUuid(targetAssetId) || assetId === targetAssetId) return t('message2')
  try {
    if (await restoreSlideVersion(userId, postId, assetId, targetAssetId) === 'busy') return t('editRunning')
  } catch (error) {
    if (error instanceof SlideEditError) return t(error.code === 'locked' ? 'message7' : 'message9')
    console.error('[buat] versi slide gagal dipulihkan:', describeError(error))
    return t('message4')
  }
  refresh()
  return null
}

/** Takes a failed revision off the editor; the slide stays as it is. */
export async function dismissSlideEditAction(id: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')
  const { userId } = await requireAccount()
  if (!isUuid(id)) return t('message2')
  try {
    await dismissSlideEdit(userId, id)
  } catch (error) {
    console.error('[buat] revisi gagal ditutup:', describeError(error))
    return t('message4')
  }
  refresh()
  return null
}

/** A caption changed as the owner asked. It only fills the editor, which saves it like typed text. */
export async function editCaptionAction(input: unknown): Promise<CaptionResult> {
  const t = await getTranslations('editor.contentActions')
  const locale = await getLocale()

  const { userId, accountId } = await requireAccount()
  const caption = captionOf(isObject(input) ? input.caption : null)
  if (lengthOf(caption) > CAPTION_MAX_LENGTH) return { error: t('message12') }
  const instruction = parseInstruction(isObject(input) ? input.instruction : null, locale)
  if (typeof instruction !== 'string') return instruction

  try {
    return { caption: await editCaption(userId, caption, instruction, await getContentLanguage(userId, accountId, locale)) }
  } catch (error) {
    console.error('[buat] edit caption gagal:', describeError(error))
    return { error: aiErrorMessage(error) }
  }
}

/** Ten new ideas from the brand kit, unlike the open ones and the newest posts. */
/** Cari ide, queued for the worker: the ideas arrive in the list even when the owner closes the page. */
export async function generateIdeasAction(): Promise<{ jobId: string } | { error: string }> {
  const t = await getTranslations('editor.contentActions')
  const locale = await getLocale()

  const { userId, accountId } = await requireAccount()
  try {
    const brand = await loadBrandContext(userId)
    if (!brand) return { error: t('message13') }
    return { jobId: await enqueueIdeaJob(userId, accountId, await getContentLanguage(userId, accountId, locale)) }
  } catch (error) {
    console.error('[buat] cari ide gagal diantrekan:', describeError(error))
    return { error: aiErrorMessage(error) }
  }
}

/** A search the button follows: the one given, or without an id the account's search still going (after a reload). */
export async function ideaJobAction(jobId?: unknown): Promise<IdeaJobState | null> {
  const { userId, accountId } = await requireAccount()
  if (jobId === undefined) return getActiveIdeaJob(userId, accountId)
  if (!isUuid(jobId)) return null
  return getIdeaJob(userId, accountId, jobId)
}

/** Open an idea's durable draft; explicit rewrites requeue only a finished/failed script job. */
export async function generateScriptAction(ideaId: unknown, density: unknown = null, rewrite = false, resize: unknown = null): Promise<ScriptResult> {
  const t = await getTranslations('editor.contentActions')
  const locale = await getLocale()

  const { userId, accountId } = await requireAccount()
  if (isProvisionalAccount(accountId)) return { error: instagramLoginMessage(locale) }
  if (!isUuid(ideaId)) return { error: t('message14') }
  // Only the fields the job needs, checked: it is stored as it is.
  let fit: { slides: number; text: string } | null = null
  if (resize !== null) {
    const { slides, text } = isObject(resize) ? resize : {}
    if (typeof slides !== 'number' || !Number.isInteger(slides) || slides < 1 || slides > MAX_SLIDES
      || typeof text !== 'string' || !text.trim() || text.length > SCRIPT_TEXT_MAX_LENGTH) return { error: t('scriptSize') }
    fit = { slides, text }
  }
  try {
    density ??= await getDensityDefault(userId, accountId)
    if (!isTextDensity(density)) return { error: t('message15') }
    const refused = await scriptRefused(userId, locale)
    if (refused) return { error: refused }
    const postId = await enqueueContentJob(userId, accountId, ideaId, ideaId, 'script', { density }, locale)
    if (rewrite) {
      unwrap(await db().from('content_jobs').update({ status: 'pending', payload: { density, language: await getContentLanguage(userId, accountId, locale), ...(fit && { resize: fit }) }, attempts: 0, error: null })
        .eq('post_id', postId).eq('user_id', userId).eq('account_id', accountId).eq('kind', 'script').in('status', ['ready', 'failed', 'cancelled']))
    }
    return { postId }
  } catch (error) {
    if (error instanceof ContentError) return { error: error.message }
    console.error('[buat] skrip gagal dibuat:', describeError(error))
    return { error: aiErrorMessage(error) }
  }
}

/** Why no more scripts are written for a free user: no carousel left to make, or this one's are used up. The worker asks again. */
async function scriptRefused(userId: string, locale: Locale): Promise<string | null> {
  const left = await trialScripts(userId)
  if (left === null || left > 0) return null
  const t = await getTranslations('editor.contentActions')
  return (await trialCredits(userId)) === 0 ? trialLimitMessage(locale) : t('scriptsUsed', { count: SCRIPTS_PER_CONTENT })
}

/**
 * "Tulis isi slide": a typed topic becomes an idea whose slides the worker writes, for the owner to check before anything
 * is drawn. A script pasted whole is kept as it is, without the AI. Answers with what Buat opens next.
 */
export async function startScriptAction(input: unknown): Promise<{ postId: string } | { ideaId: string } | { error: string }> {
  const t = await getTranslations('editor.contentActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  if (isProvisionalAccount(accountId)) return { error: instagramLoginMessage(locale) }
  const topic = isObject(input) && typeof input.topic === 'string' ? input.topic.replace(/\r\n/g, '\n').trim() : ''
  const parsed = isObject(input) && input.script != null ? parseScript(input.script, locale) : null
  if (parsed && 'error' in parsed) return parsed
  const first = parsed ? scriptHeadline(parsed.script[0]) : topic
  const title = truncate(first.split('\n', 1)[0].trim(), IDEA_MAX_LENGTH)
  if (!title) return { error: t('topicMissing') }
  let path: string | null = null
  try {
    const refused = parsed ? null : await scriptRefused(userId, locale)
    if (refused) return { error: refused }
    const role = readAttachmentRole(isObject(input) ? input.attachmentRole : null)
    const picture = await readPicture(isObject(input) ? input.attachment : null)
    if (picture && 'error' in picture) return picture
    path = picture ? await saveAttachment(userId, picture) : null
    const ideaId = await addBriefedIdea(userId, accountId, title, parsed || topic === title ? '' : truncate(topic, IDEA_BRIEF_MAX), null, path ? { path, role } : null)
    path = null
    if (!parsed) return await generateScriptAction(ideaId)
    const shown = role === 'show' && picture ? placeAttachedPhoto(parsed.script) : parsed.script
    await saveIdeaScript(userId, ideaId, await withMatchedPhotos(userId, accountId, shown, title))
    return { ideaId }
  } catch (error) {
    if (path) await removeAttachment(path)
    if (error instanceof StorageFullError) return { error: storageFullMessage(locale) }
    if (error instanceof FileTooLargeError) return { error: error.message }
    console.error('[buat] skrip baru gagal dimulai:', describeError(error))
    return { error: aiErrorMessage(error) }
  }
}

/** The photos a pasted script's slides would show; without the library the slides simply have none yet. */
async function withMatchedPhotos(userId: string, accountId: string, script: ScriptSlide[], topic: string): Promise<ScriptSlide[]> {
  try {
    return matchScriptPhotos(script, await listProductGroups(userId, accountId), topic)
  } catch (error) {
    console.error('[buat] foto untuk skrip gagal dipilih:', describeError(error))
    return script
  }
}

/** The picture beside an idea that has no carousel yet, kept with it so the script and Mimo see it after a reload too; without `image` only what it is for changes. */
export async function setIdeaPictureAction(input: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')
  const { userId } = await requireAccount()
  const { ideaId, image, role: asked } = isObject(input) ? input : {}
  const role = readAttachmentRole(asked)
  if (!isUuid(ideaId)) return t('message14')
  let path: string | null = null
  try {
    if (image === undefined) {
      const kept = (await getIdea(userId, ideaId))?.attachment
      if (kept && role) await setIdeaAttachment(userId, ideaId, { path: kept.path, role })
      return null
    }
    const picture = await readPicture(image)
    if (picture && 'error' in picture) return picture.error
    path = picture ? await saveAttachment(userId, picture) : null
    await setIdeaAttachment(userId, ideaId, path ? { path, role } : null)
    return null
  } catch (error) {
    if (path) await removeAttachment(path)
    if (error instanceof StorageFullError) return storageFullMessage(await getLocale())
    if (error instanceof FileTooLargeError) return error.message
    console.error('[buat] lampiran ide gagal disimpan:', describeError(error))
    return aiErrorMessage(error)
  }
}

/** Delete an abandoned draft and its queued work; generated assets stay in the library. */
export async function deleteDraftAction(postId: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')

  const { userId, accountId } = await requireAccount()
  if (!isUuid(postId)) return t('message16')
  try {
    const post = await getPost(userId, postId, accountId)
    if (!post) return t('message16')
    if (post.status === 'publishing' || post.threads?.status === 'publishing') {
      return t('message17')
    }
    const job = await getContentJob(userId, postId)
    if (job?.status === 'pending' || job?.status === 'running') {
      return t('message18')
    }
    if (!(await deletePost(userId, postId))) return t('message19')
    if (job?.payload.attachmentPath) {
      try { await removeUnusedAttachment(userId, job.payload.attachmentPath) }
      catch (error) { console.error('[buat] lampiran draft gagal dibersihkan:', describeError(error)) }
    }
  } catch (error) {
    console.error('[buat] draft gagal dihapus:', describeError(error))
    return t('message20')
  }
  refresh()
  return null
}

export async function retryContentJobAction(postId: string): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')

  const { userId, accountId } = await requireAccount()
  if (!isUuid(postId)) return t('message16')
  if (!(await hasStorageRoom(userId))) return storageFullMessage(await getLocale())
  try {
    unwrap(await db().from('content_jobs').update({ status: 'pending', error: null, attempts: 0 })
      .eq('post_id', postId).eq('user_id', userId).eq('account_id', accountId).in('status', ['failed', 'cancelled']))
    refresh()
    return null
  } catch { return t('message21') }
}

/** The owner's edits to an idea's script, saved as they type. */
export async function saveScriptAction(input: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')
  const locale = await getLocale()

  const IDEA_GONE = t('message22')

  const { userId } = await requireAccount()
  const ideaId = isObject(input) ? input.ideaId : null
  if (!isUuid(ideaId)) return t('message14')
  const parsed = parseScript(isObject(input) ? input.script : null, locale)
  if ('error' in parsed) return parsed.error
  try {
    if (!(await saveIdeaScript(userId, ideaId, parsed.script))) return IDEA_GONE
  } catch (error) {
    console.error('[buat] skrip gagal disimpan:', describeError(error))
    return t('message23')
  }
  return null
}

export async function deleteIdeaAction(id: unknown): Promise<ActionError> {
  const t = await getTranslations('editor.contentActions')

  const { userId } = await requireAccount()
  if (!isUuid(id)) return t('message14')
  try {
    await deleteIdea(userId, id)
  } catch (error) {
    console.error('[buat] ide gagal dihapus:', describeError(error))
    return t('message24')
  }
  refresh()
  return null
}

/**
 * The editor's autosave, keeping the post's status and schedule. Without `assetIds` only the caption changes: that also
 * works while a slide is being revised, whose new image a list of photos from before would drop. A post without an id is a
 * new draft from the owner's own photos.
 */
export async function saveContentAction(input: unknown): Promise<SaveResult> {
  const t = await getTranslations('editor.contentActions')

  const LOCKED = t('message7')

  const { userId } = await requireAccount()
  if (!isObject(input)) return { error: t('message25') }
  const caption = captionOf(input.caption)
  const assetIds = Array.isArray(input.assetIds) ? input.assetIds.filter(isUuid) : []
  const postId = input.postId === null ? null : isUuid(input.postId) ? input.postId : undefined
  if (postId === undefined) return { error: t('message26') }
  if (lengthOf(caption) > CAPTION_MAX_LENGTH) return { error: t('message27') }
  if (assetIds.length > MAX_MEDIA) return { error: t('message28') }

  try {
    if (postId === null) {
      return { postId: await savePost(userId, { id: null, caption, status: 'draft', scheduledAt: null, assetIds }, await getLocale()) }
    }
    const post = await getPost(userId, postId)
    if (!post) return { error: t('message26') }
    const job = await getContentJob(userId, postId)
    if (job && (job.kind === 'script' || job.status !== 'ready')) return { error: t('message29') }
    if (!isEditable(post)) return { error: LOCKED }
    if (await hasSlidesInProgress(userId, postId)) return { error: t('message30') }
    if (input.assetIds === undefined) return (await saveCaption(userId, post, caption)) ? { postId } : { error: LOCKED }
    const scheduled = post.status === 'scheduled'
    if (scheduled && assetIds.length === 0) {
      return { error: t('message31') }
    }
    await savePost(userId, {
      id: postId,
      caption,
      status: scheduled ? 'scheduled' : 'draft',
      scheduledAt: scheduled ? post.scheduledAt : null,
      assetIds,
    }, await getLocale())
    return { postId }
  } catch (error) {
    if (error instanceof PostLockedError) return { error: error.message }
    console.error('[buat] simpan otomatis gagal:', describeError(error))
    return { error: t('message32') }
  }
}
