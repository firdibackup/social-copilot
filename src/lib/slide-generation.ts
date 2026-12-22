import 'server-only'
import { runLogged } from './ai'
import { imageModel } from './app-settings'
import { createAsset, deleteAsset, loadAssetBytes } from './assets'
import { loadLogoStamp } from './brand'
import type { SlideRole } from './brand-options'
import { postPalette } from './content-jobs'
import { describeError } from './errors'
import { GenerationCancelled, slideAttemptActive, watchGeneration } from './generation-cancellation'
import { drawImage, imageErrorMessage, imageLog, type DrawnImage } from './image-ai'
import type { ImageFormat } from './image-options'
import { stampLogo } from './logo-stamp'
import { stampMarks } from './mark-stamp'
import { RouterApiError } from './nine-router'
import { getPost, type Post } from './posts'
import { toReferenceDataUrl, toSlideJpeg } from './slide-image'
import { queueSlideLayers, type SlideLayerJob } from './slide-layer-jobs'
import {
  attachSlide,
  failSlide,
  findInnerSlideAsset,
  listUnfinishedSlides,
  requeueSlide,
  SlideError,
  type ClaimedSlide,
} from './slides'

/** The worker takes a slide at most this many times before it fails for the owner to try again. */
export const MAX_SLIDE_ATTEMPTS = 3
/** Waits before the 2nd and 3rd try. */
const RETRY_DELAYS_MS = [30_000, 120_000]

/**
 * The provider's image as an Instagram-ready JPEG in Aset. With `withLogo`, the brand logo is stamped on it first,
 * at the place and size of Brand › Logo: the same on every slide, where the image model would draw it differently
 * each time. A logo that cannot be stamped leaves the slide without one instead of failing it.
 */
export async function storeSlideImage(
  userId: string,
  accountId: string | null,
  drawn: DrawnImage,
  format: ImageFormat,
  withLogo = false,
): Promise<string> {
  let bytes = drawn.bytes
  if (withLogo && accountId) {
    try {
      const logo = await loadLogoStamp(userId, accountId)
      if (logo) bytes = await stampLogo(bytes, format, logo.bytes, logo.placement)
    } catch (error) {
      console.error('[slide] logo gagal ditempel:', describeError(error))
    }
  }
  if (drawn.marks.marks.length > 0) {
    try {
      bytes = await stampMarks(bytes, format, drawn.marks.marks, drawn.marks.slide, drawn.marks.handle)
    } catch (error) {
      console.error('[slide] detail template gagal ditempel:', describeError(error))
    }
  }
  const image = await toSlideJpeg(bytes, format)
  const asset = await createAsset(userId, new Blob([image.bytes.slice().buffer]), image.width, image.height, {
    accountId: accountId ?? undefined,
    origin: 'ai',
    enforceQuota: false,
  })
  return asset.id
}

/**
 * For an inner slide, the post's first inner slide already made (other than `exceptAssetId`), small, so all inner
 * slides keep one look. Cover and CTA get none: they follow only their own reference, never another slide.
 */
export async function innerSiblingImage(
  userId: string,
  post: Post,
  role: SlideRole | null,
  exceptAssetId: string | null,
): Promise<string | null> {
  if (role !== 'isi') return null
  const assetIds = post.media.map((item) => item.assetId)
  const sibling = await findInnerSlideAsset(userId, post.id, assetIds, exceptAssetId)
  const bytes = sibling ? await loadAssetBytes(userId, sibling) : null
  return bytes ? toReferenceDataUrl(bytes) : null
}

/** 9Router unreachable or too slow, throttled, or failing on its side: worth another try. */
export function isTransientSlideError(error: unknown): boolean {
  return error instanceof RouterApiError && (error.status === 0 || error.status === 429 || error.status >= 500)
}

/**
 * Makes one claimed slide's image and puts it into the post. It was paid with the post, so it costs nothing.
 * A passing failure puts the slide back in the queue until MAX_SLIDE_ATTEMPTS; any other failure fails it with a
 * message for the owner.
 */
export async function processSlide({ userId, accountId, attemptCount, slide, lease }: ClaimedSlide): Promise<void> {
  let watch: Awaited<ReturnType<typeof watchGeneration>> | undefined
  let assetId: string | null = null
  let attached: string | null = null
  try {
    watch = await watchGeneration(() => slideAttemptActive(slide.id, lease))
    await runLogged(
      userId,
      'content_slide',
      { postId: slide.postId, position: slide.position, headline: slide.headline, scene: slide.scene },
      async () => {
        const [post, unfinished, palette] = await Promise.all([
          getPost(userId, slide.postId), listUnfinishedSlides(userId, slide.postId), postPalette(userId, slide.postId),
        ])
        if (!post) throw new SlideError('Post tidak ditemukan.')
        await watch!.check()
        const count = post.media.length + unfinished.length
        const drawn = await drawImage(userId, accountId, {
          headline: slide.headline,
          scene: slide.scene,
          format: slide.format,
          referenceImageId: slide.referenceImageId,
          example: slide.example,
          productGroupIds: slide.productGroupIds,
          includeLogo: slide.includeLogo,
          // A slide with a reference or example follows that, never another AI slide (drawImage drops it too).
          siblingImage: slide.referenceImageId || slide.example ? null : await innerSiblingImage(userId, post, slide.role, null),
          edit: null,
          attachment: slide.attachmentPath ? { path: slide.attachmentPath, note: slide.attachmentNote } : null,
          slide: count > 1 ? { index: Math.min(slide.position + 1, count), count, role: slide.role } : null,
          palette,
        }, watch!.signal)
        await watch!.check()
        assetId = await storeSlideImage(userId, accountId, drawn, slide.format, slide.includeLogo)
        await attachSlide(slide.id, assetId, lease)
        attached = assetId
        assetId = null
        return drawn
      },
      { model: await imageModel(), logOutput: imageLog },
    )
    if (attached && accountId) await queueAutoLayers({ asset_id: attached, user_id: userId, account_id: accountId, post_id: slide.postId })
  } catch (error) {
    if (assetId) await deleteAsset(userId, assetId).catch((failure) => console.error('[slide] gambar sementara gagal dibersihkan:', describeError(failure)))
    if (error instanceof GenerationCancelled) return
    const message = error instanceof SlideError ? error.message : imageErrorMessage(error)
    if (!(error instanceof SlideError)) console.error('[slide] gagal dibuat:', describeError(error))
    try {
      if (isTransientSlideError(error) && attemptCount < MAX_SLIDE_ATTEMPTS) {
        await requeueSlide(slide.id, message, RETRY_DELAYS_MS[Math.min(attemptCount, RETRY_DELAYS_MS.length) - 1], lease)
      } else {
        await failSlide(slide.id, message, lease)
      }
    } catch (failure) {
      // The slide stays generating and is taken again after 5 minutes.
      console.error('[slide] status gagal disimpan:', describeError(failure))
    }
  } finally {
    watch?.stop()
  }
}

/** Pisah ajaib made ahead for the new slide; the slide itself is done either way. */
async function queueAutoLayers(job: SlideLayerJob): Promise<void> {
  try {
    await queueSlideLayers(job)
  } catch (error) {
    console.error('[slide] pisah ajaib otomatis gagal diantrekan:', describeError(error))
  }
}
