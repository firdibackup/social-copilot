import 'server-only'
import sharp from 'sharp'
import { readArticle, type Article } from './boost-article'
import { fetchNewsPhoto, newsCover } from './boost-photo'
import type { BoostStory } from './boost-script'
import { createAsset } from './assets'
import { describeError } from './errors'
import { getTrendIdea } from './trend-ideas'

/** What a Boost FYP job works from: the story, and the outlet's own photo with its credit when the filter allows it. */
export interface BoostSource {
  story: BoostStory
  photo: Article['photo']
}

/** Longer credits are cut: the line under the photo stays one line. */
const CREDIT_MAX = 40

/**
 * The trend behind a Boost idea with its article read now (all its pages, never Republika or ANTARA). Null when the
 * trend is gone (trends are kept 7 days): the idea is then made as an ordinary news template from its brief.
 */
export async function loadBoostSource(trendId: string, locale: 'id' | 'en', signal: AbortSignal): Promise<BoostSource | null> {
  const trend = await getTrendIdea(trendId)
  if (!trend) return null
  const article = await readArticle(trend.url, trend.imageUrl, trend.source, signal).catch((error) => {
    if (signal.aborted) throw error
    // The RSS summary still makes a shorter carousel.
    console.error('[boost] artikel gagal dibaca, pakai ringkasan:', describeError(error))
    return { text: '', photo: null }
  })
  const date = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' })
    .format(new Date(trend.publishedAt))
  const credit = article.photo ? Array.from(article.photo.credit.trim()) : []
  return {
    story: { title: trend.title, summary: trend.summary, url: trend.url, source: trend.source, date, article: article.text },
    photo: article.photo ? { url: article.photo.url, credit: credit.length > CREDIT_MAX ? `${credit.slice(0, CREDIT_MAX - 1).join('')}…` : credit.join('') } : null,
  }
}

/**
 * The cover slot's picture from the news photo (newsCover: a 16:9 band over a blur of itself), stored as a layer
 * image of the owner's. Null when the photo can't be read or is too small: the cover is then a text card.
 */
export async function boostCoverAsset(
  owner: { userId: string; accountId: string },
  url: string,
  slot: { width: number; height: number; y: number },
  locale: 'id' | 'en',
  signal: AbortSignal,
): Promise<string | null> {
  const photo = await fetchNewsPhoto(url, signal)
  if (!photo) return null
  const cover = await newsCover(photo, slot.width, slot.height, Math.max(0, -slot.y))
  const { width = slot.width, height = slot.height } = await sharp(cover).metadata()
  const asset = await createAsset(owner.userId, new Blob([new Uint8Array(cover)], { type: 'image/jpeg' }), width, height,
    { accountId: owner.accountId, origin: 'upload', layer: true, locale })
  return asset.id
}
