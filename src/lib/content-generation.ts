import 'server-only'
import { aiErrorMessage, loadAccountBrandContext } from './ai'
import { listProductGroups } from './assets'
import { loadAttachment } from './attachments'
import { loadBoostSource } from './boost-job'
import { writeBoostScript } from './boost-script'
import { listReferenceOptions, listReferencePool } from './brand'
import { pickFirst, pickRandom, planReferenceImages, slideRoles } from './brand-options'
import { getConnectedAccountId } from './connection'
import { loadScriptSources, planContent, resizeRequest, writeScript } from './content-ai'
import { failContentJob, type ContentJob } from './content-jobs'
import { AUTO_PRODUCT, AUTO_REFERENCE, type ContentRequest } from './content-options'
import { describeError } from './errors'
import { contentAttemptActive, GenerationCancelled, watchGeneration } from './generation-cancellation'
import { getAccountIdea, getIdeaBrief } from './ideas'
import { postSource, recordPostOrigin } from './post-origins'
import { ContentError, createContentPost, type SlideReference } from './posts'
import type { ScriptSlide } from './script-check'
import { db, unwrap } from './supabase'
import { groupPacks, isPackReference, PACK_PREFIX, packTemplates, startingReference } from './template-options'
import { listTemplateBank } from './templates'

/** One durable job, with a lease so a restarted worker cannot overwrite another worker's result. */
export async function processContentJob(job: ContentJob): Promise<void> {
  let watch: Awaited<ReturnType<typeof watchGeneration>> | undefined
  try {
    const language = job.payload.language ?? job.payload.request?.language ?? 'id'
    if (!job.lease) throw new Error('job_not_claimed')
    watch = await watchGeneration(() => contentAttemptActive(job.post_id, job.lease!))
    if (await getConnectedAccountId(job.user_id) !== job.account_id) {
      throw new ContentError('Akun Instagram berubah. Sambungkan akun asal lalu coba lagi.')
    }
    const brand = await loadAccountBrandContext(job.user_id, job.account_id)
    if (job.kind === 'script') {
      const idea = job.idea_id ? await getAccountIdea(job.user_id, job.account_id, job.idea_id) : null
      if (!idea) throw new ContentError('Ide sudah dihapus.')
      const { resize } = job.payload
      const fit: [string?, { min: number; max: number }?] = resize ? [resizeRequest(resize), { min: resize.slides, max: resize.slides }] : []
      const store = async (script: ScriptSlide[]) => {
        await watch!.check()
        unwrap(await db().rpc('finish_script_job', { p_post_id: job.post_id, p_lease: job.lease, p_script: script }))
      }
      // A Boost FYP story is written from its article, as when its carousel is made in one go.
      const boost = idea.trendId && !resize ? await loadBoostSource(idea.trendId, language === 'en' ? 'en' : 'id', watch.signal) : null
      if (boost) {
        await watch.check()
        await writeBoostScript(job.user_id, idea.id, boost.story, brand, language, store, watch.signal, true)
        return
      }
      await writeScript(job.user_id, idea, store, job.payload.brief || await getIdeaBrief(job.user_id, idea.id), brand, watch.signal, job.payload.density, language, await loadScriptSources(job.user_id, job.account_id), ...fit)
      return
    }
    const request = job.payload.request
    if (!request) throw new Error('Permintaan konten kosong')
    const [references, listedProducts, attachment] = await Promise.all([
      chooseSlideReferences(job.user_id, job.account_id, request),
      request.productGroupId ? listProductGroups(job.user_id, job.account_id) : [],
      job.payload.attachmentPath ? loadAttachment(job.user_id, job.payload.attachmentPath) : null,
    ])
    const products = listedProducts
      .filter((product) => request.productGroupId === AUTO_PRODUCT || product.id === request.productGroupId)
      .map(({ id, title, description, photos }) => ({ id, title, description, photos }))
    if (request.productGroupId && request.productGroupId !== AUTO_PRODUCT && products.length === 0) {
      throw new ContentError('Produk tidak ditemukan.')
    }
    await watch.check()
    // A carousel that follows no design and no image of the owner's takes the Carousely pola (pola-gpt.ts).
    // Not in a picked style: the pola has one fixed layout, while a style brings its own look and layouts.
    const pola = request.slides > 1 && !attachment && !request.style && references.every((slide) => !slide.referenceImageId && !slide.example)
    // One that follows a template pack or the owner's own reference takes template mode (template-system.ts).
    const template = request.slides > 1 && !attachment && !pola && !request.style ? references : null
    let slides = 0
    await planContent(job.user_id, request, async (plan) => {
      await watch!.check()
      slides = plan.slides.length
      return createContentPost(job.user_id, request, plan, references, job.payload.attachmentPath ?? null,
        { postId: job.post_id, lease: job.lease! })
    }, products, attachment, job.payload.script ?? null, brand, watch.signal, language, pola, template)
    // The draft exists: where it came from is only analytics, so a failure here is logged, never the job's.
    await recordAiOrigin(job, slides).catch((error) => console.error('[analitik] asal draft gagal dicatat:', describeError(error)))
  } catch (error) {
    if (error instanceof GenerationCancelled) return
    console.error('[worker] draft gagal:', describeError(error))
    await failContentJob(job, error instanceof ContentError ? error.message : aiErrorMessage(error))
  } finally {
    watch?.stop()
  }
}

/**
 * Which design each slide follows, fixed when the post is made (post_slides keeps it, so retries and edits reuse it).
 * One group's images, or one template pack's cover, inner slide and CTA, so every slide follows the same design;
 * none for Tanpa, and for Otomatis without an own carousel, whose slides take the Carousely pola.
 */
async function chooseSlideReferences(userId: string, accountId: string, request: ContentRequest): Promise<SlideReference[]> {
  const roles = slideRoles(request.slides)
  const none = roles.map((role) => ({ role, referenceImageId: null, example: null }))
  let referenceId = request.referenceId
  if (!referenceId) return none
  if (referenceId === AUTO_REFERENCE) {
    referenceId = await pickStartingReference(userId, accountId)
    if (!referenceId) return none
  }
  if (isPackReference(referenceId)) {
    const packId = referenceId.slice(PACK_PREFIX.length)
    const pack = groupPacks(await listTemplateBank()).find((item) => item.id === packId)
    if (!pack) throw new ContentError('Template desain tidak ditemukan. Pilih acuan lain.')
    const examples = packTemplates(pack, roles)
    return roles.map((role, index) => ({ role, referenceImageId: null, example: examples[index] }))
  }
  const pool = await listReferencePool(userId, accountId, referenceId)
  if (pool.length === 0) throw new ContentError('Referensi brand tidak ditemukan.')
  const images = planReferenceImages(pool, roles, pickFirst)
  return roles.map((role, index) => ({ role, referenceImageId: images[index], example: null }))
}

/**
 * The Acuan of a post that came without one chosen (Mimo's bulk posts, a composer whose panel did not load): an own
 * Instagram carousel, else '' (the Carousely pola), also when the references can't be read.
 */
async function pickStartingReference(userId: string, accountId: string): Promise<string> {
  try {
    return startingReference(await listReferenceOptions(userId, accountId), pickRandom)
  } catch (error) {
    console.error('[konten] acuan awal gagal dipilih, lanjut tanpa acuan:', describeError(error))
    return ''
  }
}

/** A Desain AI draft's origin: manual, Boost or a sales moment, by its idea. */
async function recordAiOrigin(job: ContentJob, slides: number): Promise<void> {
  const idea = job.idea_id ? await getAccountIdea(job.user_id, job.account_id, job.idea_id) : null
  const brief = idea ? await getIdeaBrief(job.user_id, idea.id) : ''
  await recordPostOrigin({ postId: job.post_id, userId: job.user_id, mode: 'ai', source: idea ? postSource(idea, brief) : 'manual',
    trendIdeaId: idea?.trendId ?? null, slideCount: slides, photoAi: slides })
}
