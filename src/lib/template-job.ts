import 'server-only'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { demoPhotoUrl, templateSet, type TemplateSet } from '@/content/templates'
import { aiErrorMessage, loadAccountBrandContext, runLogged } from './ai'
import { createAsset, listSlotPhotos, loadAssetBytes } from './assets'
import { loadAttachment, removeAttachment } from './attachments'
import { aiTemplateCost } from './billing-options'
import { getBillingCatalog } from './billing-catalog'
import { getBrandKit } from './brand'
import { getAppSettings, writerModel } from './app-settings'
import { loadBoostSource, makeBoostCover, storeCover, type BoostCover } from './boost-job'
import { addBadge, addSourceLine, badgeSpot, boostScriptText, markOpinion, pageFont, textCardPage } from './boost-layout'
import { fetchNewsPhoto } from './boost-photo'
import { opinionIndex, writeBoostScript } from './boost-script'
import { planVisuals } from './boost-visual'
import { getConnectedAccountId, getConnection } from './connection'
import { loadScriptSources, writeScript } from './content-ai'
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
import { db, unwrap } from './supabase'
import { applyBrandColors, brandTint } from './template-brand'
import { elementPicturePrompt, elementSpots, makeElement, placeElements, planElements, type ElementChoice, type ElementSpot, type MadeElement } from './template-elements'
import { applyTemplateFill, brandMark, creditSource, planTemplateFill, type FillOwner } from './template-fill'
import { fillTemplateText, TEMPLATE_CAPTION_MAX } from './template-fill-ai'
import { isCutout, photoSlotIds, pickSlotPhotos, placePagePhotos } from './template-photos'
import { AUTO_SLIDES, newsSource } from './template-pick'
import { boostIllustrationPrompt, parseTemplateRequest, slotPhotoPrompt, slotShape, type SlotShape } from './template-job-options'
import { renderTemplatePages, type RenderedSlide } from './template-render'

/** At most this many AI pictures are drawn at once for one post. */
const PHOTO_SLOTS = 4
/** The elements' planner reads this much of a Boost story; the script says the rest. */
const ELEMENT_STORY_MAX = 1500
/** What the image model is asked for, by the slot's shape; the slot crops it. */
const SHAPE_SIZES: Record<SlotShape, string> = { wide: '1536x1024', square: '1024x1024', tall: '1088x1360' }

/** One picture by the image model. Paid with the post (fillTemplateText's cost), as a Desain AI post's images are: logged at no charge. */
async function drawPicture(job: ContentJob, input: { prompt: string; size: string; images: string[] }, purpose: string, signal: AbortSignal): Promise<Buffer> {
  const b64 = await runLogged(job.user_id, 'content_slide', { purpose, postId: job.post_id, prompt: input.prompt },
    () => generateImage(input, undefined, signal), { logOutput: () => null })
  return Buffer.from(b64, 'base64')
}

/** The image the owner attached in Buat, as a layer picture of this post. */
async function storeAttached(job: ContentJob, dataUrl: string, locale: 'id' | 'en'): Promise<string> {
  const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
  const { width, height } = await sharp(bytes).metadata()
  const asset = await createAsset(job.user_id, new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), width, height,
    { accountId: job.account_id, origin: 'upload', layer: true, locale })
  return asset.id
}

/**
 * The set's own see-through pictures per page, but for those a new element replaced (`replaced`), stored as layer
 * pictures of this post; one used twice is stored once.
 */
async function storeCutouts(job: ContentJob, set: TemplateSet, pages: readonly number[], replaced: ReadonlySet<string>, locale: 'id' | 'en'): Promise<Record<string, string>[]> {
  const stored = new Map<string, string>()
  const placed: Record<string, string>[] = []
  for (const [index, page] of pages.entries()) {
    const pictures: Record<string, string> = {}
    for (const { id } of walkNodes(set.doc.pages[page].children).filter(isCutout)) {
      const photo = set.photos[id]
      if (!photo || replaced.has(`${index}:${id}`)) continue
      if (!stored.has(photo)) {
        const bytes = await readFile(join(process.cwd(), 'public', demoPhotoUrl(photo)))
        const { width, height } = await sharp(bytes).metadata()
        const asset = await createAsset(job.user_id, new Blob([new Uint8Array(bytes)], { type: 'image/png' }), width, height,
          { accountId: job.account_id, origin: 'upload', layer: true, locale })
        stored.set(photo, asset.id)
      }
      pictures[id] = stored.get(photo)!
    }
    placed.push(pictures)
  }
  return placed
}

/** The picture for one element of the template, stored; null when none could be made, and the element is left out. */
async function storeElement(job: ContentJob, spot: ElementSpot, choice: ElementChoice, sensitive: boolean, taken: Set<string>, topic: string, accent: string | null, signal: AbortSignal, locale: 'id' | 'en'): Promise<{ from: 'ai' | 'emoji'; assetId: string; width: number; height: number } | null> {
  const made = await makeElement(spot, choice, sensitive, taken,
    (shape, reference) => drawPicture(job, { prompt: elementPicturePrompt(choice.object, topic, shape, accent), size: SHAPE_SIZES[shape], images: [reference] }, 'template_element', signal),
    signal, (error) => console.error('[template] elemen gagal dibuat:', describeError(error)))
  if (!made) return null
  const asset = await createAsset(job.user_id, new Blob([new Uint8Array(made.png)], { type: 'image/png' }), made.width, made.height,
    { accountId: job.account_id, origin: made.from === 'ai' ? 'ai' : 'upload', layer: true, locale })
  return { from: made.from, assetId: asset.id, width: made.width, height: made.height }
}

async function drawSlotPhoto(job: ContentJob, prompt: string, shape: SlotShape, signal: AbortSignal, locale: 'id' | 'en'): Promise<string> {
  const drawn = await drawPicture(job, { prompt, size: SHAPE_SIZES[shape], images: [] }, 'template_photo', signal)
  const { data, info } = await sharp(drawn).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true })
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
 * AI photos for the other slots (not for news: those wait for an official photo), elements that fit the content in
 * place of the template's own (template-elements), the image attached in Buat on the
 * cover, the brand's colours, then every
 * page drawn and saved as editable slides of the job's draft.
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
        await loadScriptSources(job.user_id, job.account_id), '', AUTO_SLIDES)
    }
    await watch.check()

    const owner: FillOwner = { handle: connection?.username ?? '', brand: brand?.name ?? '', website: kit.websiteUrl }
    const plan = planTemplateFill(set.doc, script.length, owner)
    const scriptText = `${idea.title}\n${script.map(slide => `${slide.title}\n${slide.body}`).join('\n')}`
    // Boost's pictures show the story: an Aset photo that merely shares a word with it would change what it is about.
    const own: ReturnType<typeof pickSlotPhotos> = boostSource ? plan.pages.map(() => ({}))
      : pickSlotPhotos(applyTemplateFill(set.doc, plan, {}), library, scriptText)
    // The owner's attached image is the cover's photo, before any of Aset, the news or AI.
    const attachedIds = attached ? photoSlotIds(set.doc, plan.pages[0]) : []
    const ownCover = attachedIds.length > 0
    const source = newsSource(brief)
    // Only a slide labelled as opinion is one: a sensitive story has none.
    const opinion = boostSource ? opinionIndex(script, false) : -1
    const coverNode = boostSource && !ownCover
      ? walkNodes(set.doc.pages[plan.pages[0]].children).find(node => node.id === photoSlotIds(set.doc, plan.pages[0])[0])
      : undefined
    let newsPhoto: Buffer | null = null
    if (boostSource?.photo && settings.boostNewsPhotos && coverNode) {
      newsPhoto = await fetchNewsPhoto(boostSource.photo.url).catch((error) => {
        console.error('[boost] foto berita gagal diambil:', describeError(error))
        return null
      })
      await watch.check()
    }
    // The template's pictures without a background: the ones that don't fit this content are replaced.
    const spots = request.aiPhotos ? await elementSpots(set, plan.pages) : []
    // A Boost slide's photo shows the news by itself: the sample element on top of it goes, and nothing replaces it.
    const asked = boostSource ? spots.filter(spot => !spot.overPhoto) : spots
    // What the pictures show: asked apart from the script, without the brand (boost-visual). Part of the post's price.
    const planningVisuals = boostSource && (request.aiPhotos || coverNode)
      ? runLogged(job.user_id, 'content_slide', { purpose: 'boost_visual', postId: job.post_id },
        () => planVisuals(boostSource.story, script!, newsPhoto, watch!.signal), { model: writerModel() }).catch((error) => {
        if (watch!.signal.aborted) throw error
        console.error('[boost] rencana gambar gagal, pakai isi slide:', describeError(error))
        return null
      })
      : null
    const planningElements = asked.length
      ? runLogged(job.user_id, 'content_slide', { purpose: 'template_elements', postId: job.post_id },
        () => planElements({ title: idea.title, story: boostSource ? clip(boostSource.story.article || boostSource.story.summary, ELEMENT_STORY_MAX) : undefined }, script!, set, asked, watch!.signal), { model: writerModel() }).catch((error) => {
        if (watch!.signal.aborted) throw error
        console.error('[template] rencana elemen gagal:', describeError(error))
        return null
      })
      : null
    const [visuals, elements] = await Promise.all([planningVisuals, planningElements])
    await watch.check()
    // Without an answer for it, an element stays the template's own, but not on a news story it has nothing to do with.
    const changing = spots.flatMap((spot): { spot: ElementSpot; choice: ElementChoice | null }[] => {
      const choice = elements?.choices[spot.key]
      return choice ? (choice.keep ? [] : [{ spot, choice }]) : boostSource ? [{ spot, choice: null }] : []
    })
    const bigElements = changing.filter(({ spot, choice }) => spot.large && choice).length
    // A news story's slot waits for an official photo the owner uploads, never a made-up picture of the event. Boost's
    // slides take an illustration instead, labelled as AI.
    const wanted = request.aiPhotos && (!source || boostSource)
      ? plan.pages.flatMap((_, page) => photoSlotIds(set.doc, plan.pages[page]).filter(id => !(page === 0 && ownCover) && !own[page]?.[id]).map(id => ({ page, id })))
      : []
    // With AI photos or elements the post costs half a Desain AI post of its length; the script written above is part of that.
    // A script written here has at most AUTO_SLIDES.max slides, the top of the price Buat showed.
    const scriptPaid = wroteScript ? rates.content_script : 0
    const pictureCount = wanted.length + bigElements
    const photoCost = pictureCount
      ? Math.max(rates.content, aiTemplateCost(script.length, rates) - scriptPaid)
      : undefined
    const filled = plan.slots.length > 0 || pictureCount > 0
    const written = filled
      ? await fillTemplateText(job.user_id, { ideaId: idea.id, template: set.slug, photos: pictureCount }, script, plan.slots, brand, photoCost)
      : { texts: {}, caption: '' }
    const label = locale === 'en' ? 'Source' : 'Sumber'
    // Boost credits its story on the closing slide itself (boostBadges); other news on its last text box.
    let texts = source && !boostSource ? creditSource(plan, written.texts, source, label) : written.texts
    if (boostSource) {
      texts = boostScriptText(plan, texts, script)
      if (opinion > 0) texts = markOpinion(plan, texts, opinion + 1, locale === 'en' ? 'Our take' : 'Menurut kami', locale === 'en' ? 'Opinion' : 'Opini')
    }
    let doc: DesignDoc = brandMark(applyTemplateFill(set.doc, plan, texts), owner)
    let caption = boostCaption || written.caption
    if (boostSource && !caption.includes(boostSource.story.url)) {
      caption = `${caption.trim()}\n\n${label}: ${boostSource.story.source} (${boostSource.story.url})`.trim().slice(0, TEMPLATE_CAPTION_MAX)
    } else if (source && !caption.toLowerCase().includes(source.toLowerCase())) {
      caption = `${caption.trim()}\n\n${label}: ${source}`.trim().slice(0, TEMPLATE_CAPTION_MAX)
    }
    await watch.check()

    if (attached && ownCover) {
      const assetId = await storeAttached(job, attached, locale)
      own[0] = Object.fromEntries(attachedIds.map(id => [id, assetId]))
    }
    const drawn = new Set<string>()
    let cover: BoostCover | null = null
    const isCover = (page: number, id: string) => page === 0 && id === coverNode?.id
    const pictures = wanted.filter(({ page, id }) => !isCover(page, id)).map(({ page, id }) => async () => {
      const node = walkNodes(doc.pages[page].children).find(child => child.id === id)
      const shape = node ? slotShape(node.size.width, node.size.height) : 'square'
      const slide = script![page] ?? script![0]
      try {
        const prompt = boostSource
          ? boostIllustrationPrompt(idea.title, slide, { scene: visuals?.scenes[page], mood: visuals?.mood, shape })
          : slotPhotoPrompt(idea.title, slide)
        const assetId = await drawSlotPhoto(job, prompt, shape, watch!.signal, locale)
        own[page] = { ...own[page], [id]: assetId }
        drawn.add(`${page}:${id}`)
      } catch (error) {
        if (watch!.signal.aborted) throw error
        // The slot stays empty with its "Tambah foto" mark; the post is not lost for one picture.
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
    const tint = request.original ? null : brandTint(kit.colors ?? [])
    const madeElements: MadeElement[] = []
    const takenEmoji = new Set<string>()
    let elementsByAi = 0
    for (const { spot, choice } of changing) {
      if (!choice) {
        madeElements.push({ spot, object: '', picture: null })
        continue
      }
      pictures.push(async () => {
        const picture = await storeElement(job, spot, choice, elements!.sensitive, takenEmoji, idea.title, tint?.aksen ?? null, watch!.signal, locale)
        if (picture?.from === 'ai') elementsByAi++
        madeElements.push({ spot, object: choice.object, picture })
      })
    }
    for (let start = 0; start < pictures.length; start += PHOTO_SLOTS) {
      await Promise.all(pictures.slice(start, start + PHOTO_SLOTS).map(draw => draw()))
      await watch.check()
    }

    const made = cover as BoostCover | null
    if (made?.credit) caption = withCredit(caption, made.credit)
    const placedElements = placeElements(doc, madeElements)
    doc = placedElements.doc

    if (boostSource) {
      // Boost: a slide whose every photo slot is still empty becomes a text card, not an empty "Tambah foto" frame.
      doc = { ...doc, pages: doc.pages.map((page, index) => {
        const slots = photoSlotIds(doc, index)
        if (slots.length === 0 || slots.some(id => own[index]?.[id])) return page
        own[index] = {}
        return textCardPage(page, slots)
      }) }
    }
    // The template's own elements that stay come along whatever photos the owner has; only `own` counts as the post's photos.
    const replaced = new Set(madeElements.flatMap(({ spot }) => spot.ids.map(id => `${spot.page}:${id}`)))
    const cutouts = await storeCutouts(job, set, plan.pages, replaced, locale)
    const pagePictures = doc.pages.map((_, index) => ({ ...cutouts[index], ...placedElements.pictures[index], ...own[index] }))
    doc = placePagePhotos(tint ? applyBrandColors(doc, set.slug, tint).doc : doc, pagePictures)
    if (boostSource) {
      const sourceLine = `${label}: ${boostSource.story.source} · ${boostSource.story.date}`
      doc = { ...doc, pages: doc.pages.map((page, index) => {
        const sourced = index === doc.pages.length - 1 ? addSourceLine(page, sourceLine, pageFont(page)) : page
        return index === 0 && coverNode && made?.label ? creditBadge(sourced, coverNode.id, made.label) : sourced
      }) }
    }
    const slides = await renderTemplatePages(doc, pagePictures, id => loadAssetBytes(job.user_id, id))
    await watch.check()
    await saveSlides(job, caption, slides, locale)
    const empty = doc.pages.reduce((count, _, page) => count + photoSlotIds(doc, page).filter(id => !own[page]?.[id]).length, 0)
    unwrap(await db().from('content_jobs').update({ status: 'ready', lease: null, error: null,
      payload: { ...job.payload, ...(job.payload.attachmentPath ? { attachmentPath: null } : {}), script, result: { emptyPhotos: empty, ...(opinion > 0 ? { opinionSlide: opinion + 1 } : {}),
        ...(made?.pages.length ? { coverPhotos: made.pages } : {}) } } })
      .eq('post_id', job.post_id).eq('lease', job.lease).eq('status', 'running'))
    if (job.payload.attachmentPath) {
      await removeAttachment(job.payload.attachmentPath).catch(error => console.error('[template] lampiran gagal dibersihkan:', describeError(error)))
    }
    const placed = own.reduce((count, page) => count + Object.keys(page ?? {}).length, 0)
    const hasCover = Object.keys(own[0] ?? {}).length > 0
    // A cover made from Commons photos counts as drawn by AI; the job keeps their pages (coverPhotos).
    const coverFrom: PostOrigin['coverFrom'] = made ? (made.from === 'artikel' ? 'artikel' : 'ai')
      : hasCover ? ([...drawn].some(key => key.startsWith('0:')) ? 'ai' : 'aset')
      : boostSource ? 'teks' : null
    await recordPostOrigin({
      postId: job.post_id, userId: job.user_id, mode: 'template', templateSlug: set.slug, pickedBy: request.pickedBy ?? null,
      brandColors: !request.original, source: postSource(idea, brief), trendIdeaId: idea.trendId ?? null,
      coverFrom,
      photoAiIllustration: boostSource ? drawn.size + elementsByAi : 0, slideCount: script.length,
      photoAset: placed - drawn.size - (made && made.from !== 'ai' ? 1 : 0), photoAi: drawn.size + elementsByAi, photoEmpty: empty,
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
