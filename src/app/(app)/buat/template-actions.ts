'use server'

import { getLocale, getTranslations } from 'next-intl/server'
import { revalidatePath } from 'next/cache'
import { templateSet } from '@/content/templates'
import { aiErrorMessage, loadAccountBrandContext } from '@/lib/ai'
import { createAsset, InvalidImageError, listSlotPhotos } from '@/lib/assets'
import { requireAccount } from '@/lib/auth'
import { getConnection } from '@/lib/connection'
import type { DesignDoc } from '@/lib/design-doc'
import { describeError } from '@/lib/errors'
import { IDEA_MAX_LENGTH } from '@/lib/content-ai'
import { addBriefedIdea, getAccountIdea, getIdeaBrief } from '@/lib/ideas'
import { docAssetIds, parseLayerDoc, type LayerDoc } from '@/lib/layer-doc'
import { isUuid } from '@/lib/params'
import { getPost, PostLockedError, savePost } from '@/lib/posts'
import { parseScript } from '@/lib/script-options'
import { deleteUnused, finishAutoLayers, ownsAssets } from '@/lib/slide-layers'
import { hasSlidesInProgress } from '@/lib/slides'
import { FileTooLargeError, StorageFullError } from '@/lib/storage-quota'
import { applyTemplateFill, creditSource, planTemplateFill } from '@/lib/template-fill'
import { fillTemplateText, TEMPLATE_CAPTION_MAX } from '@/lib/template-fill-ai'
import { pickSlotPhotos } from '@/lib/template-photos'
import { newsSource } from '@/lib/template-pick'
import { fileTooLargeMessage, storageFullMessage } from '@/lib/storage-quota-options'

/** Instagram's carousel limit, as save_post enforces it. */
const MAX_POST_MEDIA = 10
const EDITABLE_STATUSES = new Set(['draft', 'scheduled', 'failed', 'cancelled'])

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
      if (!EDITABLE_STATUSES.has(post.status) || post.isLocked) return { error: t('locked') }
      if (await hasSlidesInProgress(userId, target)) return { error: t('busy') }
      if (post.media.length + docs.length > MAX_POST_MEDIA) return { error: t('tooManySlides', { count: MAX_POST_MEDIA }) }
    }
    const slides: { full: string; background: string }[] = []
    for (const [index, doc] of docs.entries()) {
      const full = await createAsset(userId, fulls[index] as Blob, width, height, { accountId, origin: 'upload', locale })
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

/**
 * "Isi desain otomatis": the idea's script (as the composer shows it, so an edit not yet saved counts; checked like
 * createContentAction's) poured into a template set. One charged AI request writes every text box marked for AI and
 * the caption; the owner's handle and brand replace the demo's. Returns the filled pages for the browser to draw and
 * store (templateSlidesAction); photo slots stay empty for the owner's own pictures.
 */
export async function fillTemplateAction(input: { ideaId: unknown; slug: unknown; script: unknown }): Promise<{ doc: DesignDoc; caption: string; photos: Record<string, string> } | { error: string }> {
  const t = await getTranslations('editor.templates')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  const set = typeof input.slug === 'string' ? templateSet(input.slug) : null
  if (!isUuid(input.ideaId) || !set) return { error: t('fillMissing') }
  const parsed = parseScript(input.script, locale)
  if ('error' in parsed) return parsed
  try {
    const [idea, connection, brand, photos, brief] = await Promise.all([
      getAccountIdea(userId, accountId, input.ideaId), getConnection(userId), loadAccountBrandContext(userId, accountId),
      // Without the library the slots stay empty for the owner; the fill itself goes on.
      listSlotPhotos(userId, accountId).catch((error) => {
        console.error('[template] foto aset gagal dibaca:', describeError(error))
        return []
      }),
      getIdeaBrief(userId, input.ideaId),
    ])
    if (!idea) return { error: t('fillMissing') }
    const plan = planTemplateFill(set.doc, parsed.script.length, { handle: connection?.username ?? '', brand: brand?.name ?? '' })
    const written = plan.slots.length
      ? await fillTemplateText(userId, { ideaId: idea.id, template: set.slug }, parsed.script, plan.slots, brand)
      : { texts: {}, caption: '' }
    const texts = written.texts
    let caption = written.caption
    // A news idea credits its outlet on the last slide and in the caption, whatever the AI wrote.
    const source = newsSource(brief)
    const label = locale === 'en' ? 'Source' : 'Sumber'
    const doc = applyTemplateFill(set.doc, plan, source ? creditSource(plan, texts, source, label) : texts)
    if (source && !caption.toLowerCase().includes(source.toLowerCase())) {
      caption = `${caption.trim()}\n\n${label}: ${source}`.trim().slice(0, TEMPLATE_CAPTION_MAX)
    }
    const scriptText = parsed.script.map((slide) => `${slide.title}\n${slide.body}`).join('\n')
    return { doc, caption, photos: pickSlotPhotos(doc, photos, `${idea.title}\n${scriptText}`) }
  } catch (error) {
    console.error('[template] isi template dari skrip gagal:', describeError(error))
    return { error: aiErrorMessage(error) }
  }
}

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`)

/**
 * A topic typed in Buat with Template chosen: it becomes one of the account's ideas, so its script is written and
 * kept like any idea's, and the template is filled from that script. A long request keeps its whole text as the facts.
 */
export async function startTopicIdeaAction(topic: unknown): Promise<{ ideaId: string } | { error: string }> {
  const t = await getTranslations('editor.templates')
  const { userId, accountId } = await requireAccount()
  const text = typeof topic === 'string' ? topic.replace(/\r\n/g, '\n').trim() : ''
  if (!text) return { error: t('topicMissing') }
  const title = clip(text.split('\n', 1)[0].trim(), IDEA_MAX_LENGTH)
  try {
    return { ideaId: await addBriefedIdea(userId, accountId, title, text === title ? '' : clip(text, 2000)) }
  } catch (error) {
    console.error('[template] ide dari topik gagal dibuat:', describeError(error))
    return { error: t('failed') }
  }
}
