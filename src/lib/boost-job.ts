import 'server-only'
import sharp from 'sharp'
import { readArticle } from './boost-article'
import { newsCover, type CoverSlot } from './boost-photo'
import type { BoostStory } from './boost-script'
import { clip } from './script-options'
import { createAsset } from './assets'
import { describeError } from './errors'
import { getTrendIdea } from './trend-ideas'

/** What a Boost FYP job works from: the story, and the outlet's photo when its credit allows it. */
export interface BoostSource {
  story: BoostStory
  /** `label` is what the cover prints: "Foto: <kredit>", or "Foto via <media>" when the outlet's credit can't be read. */
  photo: { url: string; label: string } | null
}

/** Longer credits are cut: the line under the photo stays one line. */
const CREDIT_MAX = 32

/**
 * The trend behind a Boost idea with its article read now (all its pages, never Republika or ANTARA). Null when the
 * trend is gone (trends are kept 7 days): the idea is then made as an ordinary news template from its brief.
 */
export async function loadBoostSource(trendId: string, locale: 'id' | 'en', signal: AbortSignal): Promise<BoostSource | null> {
  const trend = await getTrendIdea(trendId)
  if (!trend) return null
  const article = await readArticle(trend.url, trend.imageUrl, signal).catch((error) => {
    if (signal.aborted) throw error
    // The RSS summary still makes a shorter carousel.
    console.error('[boost] artikel gagal dibaca, pakai ringkasan:', describeError(error))
    return { text: '', photo: null }
  })
  const date = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' })
    .format(new Date(trend.publishedAt))
  const word = locale === 'en' ? 'Photo' : 'Foto'
  return {
    story: { title: trend.title, summary: trend.summary, url: trend.url, source: trend.source, date, article: article.text },
    photo: article.photo && {
      url: article.photo.url,
      label: article.photo.credit ? `${word}: ${clip(article.photo.credit, CREDIT_MAX)}` : `${word} via ${clip(trend.source, CREDIT_MAX)}`,
    },
  }
}

/**
 * The cover slot's picture from the news photo (newsCover: the photo on top, its surroundings drawn on below by
 * `extend`), stored as a layer image of the owner's.
 */
export async function boostCoverAsset(
  owner: { userId: string; accountId: string },
  photo: Buffer,
  slot: CoverSlot,
  extend: Parameters<typeof newsCover>[2],
  locale: 'id' | 'en',
): Promise<{ assetId: string; extended: boolean }> {
  const { image, extended } = await newsCover(photo, slot, extend,
    (error) => console.error('[boost] foto berita gagal diperluas AI, pakai latar blur:', describeError(error)))
  const { width = slot.width, height = slot.height } = await sharp(image).metadata()
  const asset = await createAsset(owner.userId, new Blob([new Uint8Array(image)], { type: 'image/jpeg' }), width, height,
    { accountId: owner.accountId, origin: 'upload', layer: true, locale })
  return { assetId: asset.id, extended }
}
