'use server'

import { createHash } from 'node:crypto'
import { getLocale, getTranslations } from 'next-intl/server'
import { refresh } from 'next/cache'
import sharp from 'sharp'
import { runLogged } from '@/lib/ai'
import { imageModel } from '@/lib/app-settings'
import { AI_ELEMENT_UNITS, magicLayerUnits, OBJECT_SPLIT_UNITS } from '@/lib/billing-options'
import { createAsset, deleteAsset, InvalidImageError, loadAssetBytes } from '@/lib/assets'
import { requireAccount } from '@/lib/auth'
import { getBrandVisual, loadLogoBytes } from '@/lib/brand'
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from '@/lib/design-styles'
import { drawElement, NoElementError } from '@/lib/element-ai'
import { cleanElementPrompt } from '@/lib/element-options'
import { describeError } from '@/lib/errors'
import { editAttemptActive, GenerationCancelled, watchGeneration } from '@/lib/generation-cancellation'
import { imageErrorMessage } from '@/lib/image-ai'
import { docAssetIds, isFontName, parseLayerDoc, type LayerDoc } from '@/lib/layer-doc'
import { GRAPHIC_KINDS, NoSubjectError, NoTextError, splitSubject, type GraphicKind } from '@/lib/magic-layers'
import { makeMagicLayers } from '@/lib/magic-layers-run'
import { isUuid } from '@/lib/params'
import { getPost, type Post } from '@/lib/posts'
import {
  assetSizes,
  deleteUnused,
  finishMagicLayers,
  getSlideLayers,
  LayerError,
  ownsAssets,
  resetSlideLayers,
  saveSlideLayers,
  slideDesign,
  type LayerErrorCode,
} from '@/lib/slide-layers'
import { autoLayersPending } from '@/lib/slide-layer-jobs'
import { hasSlidesInProgress } from '@/lib/slides'
import { FileTooLargeError, hasStorageRoom, StorageFullError } from '@/lib/storage-quota'
import { fileTooLargeMessage, storageFullMessage } from '@/lib/storage-quota-options'
import { db, unwrap } from '@/lib/supabase'
import { MAX_STORED_BYTES } from '@/lib/storage-quota-options'
import { fetchPicture, RemoteFetchError } from '@/lib/web-fetch'

/** A message for the owner, or null when it worked. */
type ActionError = string | null

type Translate = Awaited<ReturnType<typeof getTranslations<'editor.layerActions'>>>

const EDITABLE_STATUSES = new Set(['draft', 'scheduled', 'failed', 'cancelled'])
const isEditable = (post: Post) => EDITABLE_STATUSES.has(post.status) && !post.isLocked
/** The logo layer's longest side; a logo never needs more on a 1080 px slide. */
const LOGO_MAX_SIDE = 1080
/** A picture pasted from the web: its longest side, like prepareLayerUpload's cap. */
const PASTED_MAX_SIDE = 1600

const MESSAGE_OF: Record<LayerErrorCode, Parameters<Translate>[0]> = {
  post_locked: 'locked',
  invalid_media: 'badImage',
  slide_not_found: 'notFound',
  layers_not_found: 'notFound',
  original_missing: 'noOriginal',
  layers_exist: 'alreadyLayered',
  generation_cancelled: 'cancelled',
  conflict: 'conflict',
  invalid_document: 'badDoc',
}

/** Where one of the user's images came from (upload, website, ai), or null when it isn't theirs. */
async function assetOrigin(userId: string, id: string): Promise<string | null> {
  const row = unwrap(await db().from('assets').select('origin').eq('id', id).eq('user_id', userId).maybeSingle()) as { origin: string } | null
  return row?.origin ?? null
}

const cleanUp = (userId: string, ids: string[]) => Promise.all(ids.map((id) => deleteAsset(userId, id)
  .catch((failure) => console.error('[lapisan] gambar sementara gagal dibersihkan:', describeError(failure)))))

/** What the editor opens with. `layers` is null for a flat slide: the editor starts an empty doc over the image itself. */
export type LoadLayersResult =
  | {
    layers: {
      doc: LayerDoc
      version: string
      /** The clean background the doc is drawn over. */
      baseAssetId: string
      /** "Kembalikan ke asli" is offered. */
      hasOriginal: boolean
      /** Made by Lapisan ajaib (its background differs from the original): "Hasil kurang rapi" is offered. */
      fromMagic: boolean
    } | null
    /** Natural sizes of every image the doc draws (and of the background), by asset id. */
    sizes: Record<string, { width: number; height: number }>
    /** The post can't be changed: the editor opens read-only. */
    readOnly: boolean
    /** The brand kit's fonts and colours, for Gaya teks and the colour of a new element. */
    brand: EditorBrand
  }
  | { error: string }

export interface EditorBrand { headingFont: string; bodyFont: string; colors: string[] }

const HEX = /^#[0-9a-fA-F]{6}$/

/** Defaults when the kit is empty, a font is no longer offered, or the kit can't be read: the editor still opens. */
async function editorBrand(userId: string, accountId: string): Promise<EditorBrand> {
  const kit = await getBrandVisual(userId, accountId).catch((error) => {
    console.error('[lapisan] brand kit gagal dimuat, lanjut dengan bawaan:', describeError(error))
    return null
  })
  return {
    headingFont: isFontName(kit?.headingFont) ? kit.headingFont : DEFAULT_HEADING_FONT,
    bodyFont: isFontName(kit?.bodyFont) ? kit.bodyFont : DEFAULT_BODY_FONT,
    colors: [...new Set((kit?.colors ?? []).map((color) => color.hex.toUpperCase()).filter((hex) => HEX.test(hex)))].slice(0, 8),
  }
}

export async function loadSlideLayersAction(input: { postId: string; assetId: string }): Promise<LoadLayersResult> {
  const t = await getTranslations('editor.layerActions')
  const { userId, accountId } = await requireAccount()
  const { postId, assetId } = input ?? {}
  if (!isUuid(postId) || !isUuid(assetId)) return { error: t('invalid') }
  try {
    const post = await getPost(userId, postId, accountId)
    if (!post?.media.some((item) => item.assetId === assetId)) return { error: t('notFound') }
    const readOnly = !isEditable(post) || (await hasSlidesInProgress(userId, postId))
    const [layers, brand] = await Promise.all([getSlideLayers(userId, assetId), editorBrand(userId, accountId)])
    const sizes = await assetSizes(userId, accountId,
      [assetId, ...(layers ? [layers.baseAssetId, ...(layers.doc ? docAssetIds(layers.doc) : [])] : [])])
    if (!layers) return { layers: null, sizes, readOnly, brand }
    if (!layers.doc) return { error: t('corruptDoc') }
    const base = sizes[layers.baseAssetId]
    if (!base) return { error: t('notFound') }
    return {
      layers: {
        doc: layers.doc,
        version: layers.version,
        baseAssetId: layers.baseAssetId,
        hasOriginal: layers.originalAssetId !== null,
        // A template slide has its own background too, but only an AI split's is an AI image.
        fromMagic: layers.baseAssetId !== layers.originalAssetId && (await assetOrigin(userId, layers.baseAssetId)) === 'ai',
      },
      sizes,
      readOnly,
      brand,
    }
  } catch (error) {
    console.error('[lapisan] lapisan gagal dimuat:', describeError(error))
    return { error: t('loadFailed') }
  }
}

export type SlideLayerState = 'layered' | 'preparing' | 'none'

/**
 * Where ✨ Pisah ajaib goes for this slide: straight to the editor when it is split already (the worker splits new AI
 * slides ahead), wait while the worker has it, or the dialog. Free; 'none' on any doubt, as the dialog checks again.
 */
export async function slideLayerStateAction(input: { postId: string; assetId: string }): Promise<SlideLayerState> {
  const { userId, accountId } = await requireAccount()
  const { postId, assetId } = input ?? {}
  if (!isUuid(postId) || !isUuid(assetId)) return 'none'
  try {
    const post = await getPost(userId, postId, accountId)
    if (!post?.media.some((item) => item.assetId === assetId)) return 'none'
    if (await getSlideLayers(userId, assetId)) return 'layered'
    return (await autoLayersPending(userId, assetId)) ? 'preparing' : 'none'
  } catch (error) {
    console.error('[lapisan] status pisah ajaib gagal dibaca:', describeError(error))
    return 'none'
  }
}

/**
 * Simpan: FormData with `file` (the flattened JPEG from toInstagramJpeg), `width`, `height`, `postId`, `oldAssetId`
 * and `doc` (JSON of a LayerDoc). Free. The slide shows the new image afterwards.
 * Optional `backgroundAssetId` (uuid): a new background for the doc, e.g. splitObjectAction's `cleaned` for the
 * background source. It must be the account's image of exactly doc.width × doc.height; absent, empty or equal to
 * the current background keeps it. A replaced background is deleted only when it was a layer image nothing else
 * uses, never the slide's original.
 */
export async function saveSlideLayersAction(formData: FormData): Promise<{ assetId: string } | { error: string }> {
  const t = await getTranslations('editor.layerActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  const file = formData.get('file')
  const postId = formData.get('postId')
  const oldAssetId = formData.get('oldAssetId')
  if (!(file instanceof Blob) || !isUuid(postId) || !isUuid(oldAssetId)) return { error: t('invalid') }
  let raw: unknown
  const json = formData.get('doc')
  // Thirty text layers can each carry a 2,000-character prompt, including JSON escapes.
  if (typeof json !== 'string' || json.length > 1_000_000) return { error: t('badDoc') }
  try { raw = JSON.parse(json) } catch { return { error: t('badDoc') } }
  const parsed = parseLayerDoc(raw)
  if ('error' in parsed) return { error: t('badDoc') }
  const { doc } = parsed
  const versionValue = formData.get('expectedVersion')
  if (typeof versionValue !== 'string' || (versionValue !== '' && !/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/.test(versionValue))) return { error: t('invalid') }
  const expectedVersion = versionValue || null
  const backgroundValue = formData.get('backgroundAssetId')
  if (backgroundValue !== null && backgroundValue !== '' && !isUuid(backgroundValue)) return { error: t('invalid') }
  const requested = isUuid(backgroundValue) ? backgroundValue : null

  let newAssetId: string | null = null
  try {
    if (!(await ownsAssets(userId, accountId, docAssetIds(doc)))) return { error: t('badImage') }
    const post = await getPost(userId, postId, accountId)
    if (!post?.media.some((item) => item.assetId === oldAssetId)) return { error: t('notFound') }
    if (!isEditable(post)) return { error: t('locked') }
    if (await hasSlidesInProgress(userId, postId)) return { error: t('busy') }
    // The doc is drawn over the slide's background: its existing one, or the flat image itself.
    const stored = await getSlideLayers(userId, oldAssetId)
    if (stored && !stored.doc) return { error: t('corruptDoc') }
    if ((stored?.version ?? null) !== expectedVersion) return { error: t('conflict') }
    const current = stored?.baseAssetId ?? oldAssetId
    // Pisahkan objek on the background swaps it; the same id as the current one is no swap.
    const swap = requested && requested !== current ? requested : null
    const background = swap ?? current
    const size = (await assetSizes(userId, accountId, [background]))[background]
    if (!size) return { error: t(swap ? 'badImage' : 'notFound') }
    if (size.width !== doc.width || size.height !== doc.height) return { error: t('badDoc') }
    if (!(await hasStorageRoom(userId))) return { error: storageFullMessage(locale) }

    const asset = await createAsset(userId, file, Number(formData.get('width')), Number(formData.get('height')),
      { accountId, origin: 'ai', locale })
    newAssetId = asset.id
    const original = stored ? stored.originalAssetId : oldAssetId
    // Seeded as getSlideLayers re-derives it (original, else the background being saved), or it reads as corrupt.
    const design = slideDesign(doc, original ?? background, background, original)
    // The replaced background comes back among `unused` when nothing else draws it; never the original.
    const unused = await saveSlideLayers(userId, {
      postId, oldAssetId, newAssetId, doc, design, expectedVersion, ...(swap ? { baseAssetId: swap } : {}),
    })
    newAssetId = null
    await deleteUnused(userId, unused)
    refresh()
    return { assetId: asset.id }
  } catch (error) {
    if (newAssetId) await cleanUp(userId, [newAssetId])
    if (error instanceof StorageFullError) return { error: storageFullMessage(locale) }
    if (error instanceof FileTooLargeError) return { error: fileTooLargeMessage(locale) }
    // createAsset already wrote it in the owner's language.
    if (error instanceof InvalidImageError) return { error: error.message }
    if (error instanceof LayerError) return { error: t(MESSAGE_OF[error.code]) }
    console.error('[lapisan] desain gagal disimpan:', describeError(error))
    return { error: t('saveFailed') }
  }
}

/** ✨ Lapisan ajaib, inline like editSlideAction; cancel with cancelGeneration(postId, 'edit', operationId). */
export async function magicLayersAction(input: {
  postId: string
  assetId: string
  operationId: string
  splitObject: boolean
}): Promise<{ ok: true; notice: string | null } | { error: string }> {
  const t = await getTranslations('editor.layerActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  const { postId, assetId, operationId } = input ?? {}
  const splitObject = input?.splitObject === true
  if (!isUuid(postId) || !isUuid(assetId) || !isUuid(operationId)) return { error: t('invalid') }
  if (!(await hasStorageRoom(userId))) return { error: storageFullMessage(locale) }

  let watch: Awaited<ReturnType<typeof watchGeneration>> | undefined
  let started = false
  try {
    const begin = await db().rpc('begin_slide_edit', {
      p_user_id: userId, p_account_id: accountId, p_post_id: postId, p_id: operationId,
    })
    if (begin.error?.message === 'post_locked') return { error: t('locked') }
    started = unwrap(begin) === true
    if (!started) return { error: t('busy') }
    watch = await watchGeneration(() => editAttemptActive(userId, operationId))
    // Checked before runLogged charges anything.
    const post = await getPost(userId, postId, accountId)
    const media = post?.media.find((item) => item.assetId === assetId)
    if (!post || !media) return { error: t('notFound') }
    if (!isEditable(post)) return { error: t('locked') }
    if (await getSlideLayers(userId, assetId)) return { error: t('alreadyLayered') }
    // The worker is splitting it already, paid with the post: never twice.
    if (await autoLayersPending(userId, assetId)) return { error: t('autoPreparing') }

    const result = await runLogged(
      userId,
      'magic_layers',
      { postId, assetId, splitObject },
      () => makeMagicLayers({
        userId, accountId, assetId, width: media.width, height: media.height, splitObject, locale,
        labels: Object.fromEntries(GRAPHIC_KINDS.map((kind) => [kind, t(`magicLabels.${kind}`)])) as Record<GraphicKind, string>,
        signal: watch!.signal,
        check: () => watch!.check(),
        finish: (baseAssetId, doc) => finishMagicLayers(userId, { id: operationId, postId, assetId, baseAssetId, doc }),
      }),
      { model: await imageModel(), units: magicLayerUnits(splitObject), logOutput: (split) => split.log },
    )
    refresh()
    return { ok: true, notice: splitObject && !result.object ? t('noObject') : null }
  } catch (error) {
    // runLogged has refunded: the error came from inside it.
    if (error instanceof NoTextError) return { error: t('noText') }
    if (error instanceof GenerationCancelled || watch?.signal.reason instanceof GenerationCancelled) return { error: t('cancelled') }
    if (error instanceof LayerError) return { error: t(MESSAGE_OF[error.code]) }
    console.error('[lapisan] lapisan ajaib gagal:', describeError(error))
    return { error: imageErrorMessage(error) }
  } finally {
    watch?.stop()
    if (started) await db().from('slide_edit_jobs').update({ status: 'failed' }).eq('id', operationId)
      .eq('user_id', userId).eq('status', 'running')
  }
}

/** What "Pisahkan objek" runs on: the slide's background, or one image layer of the doc (by its asset). */
export type ObjectSplitSource = { kind: 'background' } | { kind: 'layer'; layerAssetId: string }

/**
 * "Pisahkan objek"'s result. Both images are already stored (under <user>/layers/, unreferenced until the editor
 * saves a doc using them); the doc itself is not changed.
 * - `object`: the main subject as a transparent PNG of exactly width × height. `box` is where it sits in the SOURCE
 *   image, in source px (for the background these are canvas px; for a layer, scale by layer.w / source width and
 *   layer.h / source height and offset by layer.x/y; box.w × box.h equals width × height).
 * - `cleaned`: the source with the subject removed, the same size as the source (a PNG keeping its transparency
 *   for a transparent layer image, else a JPEG). It replaces the source: the layer's assetId, or the background.
 */
export type SplitObjectResult =
  | {
    object: { assetId: string; width: number; height: number; box: { x: number; y: number; w: number; h: number } }
    cleaned: { assetId: string; width: number; height: number }
  }
  | { error: string }

/**
 * Pisahkan objek in the editor (OBJECT_SPLIT_UNITS of the magic_layers rate), inline like magicLayersAction; cancel
 * with cancelGeneration(postId, 'edit', operationId). `assetId` is the slide image the layers belong to (the same key
 * as magicLayersAction). Refunded when no subject is found, on failure and on cancel.
 */
export async function splitObjectAction(input: {
  postId: string
  assetId: string
  source: ObjectSplitSource
  operationId: string
}): Promise<SplitObjectResult> {
  const t = await getTranslations('editor.layerActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  const { postId, assetId, operationId, source } = input ?? {}
  const layerAssetId = source?.kind === 'layer' ? source.layerAssetId : null
  if (!isUuid(postId) || !isUuid(assetId) || !isUuid(operationId)
    || (source?.kind !== 'background' && !(source?.kind === 'layer' && isUuid(layerAssetId)))) return { error: t('invalid') }
  if (!(await hasStorageRoom(userId))) return { error: storageFullMessage(locale) }

  let watch: Awaited<ReturnType<typeof watchGeneration>> | undefined
  let started = false
  // Images stored so far; they go again unless the result reached the editor.
  const created: string[] = []
  try {
    const begin = await db().rpc('begin_slide_edit', {
      p_user_id: userId, p_account_id: accountId, p_post_id: postId, p_id: operationId,
    })
    if (begin.error?.message === 'post_locked') return { error: t('locked') }
    started = unwrap(begin) === true
    if (!started) return { error: t('busy') }
    watch = await watchGeneration(() => editAttemptActive(userId, operationId))
    // Checked before runLogged charges anything.
    const post = await getPost(userId, postId, accountId)
    if (!post?.media.some((item) => item.assetId === assetId)) return { error: t('notFound') }
    if (!isEditable(post)) return { error: t('locked') }
    const stored = await getSlideLayers(userId, assetId)
    if (stored && !stored.doc) return { error: t('corruptDoc') }
    // The background is the layers' clean one, or the flat slide image itself. A layer image must be the account's own.
    const sourceId = layerAssetId ?? stored?.baseAssetId ?? assetId
    const size = (await assetSizes(userId, accountId, [sourceId]))[sourceId]
    if (!size) return { error: t(layerAssetId ? 'splitSourceMissing' : 'notFound') }

    const result = await runLogged(
      userId,
      'magic_layers',
      { postId, assetId, source: layerAssetId ? 'layer' : 'background', sourceAssetId: sourceId },
      async () => {
        const bytes = await loadAssetBytes(userId, sourceId)
        if (!bytes) throw new LayerError(layerAssetId ? 'invalid_media' : 'slide_not_found')
        const split = await splitSubject({ bytes, width: size.width, height: size.height }, watch!.signal)
        if (!split.object) throw new NoSubjectError('Tidak ada objek utama di gambar ini')
        await watch!.check()
        // Already paid for, so past the quota too (like a slide job).
        const store = async (image: Uint8Array, width: number, height: number) => {
          const asset = await createAsset(userId, new Blob([image.slice().buffer]), width, height,
            { accountId, origin: 'ai', layer: true, enforceQuota: false, locale })
          created.push(asset.id)
          return asset
        }
        const { png, box } = split.object
        const object = await store(png, box.w, box.h)
        const cleaned = await store(split.cleaned, size.width, size.height)
        // Closing the job is the commit: a cancel that got in first wins, and runLogged refunds.
        const closed = unwrap(await db().from('slide_edit_jobs').update({ status: 'ready' }).eq('id', operationId)
          .eq('user_id', userId).eq('status', 'running').select('id')) as { id: string }[] | null
        if (!closed?.length) throw new GenerationCancelled()
        created.length = 0
        return {
          value: {
            object: { assetId: object.id, width: box.w, height: box.h, box: { ...box } },
            cleaned: { assetId: cleaned.id, width: size.width, height: size.height },
          },
          log: split.log,
        }
      },
      { model: await imageModel(), units: OBJECT_SPLIT_UNITS, logOutput: (done) => done.log },
    )
    return result.value
  } catch (error) {
    await cleanUp(userId, created)
    // runLogged has refunded: the error came from inside it.
    if (error instanceof NoSubjectError) return { error: t('noSubject') }
    if (error instanceof GenerationCancelled || watch?.signal.reason instanceof GenerationCancelled) return { error: t('splitCancelled') }
    if (error instanceof StorageFullError) return { error: storageFullMessage(locale) }
    if (error instanceof FileTooLargeError) return { error: fileTooLargeMessage(locale) }
    if (error instanceof LayerError) return { error: t(error.code === 'invalid_media' && layerAssetId ? 'splitSourceMissing' : MESSAGE_OF[error.code]) }
    console.error('[lapisan] pisahkan objek gagal:', describeError(error))
    return { error: imageErrorMessage(error) }
  } finally {
    watch?.stop()
    if (started) await db().from('slide_edit_jobs').update({ status: 'failed' }).eq('id', operationId)
      .eq('user_id', userId).eq('status', 'running')
  }
}

/**
 * Elemen AI: the owner's description drawn as one cut-out object (AI_ELEMENT_UNITS of the magic_layers rate) and
 * stored as a layer image of the account, for the editor to place. Refunded when nothing usable was drawn and on
 * failure. Not tied to a post: the layer only exists once the owner saves the slide.
 */
export async function aiElementAction(input: { prompt: string }): Promise<{ assetId: string; width: number; height: number } | { error: string }> {
  const t = await getTranslations('editor.layerActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  const prompt = cleanElementPrompt(input?.prompt)
  if (!prompt) return { error: t('elementPrompt') }
  if (!(await hasStorageRoom(userId))) return { error: storageFullMessage(locale) }
  try {
    const result = await runLogged(
      userId,
      'magic_layers',
      { kind: 'element', prompt },
      async () => {
        const element = await drawElement(prompt)
        // Already paid for, so past the quota too (like Pisahkan objek).
        const asset = await createAsset(userId, new Blob([element.png.slice().buffer]), element.width, element.height,
          { accountId, origin: 'ai', layer: true, enforceQuota: false, locale })
        return { value: { assetId: asset.id, width: asset.width, height: asset.height }, log: element.log }
      },
      { model: await imageModel(), units: AI_ELEMENT_UNITS, logOutput: (done) => done.log },
    )
    return result.value
  } catch (error) {
    // runLogged has refunded: the error came from inside it.
    if (error instanceof NoElementError) return { error: t('elementEmpty') }
    if (error instanceof StorageFullError) return { error: storageFullMessage(locale) }
    if (error instanceof FileTooLargeError) return { error: fileTooLargeMessage(locale) }
    console.error('[lapisan] elemen AI gagal:', describeError(error))
    return { error: imageErrorMessage(error) }
  }
}

/** Kembalikan ke asli: the slide's image from before its layers, and the layers are gone. */
export async function resetSlideLayersAction(input: { postId: string; assetId: string }): Promise<ActionError> {
  const t = await getTranslations('editor.layerActions')
  const { userId } = await requireAccount()
  const { postId, assetId } = input ?? {}
  if (!isUuid(postId) || !isUuid(assetId)) return t('invalid')
  try {
    await deleteUnused(userId, await resetSlideLayers(userId, postId, assetId))
  } catch (error) {
    if (error instanceof LayerError) return t(MESSAGE_OF[error.code])
    console.error('[lapisan] kembali ke asli gagal:', describeError(error))
    return t('resetFailed')
  }
  refresh()
  return null
}

/** "Hasil kurang rapi". */
export async function magicFeedbackAction(input: { assetId: string }): Promise<ActionError> {
  const t = await getTranslations('editor.layerActions')
  const { userId } = await requireAccount()
  const assetId = input?.assetId
  if (!isUuid(assetId)) return t('invalid')
  try {
    unwrap(await db().from('magic_layer_feedback').insert({ user_id: userId, asset_id: assetId }))
    console.info(`[lapisan] hasil kurang rapi: user ${userId} asset ${assetId}`)
    return null
  } catch (error) {
    console.error('[lapisan] masukan gagal disimpan:', describeError(error))
    return t('feedbackFailed')
  }
}

/** The brand logo as an image the doc can draw (a PNG/JPEG copy in the media bucket), made once per logo. */
export async function logoLayerAssetAction(): Promise<{ assetId: string; width: number; height: number } | { error: string }> {
  const t = await getTranslations('editor.layerActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  try {
    const logo = await loadLogoBytes(userId, accountId)
    if (!logo) return { error: t('noLogo') }
    // A PNG keeps the logo's transparency.
    const { data, info } = await sharp(logo).rotate()
      .resize({ width: LOGO_MAX_SIDE, height: LOGO_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .png().toBuffer({ resolveWithObject: true })
    const contentHash = createHash('sha256').update(data).digest('hex')
    const existing = unwrap(await db().from('assets').select('id, width, height').eq('user_id', userId)
      .eq('account_id', accountId).eq('content_hash', contentHash).like('storage_path', `${userId}/layers/%`)
      .limit(1).maybeSingle()) as { id: string; width: number; height: number } | null
    if (existing) return { assetId: existing.id, width: existing.width, height: existing.height }
    const asset = await createAsset(userId, new Blob([new Uint8Array(data)]), info.width, info.height,
      { accountId, origin: 'ai', layer: true, contentHash, locale })
    return { assetId: asset.id, width: asset.width, height: asset.height }
  } catch (error) {
    if (error instanceof StorageFullError) return { error: storageFullMessage(locale) }
    if (error instanceof FileTooLargeError) return { error: fileTooLargeMessage(locale) }
    console.error('[lapisan] logo gagal disiapkan:', describeError(error))
    return { error: t('logoFailed') }
  }
}

/**
 * The owner's own image as a layer: FormData with `file` (from prepareLayerUpload: PNG or JPEG, ≤ 2 MB), `width`
 * and `height`. Stored under <user>/layers/ (never listed in Aset) with origin 'upload', so storage cleanup never
 * offers it as a disposable AI image, e.g. while only an unsaved draft of the editor uses it.
 */
export async function uploadLayerImageAction(
  formData: FormData,
): Promise<{ assetId: string; width: number; height: number } | { error: string }> {
  const t = await getTranslations('editor.layerActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  const file = formData.get('file')
  if (!(file instanceof Blob)) return { error: t('invalid') }
  try {
    const asset = await createAsset(userId, file, Number(formData.get('width')), Number(formData.get('height')),
      { accountId, origin: 'upload', layer: true, locale })
    return { assetId: asset.id, width: asset.width, height: asset.height }
  } catch (error) {
    if (error instanceof StorageFullError) return { error: storageFullMessage(locale) }
    if (error instanceof FileTooLargeError) return { error: fileTooLargeMessage(locale) }
    // createAsset already wrote it in the owner's language.
    if (error instanceof InvalidImageError) return { error: error.message }
    console.error('[lapisan] gambar lapisan gagal diunggah:', describeError(error))
    return { error: t('uploadFailed') }
  }
}

/**
 * A picture the owner copied out of a web page (Google Images and the like put only its address on the clipboard):
 * fetched by the server (public addresses only, JPEG/PNG/WebP/AVIF/GIF, ≤ 8 MB), sized to at most 1600 px and stored as a
 * layer image like uploadLayerImageAction. PNG when the picture may be transparent, else JPEG.
 */
export async function uploadLayerImageFromUrlAction(
  url: unknown,
): Promise<{ assetId: string; width: number; height: number } | { error: string }> {
  const t = await getTranslations('editor.layerActions')
  const locale = await getLocale()
  const { userId, accountId } = await requireAccount()
  if (typeof url !== 'string' || url.length > 4096 || !/^https?:\/\//i.test(url)) return { error: t('pasteUrlInvalid') }
  try {
    const { bytes, jpeg } = await fetchPicture(url)
    // One frame only: an animated GIF or AVIF becomes its first picture.
    const source = sharp(bytes, { pages: 1 }).rotate()
    const meta = await source.metadata()
    const alpha = !jpeg && Boolean(meta.hasAlpha)
    let side = PASTED_MAX_SIDE
    for (let step = 0; step < 8; step++) {
      const resized = source.clone().resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      const { data, info } = await (alpha ? resized.png() : resized.flatten({ background: '#ffffff' }).jpeg({ quality: 88 }))
        .toBuffer({ resolveWithObject: true })
      if (data.length <= MAX_STORED_BYTES) {
        const asset = await createAsset(userId, new Blob([new Uint8Array(data)]), info.width, info.height,
          { accountId, origin: 'upload', layer: true, locale })
        return { assetId: asset.id, width: asset.width, height: asset.height }
      }
      side = Math.floor(side * 0.8)
    }
    return { error: t('pasteUrlTooLarge') }
  } catch (error) {
    if (error instanceof StorageFullError) return { error: storageFullMessage(locale) }
    if (error instanceof FileTooLargeError) return { error: fileTooLargeMessage(locale) }
    if (error instanceof InvalidImageError) return { error: error.message }
    if (error instanceof RemoteFetchError) return { error: t('pasteUrlFailed') }
    console.error('[lapisan] gambar dari alamat web gagal diambil:', describeError(error))
    return { error: t('pasteUrlFailed') }
  }
}
