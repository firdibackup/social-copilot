import 'server-only'
import sharp from 'sharp'
import { createAsset, deleteAsset, loadAssetBytes } from './assets'
import { getBrandVisual } from './brand'
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from './design-styles'
import { describeError } from './errors'
import type { Locale } from '@/i18n/locale-config'
import { isFontName, type LayerDoc } from './layer-doc'
import { buildDoc, splitSlide, type GraphicKind, type PlacedGraphic } from './magic-layers'
import { LayerError } from './slide-layers'

export type SlideSplit = Awaited<ReturnType<typeof splitSlide>>

/**
 * Pisah ajaib on one flat slide, for the editor's button and the worker alike: splits the slide image, stores the
 * clean background, the object and the pictures as layer images, and hands the doc to `finish` to record. Images
 * stored before a failure are deleted again. Charging is the caller's (runLogged around it).
 */
export async function makeMagicLayers(input: {
  userId: string
  accountId: string
  assetId: string
  width: number
  height: number
  splitObject: boolean
  /** Names of the picture layers, in the owner's language. */
  labels: Record<GraphicKind, string>
  locale?: Locale
  signal?: AbortSignal
  /** Throws when the run was cancelled; called before each step that keeps something. */
  check?: () => Promise<void>
  finish: (baseAssetId: string, doc: LayerDoc) => Promise<void>
}): Promise<SlideSplit> {
  const { userId, accountId, width, height } = input
  const created: string[] = []
  try {
    const bytes = await loadAssetBytes(userId, input.assetId)
    if (!bytes) throw new LayerError('slide_not_found')
    const split = await splitSlide({ bytes, width, height, splitObject: input.splitObject }, input.signal)
    await input.check?.()
    // Already paid for, so past the quota too (like a slide job).
    const store = async (image: Uint8Array, w: number, h: number) => {
      const asset = await createAsset(userId, new Blob([image.slice().buffer]), w, h,
        { accountId, origin: 'ai', layer: true, enforceQuota: false, locale: input.locale })
      created.push(asset.id)
      return asset.id
    }
    const baseAssetId = await store(split.background, width, height)
    let object: Parameters<typeof buildDoc>[4] = null
    if (split.object) {
      const { png, ...box } = split.object
      const meta = await sharp(png).metadata()
      object = { ...box, assetId: await store(png, meta.width, meta.height) }
    }
    // Each crop is exactly its box (w × h), cut from the original slide.
    const images: PlacedGraphic[] = []
    for (const { bytes: crop, ...box } of split.images) images.push({ ...box, assetId: await store(crop, box.w, box.h) })
    const visual = await getBrandVisual(userId, accountId)
    const fonts = {
      heading: isFontName(visual?.headingFont) ? visual.headingFont : DEFAULT_HEADING_FONT,
      body: isFontName(visual?.bodyFont) ? visual.bodyFont : DEFAULT_BODY_FONT,
    }
    const doc = buildDoc(width, height, split.blocks, fonts, object, { images, shapes: split.shapes, labels: input.labels })
    await input.check?.()
    await input.finish(baseAssetId, doc)
    created.length = 0
    return split
  } finally {
    await Promise.all(created.map((id) => deleteAsset(userId, id)
      .catch((failure) => console.error('[lapisan] gambar sementara gagal dibersihkan:', describeError(failure)))))
  }
}
