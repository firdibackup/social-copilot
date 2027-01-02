import 'server-only'
import sharp from 'sharp'
import { templateSet } from '@/content/templates'
import { aiErrorMessage, loadAccountBrandContext, runLogged } from './ai'
import { createAsset, listSlotPhotos, loadAssetBytes, loadAssetsByIds } from './assets'
import { loadAttachment, removeUnusedAttachment } from './attachments'
import { aiTemplateCost } from './billing-options'
import { getBillingCatalog } from './billing-catalog'
import { getBrandKit } from './brand'
import { postColors } from './brand-presets'
import { getAppSettings, writerModel } from './app-settings'
import { sourceAndDay } from './boost-article'
import { loadBoostSource, makeBoostCover, storeCover, type BoostCover } from './boost-job'
import { addBadge, addSourceLine, badgeSpot, boostScriptText, markOpinion, pageFont, textCardPage } from './boost-layout'
import { withoutPhotos } from './empty-photo'
import { fetchNewsPhoto } from './boost-photo'
import { opinionIndex, writeBoostScript } from './boost-script'
import { planVisuals } from './boost-visual'
import { getConnectedAccountId, getConnection } from './connection'
import { loadScriptSources, writeScript } from './content-ai'
import { loadIdeaPicture } from './content-generation'
import { failContentJob, type ContentJob } from './content-jobs'
import { walkNodes, type DesignDoc, type DesignPage } from './design-doc'
import { describeError } from './errors'
import { contentAttemptActive, GenerationCancelled, watchGeneration } from './generation-cancellation'
import { getAccountIdea, getIdeaBrief, saveIdeaScript } from './ideas'
import { generateImage } from './nine-router'
import { recordPostOrigin, postSource, type PostOrigin } from './post-origins'
import { ContentError, savePost } from './posts'
import { clip, type ScriptSlide } from './script-options'
import { deleteUnused, finishAutoLayers } from './slide-layers'
import { ATTACHED_PHOTO, fillPhotoPlaces } from './slide-photos'
import { db, unwrap } from './supabase'
import { applyBrandColors, brandTint } from './template-brand'
import { applyTemplateFill, approvedText, creditSource, dropEmptyBoxes, englishFixedWords, ownHandles, plainPages, planTemplateFill, type FillOwner } from './template-fill'
import { fillTemplateText, TEMPLATE_CAPTION_MAX } from './template-fill-ai'
import { fillSpots, photoSlotIds, photoSpots, pickSlotPhotos, placePagePhotos, settledPhotos, spreadPhotos } from './template-photos'
import { AUTO_SLIDES, newsSource } from './template-pick'
import { boostIllustrationPrompt, parseTemplateRequest, slotPhotoPrompt, slotShape, type SlotShape } from './template-job-options'
import { renderTemplatePages, type RenderedSlide } from './template-render'

/** At most this many AI pictures are drawn at once for one post. */
const PHOTO_SLOTS = 4
/** What the image model is asked for, by the slot's shape; the slot crops it. */
const SHAPE_SIZES: Record<SlotShape, string> = { wide: '1536x1024', square: '1024x1024', tall: '1088x1360' }

/** One picture by the image model. Paid with the post (fillTemplateText's cost), as a Desain AI post's images are: logged at
 * no charge. Asked for once, not queued like a slide: when one channel fails, the next one draws it. */
async function drawPicture(job: ContentJob, input: { prompt: string; size: string; images: string[] }, purpose: string, signal: AbortSignal): Promise<Buffer> {
  const b64 = await runLogged(job.user_id, 'content_slide', { purpose, postId: job.post_id, prompt: input.prompt },
    () => generateImage({ ...input, group: job.post_id, everyChannel: true }, undefined, signal), { logOutput: () => null })
  return Buffer.from(b64, 'base64')
}

/** The image the owner attached in Buat, as a layer picture of this post. */
/** Which of `ids` still are the account's photos: most are in the library already read, an older one is looked up. */
async function usableAssets(userId: string, ids: string[], library: readonly { id: string }[]): Promise<Set<string>> {
  const known = new Set(library.map(photo => photo.id))
  const missing = ids.filter(id => id !== ATTACHED_PHOTO && !known.has(id))
  return new Set([...known, ...(await loadAssetsByIds(userId, missing)).map(asset => asset.id)])
}

async function storeAttached(job: ContentJob, dataUrl: string, locale: 'id' | 'en'): Promise<string> {
  const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
  const { width, height } = await sharp(bytes).metadata()
  const asset = await createAsset(job.user_id, new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), width, height,
    { accountId: job.account_id, origin: 'upload', layer: true, locale })
  return asset.id
}

async function drawSlotPhoto(job: ContentJob, prompt: string, shape: SlotShape, signal: AbortSignal, locale: 'id' | 'en'): Promise<string> {
  const drawn = await drawPicture(job, { prompt, size: SHAPE_SIZES[shape], images: [] }, 'template_photo', signal)
  const { data, info } = await sharp(drawn).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true })
  const asset = await createAsset(job.user_id, new Blob([new Uint8Array(data)], { type: 'image/jpeg' }), info.width, info.height,
    { accountId: job.account_id, origin: 'ai', layer: true, locale })
  return asset.id
}

export async function saveSlides(job: ContentJob, caption: string, slides: RenderedSlide[], locale: 'id' | 'en'): Promise<void> {
  const stored: string[] = []
  const made: { full: string; background: string }[] = []
  const blob = (bytes: Buffer) => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })
  try {
    for (const slide of slides) {
      const { width, height } = slide.doc
      // A result, as a Desain AI slide is: Aset shows it under Hasil AI, and no template takes it for one of the owner's photos.
      const full = await createAsset(job.user_id, blob(slide.full), width, height, { accountId: job.account_id, origin: 'ai', locale })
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
 * AI photos for the other slots (not for news: those wait for an official photo), the image attached in Buat on the
 * cover, the brand's colours, then every page drawn and saved as editable slides of the job's draft.
 *
 * Boost FYP (an idea made from a trend): the article is read in full and the script written from it (hook, what
 * happened, facts, why it matters, "Menurut kami", call to action with the source). Every slide has a picture chosen
 * from the story alone: the cover from the outlet's photo or from Wikimedia Commons (makeBoostCover), every other slot
 * an AI illustration.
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
    const [brand, brief, connection, library, kit, boostSource, settings, catalog, attached] = await Promise.all([
      loadAccountBrandContext(job.user_id, job.account_id),
      getIdeaBrief(job.user_id, idea.id),
      getConnection(job.user_id),
      // Without the library the slots go to AI or stay empty; the post goes on.
      listSlotPhotos(job.user_id, job.account_id).catch((error) => {
        console.error('[template] foto aset gagal dibaca:', describeError(error))
        return []
      }),
      getBrandKit(job.user_id, job.account_id),
      idea.trendId ? loadBoostSource(idea.trendId, locale, watch.signal) : null,
      getAppSettings(),
      getBillingCatalog(),
      job.payload.attachmentPath ? loadAttachment(job.user_id, job.payload.attachmentPath) : null,
    ])
    const rates = catalog.catalog.rates
    let script = job.payload.script ?? idea.script
    const wroteScript = !script
    let boostCaption = ''
    const saveScript = async (written: ScriptSlide[]) => {
      await watch!.check()
      if (!(await saveIdeaScript(job.user_id, idea.id, written))) throw new ContentError('Ide sudah dihapus.')
    }
    if (!script && boostSource) {
      await watch.check()
      const written = await writeBoostScript(job.user_id, idea.id, boostSource.story, brand, language, saveScript, watch.signal)
      script = written.slides
      boostCaption = written.caption
    } else if (!script) {
      await watch.check()
      script = await writeScript(job.user_id, idea, saveScript, job.payload.brief || brief, brand, watch.signal, job.payload.density, language,
        { ...await loadScriptSources(job.user_id, job.account_id), attached: await loadIdeaPicture(job.user_id, idea) }, '', AUTO_SLIDES)
    }
    await watch.check()

    const owner: FillOwner = { handle: connection?.username ?? '', brand: brand?.name ?? '', website: kit.websiteUrl }
    const ownScript = !wroteScript && !boostSource
    const plan = planTemplateFill(set.doc, script.length, owner, script, ownScript ? plainPages(set.doc, set.fit) : set.fit, set.spare?.length ?? 0)
    const scriptText = `${idea.title}\n${script.map(slide => `${slide.title}\n${slide.body}`).join('\n')}`
    // Boost's pictures show the story: an Aset photo that merely shares a word with it would change what it is about.
    const spots = plan.pages.map(page => photoSpots(set.doc, page))
    // A design with more room than a slide's automatic photos shows the next ones too, as the cards did.
    if (!boostSource) script = fillPhotoPlaces(script, spots.map(({ places }) => places.length), library.map(({ id, tags, product }) => ({ id, tags, title: product })), idea.title)
    // An attached image that was only to be read, or that shows a design, is not a photo of this post.
    const shown = attached && job.payload.attachmentRole !== 'read' && job.payload.attachmentRole !== 'design'
    const chosen = script.map(settledPhotos)
    const usable = await usableAssets(job.user_id, chosen.flatMap(ids => ids ?? []), library)
    const settled = spots.map((page, index) =>
      chosen[index] && fillSpots(page, chosen[index].filter(id => id === ATTACHED_PHOTO ? shown : usable.has(id))))
    const free = library.filter(photo => !settled.some(page => page && Object.values(page).includes(photo.id)))
    const matched = boostSource ? plan.pages.map(() => ({}))
      : pickSlotPhotos(applyTemplateFill(set.doc, plan, {}), free, scriptText, script.map(slide => slide.visualAsked ? slide.visual : undefined))
    // The photos settled on the slides win over what the template would pick; a deleted one leaves its slot open.
    const own: ReturnType<typeof pickSlotPhotos> = matched.map((found, page) =>
      settled[page] ? Object.fromEntries(Object.entries(settled[page]).filter(([, id]) => id !== ATTACHED_PHOTO)) : found)
    // The owner's attached image is the photo of the slide it was settled on, else of the cover, before any of Aset, the
    // news or AI.
    const onSlides = settled.flatMap((page, index) => Object.entries(page ?? {}).flatMap(([id, photo]) => photo === ATTACHED_PHOTO ? [{ page: index, id }] : []))
    const attachedSpots = !shown ? [] : onSlides.length > 0 ? onSlides : photoSlotIds(set.doc, plan.pages[0]).map(id => ({ page: 0, id }))
    const attachedHere = (page: number, id: string) => attachedSpots.some(spot => spot.page === page && spot.id === id)
    const ownCover = attachedSpots.some(spot => spot.page === 0) || Object.keys(settled[0] ?? {}).some(id => own[0]?.[id])
    const source = newsSource(brief)
    // Only a slide labelled as opinion is one: a sensitive story has none.
    const opinion = boostSource ? opinionIndex(script, false) : -1
    const coverNode = boostSource && !ownCover
      ? walkNodes(set.doc.pages[plan.pages[0]].children).find(node => node.id === spots[0].places[0])
      : undefined
    let newsPhoto: Buffer | null = null
    if (boostSource?.photo && settings.boostNewsPhotos && coverNode) {
      newsPhoto = await fetchNewsPhoto(boostSource.photo.url).catch((error) => {
        console.error('[boost] foto berita gagal diambil:', describeError(error))
        return null
      })
      await watch.check()
    }
    // What the pictures show: asked apart from the script, without the brand (boost-visual). Part of the post's price.
    const visuals = boostSource && (request.aiPhotos || coverNode)
      ? await runLogged(job.user_id, 'content_slide', { purpose: 'boost_visual', postId: job.post_id },
        () => planVisuals(boostSource.story, script!, newsPhoto, watch!.signal), { model: writerModel() }).catch((error) => {
        if (watch!.signal.aborted) throw error
        console.error('[boost] rencana gambar gagal, pakai isi slide:', describeError(error))
        return null
      })
      : null
    await watch.check()
    // A news story's slot waits for an official photo the owner uploads, never a made-up picture of the event. Boost's
    // slides, and any news slide whose picture the owner described, take an illustration instead.
    const wanted = request.aiPhotos
      ? plan.pages.flatMap((_, page) => source && !boostSource && !script![page]?.visualAsked ? []
        : spots[page].places.filter(id => !attachedHere(page, id) && !own[page]?.[id]).map(id => ({ page, id })))
      : []
    // With AI photos the post costs half a Desain AI post of its length; the script written above is part of that.
    // A script written here has at most AUTO_SLIDES.max slides, the top of the price Buat showed.
    const scriptPaid = wroteScript ? rates.content_script : 0
    const photoCost = wanted.length
      ? Math.max(rates.content, aiTemplateCost(script.length, rates) - scriptPaid)
      : undefined
    const filled = plan.slots.length > 0 || wanted.length > 0
    const written = filled
      ? await fillTemplateText(job.user_id, { ideaId: idea.id, template: set.slug, photos: wanted.length }, script, plan.slots, brand, photoCost)
      : { texts: {}, caption: '' }
    const label = locale === 'en' ? 'Source' : 'Sumber'
    // Boost credits its story on the closing slide itself (boostBadges); other news on its last text box.
    const words = ownScript ? approvedText(plan, written.texts, script) : written.texts
    let texts = source && !boostSource ? creditSource(plan, words, source, label) : words
    if (boostSource) {
      texts = boostScriptText(plan, texts, script)
      if (opinion > 0) texts = markOpinion(plan, texts, opinion + 1, locale === 'en' ? 'Our take' : 'Menurut kami', locale === 'en' ? 'Opinion' : 'Opini')
    }
    const known = `${scriptText}\n${brand ? Object.values(brand).join('\n') : ''}`
    texts = Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, ownHandles(text, known, owner.handle)]))
    let doc: DesignDoc = applyTemplateFill(set.doc, plan, texts)
    if (ownScript) doc = dropEmptyBoxes(doc)
    if (locale === 'en') doc = englishFixedWords(doc)
    let caption = ownHandles(boostCaption || written.caption, known, owner.handle)
    if (boostSource && !caption.includes(boostSource.story.url)) {
      caption = `${caption.trim()}\n\n${label}: ${boostSource.story.source} (${boostSource.story.url})`.trim().slice(0, TEMPLATE_CAPTION_MAX)
    } else if (source && !caption.toLowerCase().includes(source.toLowerCase())) {
      caption = `${caption.trim()}\n\n${label}: ${source}`.trim().slice(0, TEMPLATE_CAPTION_MAX)
    }
    await watch.check()

    if (attached && attachedSpots.length > 0) {
      const assetId = await storeAttached(job, attached, locale)
      for (const { page, id } of attachedSpots) own[page] = { ...own[page], [id]: assetId }
    }
    const drawn = new Set<string>()
    let cover: BoostCover | null = null
    const isCover = (page: number, id: string) => page === 0 && id === coverNode?.id
    const pictures = wanted.filter(({ page, id }) => !isCover(page, id)).map(({ page, id }) => async () => {
      const node = walkNodes(doc.pages[page].children).find(child => child.id === id)
      const shape = node ? slotShape(node.size.width, node.size.height) : 'square'
      const slide = script![page] ?? script![0]
      try {
        const prompt = boostSource || source
          ? boostIllustrationPrompt(idea.title, slide, { scene: visuals?.scenes[page], mood: visuals?.mood, shape })
          : slotPhotoPrompt(idea.title, slide)
        const assetId = await drawSlotPhoto(job, prompt, shape, watch!.signal, locale)
        own[page] = { ...own[page], [id]: assetId }
        drawn.add(`${page}:${id}`)
      } catch (error) {
        if (watch!.signal.aborted) throw error
        // The page goes on without this picture (withoutPhotos); the post is not lost for it.
        console.error('[template] foto AI gagal dibuat:', describeError(error))
      }
    })
    if (boostSource && coverNode) {
      const slot = { width: coverNode.size.width, height: coverNode.size.height, top: Math.max(0, -coverNode.transform.y) }
      const draw = request.aiPhotos
        ? (prompt: string, images: string[], size: string) => drawPicture(job, { prompt, size, images }, 'boost_cover', watch!.signal)
        : null
      pictures.unshift(async () => {
        const made = await makeBoostCover(boostSource, script![0], newsPhoto, visuals, slot, draw, locale, watch!.signal)
        if (!made) return
        own[0] = { ...own[0], [coverNode.id]: await storeCover({ userId: job.user_id, accountId: job.account_id }, made.image, made.from === 'ai' ? 'ai' : 'upload', locale) }
        if (made.from === 'ai') drawn.add(`0:${coverNode.id}`)
        cover = made
      })
    }
    const tint = request.original ? null : brandTint(postColors(request.palette, kit.colors ?? []))
    for (let start = 0; start < pictures.length; start += PHOTO_SLOTS) {
      await Promise.all(pictures.slice(start, start + PHOTO_SLOTS).map(draw => draw()))
      await watch.check()
    }

    const made = cover as BoostCover | null
    if (made?.credit) caption = withCredit(caption, made.credit)

    spots.forEach((page, index) => { own[index] = spreadPhotos(page, own[index] ?? {}) })
    if (boostSource) {
      // Boost: a slide whose every photo slot is still empty becomes a text card, not an empty "Tambah foto" frame.
      doc = { ...doc, pages: doc.pages.map((page, index) => {
        const slots = photoSlotIds(doc, index)
        if (slots.length === 0 || slots.some(id => own[index]?.[id])) return page
        own[index] = {}
        return textCardPage(page, slots)
      }) }
    }
    const pagePictures = doc.pages.map((_, index) => ({ ...own[index] }))
    if (tint) doc = applyBrandColors(doc, set.slug, tint).doc
    const bare = doc.pages.map((_, index) => photoSlotIds(doc, index).length > 0 && Object.keys(pagePictures[index]).length === 0)
    doc = placePagePhotos({ ...doc, pages: doc.pages.map((page, index) => bare[index] ? withoutPhotos(page) : page) }, pagePictures)
    if (boostSource) {
      const sourceLine = `${label}: ${sourceAndDay(boostSource.story)}`
      doc = { ...doc, pages: doc.pages.map((page, index) => {
        const sourced = index === doc.pages.length - 1 ? addSourceLine(page, sourceLine, pageFont(page)) : page
        return index === 0 && coverNode && made?.label ? creditBadge(sourced, coverNode.id, made.label) : sourced
      }) }
    }
    const slides = await renderTemplatePages(doc, pagePictures, id => loadAssetBytes(job.user_id, id))
    await watch.check()
    await saveSlides(job, caption, slides, locale)
    const empty = bare.filter(Boolean).length
    unwrap(await db().from('content_jobs').update({ status: 'ready', lease: null, error: null,
      payload: { ...job.payload, ...(job.payload.attachmentPath ? { attachmentPath: null } : {}), script, result: { emptyPhotos: empty, ...(opinion > 0 ? { opinionSlide: opinion + 1 } : {}),
        ...(made?.pages.length ? { coverPhotos: made.pages } : {}) } } })
      .eq('post_id', job.post_id).eq('lease', job.lease).eq('status', 'running'))
    if (job.payload.attachmentPath) {
      await removeUnusedAttachment(job.user_id, job.payload.attachmentPath).catch(error => console.error('[template] lampiran gagal dibersihkan:', describeError(error)))
    }
    const placed = own.reduce((count, page) => count + new Set(Object.values(page)).size, 0)
    const hasCover = Object.keys(own[0] ?? {}).length > 0
    // A cover made from Commons photos counts as drawn by AI; the job keeps their pages (coverPhotos).
    const coverFrom: PostOrigin['coverFrom'] = made ? (made.from === 'artikel' ? 'artikel' : 'ai')
      : hasCover ? ([...drawn].some(key => key.startsWith('0:')) ? 'ai' : 'aset')
      : boostSource ? 'teks' : null
    await recordPostOrigin({
      postId: job.post_id, userId: job.user_id, mode: 'template', templateSlug: set.slug, pickedBy: request.pickedBy ?? null,
      brandColors: !request.original, source: postSource(idea, brief), trendIdeaId: idea.trendId ?? null,
      coverFrom,
      photoAiIllustration: boostSource ? drawn.size : 0, slideCount: script.length,
      photoAset: placed - drawn.size - (made && made.from !== 'ai' ? 1 : 0), photoAi: drawn.size, photoEmpty: empty,
      creditsShown: request.creditsShown ?? null, creditsCharged: scriptPaid + (filled ? (photoCost ?? rates.content) : 0),
    })
  } catch (error) {
    if (error instanceof GenerationCancelled) return
    console.error('[worker] template gagal:', describeError(error))
    await failContentJob(job, error instanceof ContentError ? error.message : aiErrorMessage(error))
  } finally {
    watch?.stop()
  }
}

/** The Commons credit under the caption, whole: a licence asks for it, so the words above it are cut instead. */
function withCredit(caption: string, credit: string): string {
  const room = TEMPLATE_CAPTION_MAX - Array.from(credit).length - 2
  return `${clip(caption.trim(), room)}\n\n${credit}`
}

/** The photo's credit on the finished cover, on the picture in `slot`. */
function creditBadge(page: DesignPage, slot: string, credit: string): DesignPage {
  const node = walkNodes(page.children).find(({ id }) => id === slot)
  if (!node) return page
  const spot = badgeSpot(page, node)
  return addBadge(page, credit, spot.x, spot.y, pageFont(page))
}
