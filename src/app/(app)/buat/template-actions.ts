'use server'

import { getLocale, getTranslations } from 'next-intl/server'
import { revalidatePath } from 'next/cache'
import { trialCredits } from '@/lib/ai'
import { createAsset, InvalidImageError } from '@/lib/assets'
import { requireAccount } from '@/lib/auth'
import { readAttachmentRole } from '@/lib/attachment-options'
import { readPhotoAttachment, removeAttachment, saveAttachment } from '@/lib/attachments'
import { trialLimitMessage } from '@/lib/billing-options'
import { isProvisionalAccount } from '@/lib/connection'
import { IDEA_MAX_LENGTH } from '@/lib/content-ai'
import { enqueueContentJob, getContentJob, getContentJobByKey, releaseFailedScript } from '@/lib/content-jobs'
import { isTextDensity } from '@/lib/density-options'
import { describeError } from '@/lib/errors'
import { addBriefedIdea, getIdea, setIdeaAttachment } from '@/lib/ideas'
import { instagramLoginMessage } from '@/lib/instagram-login'
import { docAssetIds, parseLayerDoc, type LayerDoc } from '@/lib/layer-doc'
import { isUuid } from '@/lib/params'
import { countTemplateSwap } from '@/lib/post-origins'
import { isEditable } from '@/lib/post-status'
import { getPost, PostLockedError, savePost } from '@/lib/posts'
import { parseScript } from '@/lib/script-options'
import { deleteUnused, finishAutoLayers, ownsAssets } from '@/lib/slide-layers'
import { hasSlidesInProgress } from '@/lib/slides'
import { FileTooLargeError, hasStorageRoom, StorageFullError } from '@/lib/storage-quota'
import { TEMPLATE_CAPTION_MAX } from '@/lib/template-fill-ai'
import { parseTemplateRequest } from '@/lib/template-job-options'
import { photoSlotIds } from '@/lib/template-photos'
import { templateSet } from '@/content/templates'
import { fileTooLargeMessage, storageFullMessage } from '@/lib/storage-quota-options'

/** Instagram's carousel limit, as save_post enforces it. */
const MAX_POST_MEDIA = 10

/**
 * Template pages as editable slides. FormData: for each slide in order `full` (the page drawn, JPEG), `background`
 * (the page's own fill, JPEG) and `doc` (its LayerDoc JSON, all of one size); optional `postId` appends them to that
 * post, else they become a new draft, with `caption` when given (a template filled from a script). Each slide shows `full` and opens in Edit desain as its layers over `background`.
 */
export async function templateSlidesAction(form: FormData): Promise<{ postId: string; assetIds: string[] } | { error: string }> {
  const t = await getTranslations('editor.layerActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  const fulls = form.getAll('full')
  const backgrounds = form.getAll('background')
  const raws = form.getAll('doc')
  const target = form.get('postId')
  const caption = form.get('caption') ?? ''
  if (target !== null && !isUuid(target)) return { error: t('invalid') }
  if (typeof caption !== 'string' || caption.length > TEMPLATE_CAPTION_MAX) return { error: t('invalid') }
  if (fulls.length === 0 || fulls.length > MAX_POST_MEDIA || backgrounds.length !== fulls.length || raws.length !== fulls.length
    || ![...fulls, ...backgrounds].every(file => file instanceof Blob)) return { error: t('invalid') }
  const docs: LayerDoc[] = []
  for (const raw of raws) {
    if (typeof raw !== 'string' || raw.length > 1_000_000) return { error: t('badDoc') }
    let value: unknown
    try { value = JSON.parse(raw) } catch { return { error: t('badDoc') } }
    const parsed = parseLayerDoc(value)
    if ('error' in parsed) return { error: t('badDoc') }
    docs.push(parsed.doc)
  }
  const { width, height } = docs[0]
  if (docs.some(doc => doc.width !== width || doc.height !== height)) return { error: t('badDoc') }

  const stored: string[] = []
  try {
    if (!(await ownsAssets(userId, accountId, docs.flatMap(docAssetIds)))) return { error: t('badImage') }
    const post = target ? await getPost(userId, target, accountId) : null
    if (target) {
      if (!post) return { error: t('notFound') }
      if (!isEditable(post)) return { error: t('locked') }
      if (await hasSlidesInProgress(userId, target)) return { error: t('busy') }
      if (post.media.length + docs.length > MAX_POST_MEDIA) return { error: t('tooManySlides', { count: MAX_POST_MEDIA }) }
    }
    const slides: { full: string; background: string }[] = []
    for (const [index, doc] of docs.entries()) {
      // A result, not an upload: Aset shows it under Hasil AI, as the worker's template slides (template-job.ts).
      const full = await createAsset(userId, fulls[index] as Blob, width, height, { accountId, origin: 'ai', locale })
      stored.push(full.id)
      // The background is the slide's own layer image: kept out of Aset, like every other layer picture.
      const background = await createAsset(userId, backgrounds[index] as Blob, doc.width, doc.height, { accountId, origin: 'upload', layer: true, locale })
      stored.push(background.id)
      slides.push({ full: full.id, background: background.id })
    }
    const added = slides.map(slide => slide.full)
    const postId = await savePost(userId, post
      ? { id: post.id, caption: post.caption, status: post.status === 'scheduled' ? 'scheduled' : 'draft',
        scheduledAt: post.status === 'scheduled' ? post.scheduledAt : null, assetIds: [...post.media.map(item => item.assetId), ...added] }
      : { id: null, caption, status: 'draft', scheduledAt: null, assetIds: added }, locale)
    stored.length = 0
    // The slides exist now: one whose layers fail to attach stays a flat slide, which still edits like any other.
    for (const [index, slide] of slides.entries()) {
      try {
        await finishAutoLayers(userId, { postId, assetId: slide.full, baseAssetId: slide.background, doc: docs[index] })
      } catch (error) {
        console.error('[template] lapisan slide template gagal dipasang:', describeError(error))
        await deleteUnused(userId, [slide.background])
      }
    }
    revalidatePath('/buat', 'layout')
    return { postId, assetIds: added }
  } catch (error) {
    if (stored.length) await deleteUnused(userId, stored)
    if (error instanceof StorageFullError) return { error: storageFullMessage(locale) }
    if (error instanceof FileTooLargeError) return { error: fileTooLargeMessage(locale) }
    if (error instanceof InvalidImageError || error instanceof PostLockedError) return { error: error.message }
    console.error('[template] slide template gagal dibuat:', describeError(error))
    return { error: t('saveFailed') }
  }
}

/** "Ganti template" on a slide, counted for the draft → posted analytics. Never fails the edit. */
export async function countTemplateSwapAction(postId: unknown): Promise<void> {
  const { userId } = await requireAccount()
  if (isUuid(postId)) await countTemplateSwap(userId, postId)
}

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`)

/**
 * Buat in Template mode: the draft and its job are saved here and the worker does the rest (script when the idea has
 * none, the template's text, Aset or AI photos, the pages drawn), so the owner may leave the page. A typed topic
 * becomes one of the account's ideas first; a long request keeps its whole text as the facts.
 */
export async function startTemplateAction(input: {
  requestKey: unknown; ideaId: unknown; topic: unknown; slug: unknown; original: unknown; density: unknown; script: unknown
  /** A ready palette for this post instead of the brand's colours; null for the brand's. */
  palette?: unknown
  /** For the analytics: "Biar AI pilih" or the owner's own pick, and the credits the button showed. */
  pickedBy?: unknown; creditsShown?: unknown
  /** The composer's image (a data URL): the photo of the template's cover. */
  attachment?: unknown
  /** What the owner said that image is for. */
  attachmentRole?: unknown
}): Promise<{ postId: string } | { error: string }> {
  const t = await getTranslations('editor.templates')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  const template = parseTemplateRequest({ slug: input.slug, original: input.original, aiPhotos: true, palette: input.palette,
    pickedBy: input.pickedBy, creditsShown: input.creditsShown })
  if (!isUuid(input.requestKey) || !template || (input.ideaId !== null && !isUuid(input.ideaId))) return { error: t('fillMissing') }
  const requestKey = input.requestKey
  const scripted = input.script == null ? null : parseScript(input.script, locale)
  if (scripted && 'error' in scripted) return scripted
  const density = isTextDensity(input.density) ? input.density : undefined
  try {
    // A second press of the same Buat returns its draft instead of a second idea.
    const sent = await getContentJobByKey(userId, accountId, requestKey)
    if (sent) return { postId: sent.post_id }
    if (isProvisionalAccount(accountId)) return { error: instagramLoginMessage(locale) }
    if (!(await hasStorageRoom(userId))) return { error: storageFullMessage(locale) }
    // The worker charges the trial atomically; this only spares a draft that could never be made.
    const trial = await trialCredits(userId)
    if (trial !== null && trial < 1) return { error: trialLimitMessage(locale) }
    // A set without a photo on its cover has no place for it; Buat says so beside the image.
    const photo = photoSlotIds(templateSet(template.slug)!.doc).length ? await readPhotoAttachment(input.attachment) : null
    if (photo && 'error' in photo) return photo
    let ideaId = input.ideaId
    if (ideaId === null) {
      const text = typeof input.topic === 'string' ? input.topic.replace(/\r\n/g, '\n').trim() : ''
      if (!text) return { error: t('topicMissing') }
      const title = clip(text.split('\n', 1)[0].trim(), IDEA_MAX_LENGTH)
      ideaId = await addBriefedIdea(userId, accountId, title, text === title ? '' : clip(text, 2000))
    }
    const attachmentRole = photo ? readAttachmentRole(input.attachmentRole) ?? (await getIdea(userId, ideaId))?.attachment?.role ?? null : null
    const attachmentPath = photo ? await saveAttachment(userId, photo) : null
    await releaseFailedScript(userId, accountId, ideaId)
    const postId = await enqueueContentJob(userId, accountId, requestKey, ideaId, 'content',
      { template, script: scripted?.script, density, ...(attachmentPath ? { attachmentPath, attachmentRole } : {}) }, locale)
    // The same Buat sent twice at once keeps the first one's image; this one is unused.
    if (attachmentPath) {
      try {
        const job = await getContentJob(userId, postId)
        if (job && job.payload.attachmentPath !== attachmentPath) await removeAttachment(attachmentPath)
        else await setIdeaAttachment(userId, ideaId, { path: attachmentPath, role: attachmentRole })
      } catch (error) { console.error('[template] lampiran antrean gagal dibersihkan:', describeError(error)) }
    }
    revalidatePath('/buat', 'layout')
    return { postId }
  } catch (error) {
    if (error instanceof StorageFullError) return { error: storageFullMessage(locale) }
    // The idea's script is still being written in another tab: Buat waits for it.
    if (describeError(error).includes('script_not_ready')) return { error: t('scriptWriting') }
    console.error('[template] template gagal diantrekan:', describeError(error))
    return { error: t('failed') }
  }
}
