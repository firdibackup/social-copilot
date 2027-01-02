import 'server-only'
import { runLogged } from './ai'
import { imageModel } from './app-settings'
import { createAsset, deleteAsset, loadAssetBytes } from './assets'
import { loadLogoStamp } from './brand'
import type { SlideRole } from './brand-options'
import { postLook } from './content-jobs'
import { describeError } from './errors'
import { GenerationCancelled, slideAttemptActive, watchGeneration } from './generation-cancellation'
import { drawImage, imageErrorMessage, imageLog, PhotoAreaMissing, polaSlide, type DrawnImage } from './image-ai'
import type { ImageFormat, SlideDesign } from './image-options'
import { stampLogo } from './logo-stamp'
import { stampMarks } from './mark-stamp'
import { ImageChannelsBusy, isRefusedPrompt, RouterApiError } from './nine-router'
import { POLA_LOGO_AREA } from './pola-gpt'
import { returnPostCharge } from './post-charge'
import { getPost, type Post } from './posts'
import { padToFormat, toReferenceDataUrl, toSlideJpeg, toSystemDataUrl } from './slide-image'
import { composeScene, shownChanges } from './slide-photos'
import { loadDesignSet, postDesignSlides } from './template-sets'
import { parseSlots } from './template-system'
import {
  attachSlide,
  claimSlideAgain,
  failSlide,
  findSlideAsset,
  findSlideAssetAt,
  keepScene,
  listUnfinishedSlides,
  requeueSlide,
  SlideError,
  type ClaimedSlide,
} from './slides'

/** The worker takes a slide at most this many times before it fails for the owner to try again. */
export const MAX_SLIDE_ATTEMPTS = 3
/** Waits before the 2nd and 3rd try: short, as the owner waits for the post and the next try queues for its turn anyway. */
const RETRY_DELAYS_MS = [10_000, 30_000]
/** A slide that only waited for Google Gemini VPS's turn goes back this soon, its try not counted. */
const BUSY_DELAY_MS = 10_000
/** A slide being drawn renews its claim this often, so a slow image is never taken by another slot after 5 minutes. */
const HEARTBEAT_MS = 20_000

/**
 * The provider's image as an Instagram-ready JPEG in Aset. With `withLogo`, the brand logo is stamped on it first,
 * at the place and size of Brand › Logo: the same on every slide, where the image model would draw it differently
 * each time. A logo that cannot be stamped leaves the slide without one instead of failing it. A pola slide is fitted
 * whole instead of cropped (the model returns 3:4, and a crop cut its top logo row and bottom button), with the logo in
 * the top-left place its prompt keeps empty.
 */
export async function storeSlideImage(
  userId: string,
  accountId: string | null,
  drawn: DrawnImage,
  format: ImageFormat,
  withLogo = false,
): Promise<string> {
  let bytes = drawn.pola ? await padToFormat(drawn.bytes, format, drawn.edgeTrim ?? 0) : drawn.bytes
  if (withLogo && accountId) {
    try {
      const logo = await loadLogoStamp(userId, accountId)
      if (logo) bytes = await stampLogo(bytes, format, logo.bytes, logo.placement, drawn.pola && drawn.logoArea !== false ? POLA_LOGO_AREA : undefined)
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
 * The slide another one keeps its look from, small: for a pola slide after the cover, the finished cover (the spec's
 * "slide 1 as reference"); for any other inner slide, the post's first inner slide already made (other than
 * `exceptAssetId`). Other covers and CTAs get none: they follow only their own reference, never another slide.
 */
export async function siblingImage(
  userId: string,
  post: Post,
  role: SlideRole | null,
  exceptAssetId: string | null,
  pola = false,
): Promise<string | null> {
  const follows: SlideRole | null = pola ? (role === 'cover' ? null : 'cover') : role === 'isi' ? 'isi' : null
  if (!follows) return null
  const assetIds = post.media.map((item) => item.assetId)
  const sibling = await findSlideAsset(userId, post.id, follows, assetIds, exceptAssetId)
  const bytes = sibling ? await loadAssetBytes(userId, sibling) : null
  return bytes ? toReferenceDataUrl(bytes) : null
}

/**
 * A template slide's design images (template-system.ts): every template slide of the post's design, its finished
 * cover and the slide just before this one. Null for any other slide, and when the template cannot be loaded: the
 * slide is then drawn from its own reference alone.
 */
export async function slideDesign(userId: string, post: Post, slide: { headline: string; role: SlideRole | null; position: number }): Promise<SlideDesign | null> {
  if (!parseSlots(slide.headline)) return null
  const set = await loadDesignSet(userId, await postDesignSlides(userId, post.id))
  if (!set) return null
  const assetIds = post.media.map((item) => item.assetId)
  const finished = async (position: number) => {
    if (position < 0 || position >= slide.position) return null
    const id = await findSlideAssetAt(userId, post.id, position, assetIds)
    const bytes = id ? await loadAssetBytes(userId, id) : null
    return bytes ? toSystemDataUrl(bytes) : null
  }
  const [cover, previous] = await Promise.all([finished(0), slide.position > 1 ? finished(slide.position - 1) : null])
  return { templates: set.templates, pack: set.pack, marks: set.marks[slide.role ?? 'isi'] ?? set.marks.single ?? [], cover, previous }
}

/** Anything but a prompt the model turned down: worth another try, also a channel that refuses its account (403) or a slide with no place left for the owner's photo. */
export function isTransientSlideError(error: unknown): boolean {
  return error instanceof PhotoAreaMissing || error instanceof RouterApiError && !isRefusedPrompt(error)
}

/**
 * Makes one claimed slide's image and puts it into the post. It was paid with the post, so it costs nothing.
 * A passing failure puts the slide back in the queue until MAX_SLIDE_ATTEMPTS; any other failure fails it with a
 * message for the owner.
 */
export async function processSlide({ userId, accountId, attemptCount, slide, lease }: ClaimedSlide): Promise<void> {
  let watch: Awaited<ReturnType<typeof watchGeneration>> | undefined
  let assetId: string | null = null
  const beat = setInterval(() => {
    void claimSlideAgain(slide.id, lease).catch(() => undefined)
  }, HEARTBEAT_MS)
  try {
    watch = await watchGeneration(() => slideAttemptActive(slide.id, lease))
    await runLogged(
      userId,
      'content_slide',
      { postId: slide.postId, position: slide.position, headline: slide.headline, scene: slide.scene },
      async () => {
        const [post, unfinished, { palette, original, style, language }] = await Promise.all([
          getPost(userId, slide.postId), listUnfinishedSlides(userId, slide.postId), postLook(userId, slide.postId),
        ])
        if (!post) throw new SlideError('Post tidak ditemukan.')
        await watch!.check()
        const count = post.media.length + unfinished.length
        const position = count > 1 ? { index: Math.min(slide.position + 1, count), count, role: slide.role } : null
        const pola = polaSlide({ ...slide, slide: position }) !== null
        const design = await slideDesign(userId, post, slide)
        const drawn = await drawImage(userId, accountId, {
          headline: slide.headline,
          scene: slide.scene,
          format: slide.format,
          referenceImageId: slide.referenceImageId,
          example: slide.example,
          productGroupIds: slide.productGroupIds,
          photoIds: slide.photoIds,
          photoChanges: slide.photoChanges,
          attachedPhoto: slide.attachmentPath,
          includeLogo: slide.includeLogo,
          // A slide with a reference or example follows that, never another AI slide (drawImage drops it too).
          siblingImage: slide.referenceImageId || slide.example || design ? null : await siblingImage(userId, post, slide.role, null, pola),
          edit: null,
          attachment: slide.attachmentPath && slide.attachmentNote ? { path: slide.attachmentPath, note: slide.attachmentNote } : null,
          slide: position,
          palette,
          original,
          style,
          language,
          design,
          postId: slide.postId,
        }, watch!.signal)
        await watch!.check()
        assetId = await storeSlideImage(userId, accountId, drawn, slide.format, slide.includeLogo)
        if (drawn.kept.length > 0) await keepScene(slide.id, composeScene(slide.scene, slide.photoIds, shownChanges(slide.photoChanges, drawn.kept)), lease)
        await attachSlide(slide.id, assetId, lease)
        assetId = null
        return drawn
      },
      { model: await imageModel(), logOutput: imageLog },
    )
  } catch (error) {
    if (assetId) await deleteAsset(userId, assetId).catch((failure) => console.error('[slide] gambar sementara gagal dibersihkan:', describeError(failure)))
    if (error instanceof GenerationCancelled) return
    const message = error instanceof SlideError ? error.message : imageErrorMessage(error)
    if (error instanceof ImageChannelsBusy) console.warn('[slide] menunggu giliran Google Gemini VPS')
    else if (!(error instanceof SlideError)) console.error('[slide] gagal dibuat:', describeError(error))
    try {
      if (error instanceof ImageChannelsBusy) {
        await requeueSlide(slide.id, message, BUSY_DELAY_MS, lease, attemptCount)
      } else if (isTransientSlideError(error) && attemptCount < MAX_SLIDE_ATTEMPTS) {
        await requeueSlide(slide.id, message, RETRY_DELAYS_MS[Math.min(attemptCount, RETRY_DELAYS_MS.length) - 1], lease)
      } else {
        await failSlide(slide.id, message, lease)
        await returnPostCharge(userId, slide.postId)
      }
    } catch (failure) {
      // The slide stays generating and is taken again after 5 minutes.
      console.error('[slide] status gagal disimpan:', describeError(failure))
    }
  } finally {
    clearInterval(beat)
    watch?.stop()
  }
}
