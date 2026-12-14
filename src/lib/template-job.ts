import 'server-only'
import sharp from 'sharp'
import { templateSet } from '@/content/templates'
import { aiErrorMessage, loadAccountBrandContext, runLogged } from './ai'
import { createAsset, listSlotPhotos, loadAssetBytes } from './assets'
import { aiTemplateCost } from './billing-options'
import { getBillingCatalog } from './billing-catalog'
import { getBrandKit } from './brand'
import { getConnectedAccountId, getConnection } from './connection'
import { loadScriptSources, writeScript } from './content-ai'
import { failContentJob, type ContentJob } from './content-jobs'
import { walkNodes, type DesignDoc } from './design-doc'
import { describeError } from './errors'
import { contentAttemptActive, GenerationCancelled, watchGeneration } from './generation-cancellation'
import { getAccountIdea, getIdeaBrief, saveIdeaScript } from './ideas'
import { IMAGE_FORMATS } from './image-options'
import { generateImage } from './nine-router'
import { ContentError, savePost } from './posts'
import { deleteUnused, finishAutoLayers } from './slide-layers'
import { db, unwrap } from './supabase'
import { applyBrandColors, brandTint } from './template-brand'
import { applyTemplateFill, creditSource, planTemplateFill } from './template-fill'
import { fillTemplateText, TEMPLATE_CAPTION_MAX } from './template-fill-ai'
import { photoSlotIds, pickSlotPhotos, placePagePhotos } from './template-photos'
import { newsSource } from './template-pick'
import { parseTemplateRequest, slotPhotoPrompt } from './template-job-options'
import { renderTemplatePages, type RenderedSlide } from './template-render'

/** At most this many AI photos are drawn at once for one post. */
const PHOTO_SLOTS = 3

async function drawSlotPhoto(job: ContentJob, prompt: string, square: boolean, signal: AbortSignal, locale: 'id' | 'en'): Promise<string> {
  const format = square ? '1:1' : '4:5'
  // Paid with the post (fillTemplateText's cost), as a Desain AI post's images are: logged at no charge.
  const b64 = await runLogged(job.user_id, 'content_slide', { purpose: 'template_photo', postId: job.post_id, prompt },
    () => generateImage({ prompt, size: IMAGE_FORMATS[format].size, images: [] }, undefined, signal), { logOutput: () => null })
  const { data, info } = await sharp(Buffer.from(b64, 'base64')).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true })
  const asset = await createAsset(job.user_id, new Blob([new Uint8Array(data)], { type: 'image/jpeg' }), info.width, info.height,
    { accountId: job.account_id, origin: 'ai', layer: true, locale })
  return asset.id
}

async function saveSlides(job: ContentJob, caption: string, slides: RenderedSlide[], locale: 'id' | 'en'): Promise<void> {
  const stored: string[] = []
  const made: { full: string; background: string }[] = []
  const blob = (bytes: Buffer) => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })
  try {
    for (const slide of slides) {
      const { width, height } = slide.doc
      const full = await createAsset(job.user_id, blob(slide.full), width, height, { accountId: job.account_id, origin: 'upload', locale })
      stored.push(full.id)
      // The background is the slide's own layer image: kept out of Aset, like every other layer picture.
      const background = await createAsset(job.user_id, blob(slide.background), width, height,
        { accountId: job.account_id, origin: 'upload', layer: true, locale })
      stored.push(background.id)
      made.push({ full: full.id, background: background.id })
    }
    await savePost(job.user_id, { id: job.post_id, caption, status: 'draft', scheduledAt: null, assetIds: made.map(slide => slide.full) }, locale)
    stored.length = 0
  } catch (error) {
    if (stored.length) await deleteUnused(job.user_id, stored)
    throw error
  }
  // The slides exist now: one whose layers fail to attach stays a flat slide, which still edits like any other.
  for (const [index, slide] of made.entries()) {
    try {
      await finishAutoLayers(job.user_id, { postId: job.post_id, assetId: slide.full, baseAssetId: slide.background, doc: slides[index].doc })
    } catch (error) {
      console.error('[template] lapisan slide template gagal dipasang:', describeError(error))
      await deleteUnused(job.user_id, [slide.background])
    }
  }
}

/**
 * A Template Carousely post, made in the worker so the owner may leave: the idea's script (written first when it
 * has none), the template's text boxes and caption by one charged AI request, the owner's Aset photos where they fit,
 * AI photos for the other slots (not for news: those wait for an official photo), the brand's colours, then every
 * page drawn and saved as editable slides of the job's draft.
 */
export async function processTemplateJob(job: ContentJob): Promise<void> {
  let watch: Awaited<ReturnType<typeof watchGeneration>> | undefined
  try {
    if (!job.lease) throw new Error('job_not_claimed')
    watch = await watchGeneration(() => contentAttemptActive(job.post_id, job.lease!))
    const request = parseTemplateRequest(job.payload.template)
    if (!request) throw new ContentError('Template tidak ditemukan. Pilih template lain.')
    const set = templateSet(request.slug)!
    if (await getConnectedAccountId(job.user_id) !== job.account_id) {
      throw new ContentError('Akun Instagram berubah. Sambungkan akun asal lalu coba lagi.')
    }
    const idea = job.idea_id ? await getAccountIdea(job.user_id, job.account_id, job.idea_id) : null
    if (!idea) throw new ContentError('Ide sudah dihapus.')
    const language = job.payload.language ?? 'id'
    const locale = language === 'en' ? 'en' : 'id'
    const [brand, brief, connection, library, kit] = await Promise.all([
      loadAccountBrandContext(job.user_id, job.account_id),
      getIdeaBrief(job.user_id, idea.id),
      getConnection(job.user_id),
      // Without the library the slots go to AI or stay empty; the post goes on.
      listSlotPhotos(job.user_id, job.account_id).catch((error) => {
        console.error('[template] foto aset gagal dibaca:', describeError(error))
        return []
      }),
      getBrandKit(job.user_id, job.account_id),
    ])
    let script = job.payload.script ?? idea.script
    const wroteScript = !script
    if (!script) {
      await watch.check()
      script = await writeScript(job.user_id, idea, async (written) => {
        await watch!.check()
        if (!(await saveIdeaScript(job.user_id, idea.id, written))) throw new ContentError('Ide sudah dihapus.')
      }, job.payload.brief || brief, brand, watch.signal, job.payload.density, language,
      await loadScriptSources(job.user_id, job.account_id))
    }
    await watch.check()

    const plan = planTemplateFill(set.doc, script.length, { handle: connection?.username ?? '', brand: brand?.name ?? '' })
    const scriptText = `${idea.title}\n${script.map(slide => `${slide.title}\n${slide.body}`).join('\n')}`
    const own = pickSlotPhotos(applyTemplateFill(set.doc, plan, {}), library, scriptText)
    const source = newsSource(brief)
    // A news story's slot waits for an official photo the owner uploads, never a made-up picture of the event.
    const wanted = request.aiPhotos && !source
      ? plan.pages.flatMap((_, page) => photoSlotIds(set.doc, plan.pages[page]).filter(id => !own[page]?.[id]).map(id => ({ page, id })))
      : []
    // With AI photos the post costs half a Desain AI post of its length; the script written above is part of that.
    const rates = wanted.length ? (await getBillingCatalog()).catalog.rates : null
    const cost = rates ? Math.max(rates.content, aiTemplateCost(script.length, rates) - (wroteScript ? rates.content_script : 0)) : undefined
    const written = plan.slots.length || wanted.length
      ? await fillTemplateText(job.user_id, { ideaId: idea.id, template: set.slug, photos: wanted.length }, script, plan.slots, brand, cost)
      : { texts: {}, caption: '' }
    const label = locale === 'en' ? 'Source' : 'Sumber'
    let doc: DesignDoc = applyTemplateFill(set.doc, plan, source ? creditSource(plan, written.texts, source, label) : written.texts)
    let caption = written.caption
    if (source && !caption.toLowerCase().includes(source.toLowerCase())) {
      caption = `${caption.trim()}\n\n${label}: ${source}`.trim().slice(0, TEMPLATE_CAPTION_MAX)
    }
    await watch.check()

    for (let start = 0; start < wanted.length; start += PHOTO_SLOTS) {
      await Promise.all(wanted.slice(start, start + PHOTO_SLOTS).map(async ({ page, id }) => {
        const node = walkNodes(doc.pages[page].children).find(child => child.id === id)
        const square = node ? node.size.width / Math.max(1, node.size.height) > 0.9 : false
        try {
          const assetId = await drawSlotPhoto(job, slotPhotoPrompt(idea.title, script![page] ?? script![0]), square, watch!.signal, locale)
          own[page] = { ...own[page], [id]: assetId }
        } catch (error) {
          if (watch!.signal.aborted) throw error
          // The slot stays empty with its "Tambah foto" mark; the post is not lost for one picture.
          console.error('[template] foto AI gagal dibuat:', describeError(error))
        }
      }))
      await watch.check()
    }

    const tint = request.original ? null : brandTint(kit.colors ?? [])
    doc = placePagePhotos(tint ? applyBrandColors(doc, set.slug, tint).doc : doc, own)
    const slides = await renderTemplatePages(doc, own, id => loadAssetBytes(job.user_id, id))
    await watch.check()
    await saveSlides(job, caption, slides, locale)
    const empty = doc.pages.reduce((count, _, page) => count + photoSlotIds(doc, page).filter(id => !own[page]?.[id]).length, 0)
    unwrap(await db().from('content_jobs').update({ status: 'ready', lease: null, error: null,
      payload: { ...job.payload, script, result: { emptyPhotos: empty } } })
      .eq('post_id', job.post_id).eq('lease', job.lease).eq('status', 'running'))
  } catch (error) {
    if (error instanceof GenerationCancelled) return
    console.error('[worker] template gagal:', describeError(error))
    await failContentJob(job, error instanceof ContentError ? error.message : aiErrorMessage(error))
  } finally {
    watch?.stop()
  }
}
