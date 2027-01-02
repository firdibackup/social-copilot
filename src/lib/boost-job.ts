import 'server-only'
import sharp from 'sharp'
import { NO_ARTICLE, readArticle, type ArticlePhoto } from './boost-article'
import { drawnCover, newsCover, type CoverSlot } from './boost-photo'
import type { BoostStory } from './boost-script'
import { commonsCoverPrompt, commonsCredit, coverReferences, findCommonsCover, type VisualPlan } from './boost-visual'
import { clip, type ScriptSlide } from './script-options'
import { createAsset } from './assets'
import { describeError } from './errors'
import { boostIllustrationPrompt } from './template-job-options'
import { getTrendIdea } from './trend-ideas'

/** One photo of the outlet's: its address, what the outlet wrote under it ('' when unreadable), and what is printed with it. */
export interface StoryPhoto { url: string; caption: string; label: string }

/** What a Boost FYP job works from: the story, and the outlet's photo when its credit allows it. */
export interface BoostSource {
  story: BoostStory
  /** `label` is what the cover prints: "Foto: <kredit>", or "Foto via <media>" when the outlet's credit can't be read. */
  photo: StoryPhoto | null
  /** The other photos inside the article, for a reel's scenes. */
  photos: StoryPhoto[]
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
    return NO_ARTICLE
  })
  // Never the feed's date: it can be the day the feed picked the story up. Without the page's own day there is none.
  const date = article.published
    ? new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(article.published))
    : ''
  const word = locale === 'en' ? 'Photo' : 'Foto'
  const labelled = ({ url, caption, credit }: ArticlePhoto): StoryPhoto =>
    ({ url, caption, label: credit ? `${word}: ${clip(credit, CREDIT_MAX)}` : `${word} via ${clip(trend.source, CREDIT_MAX)}` })
  return {
    story: { title: trend.title, summary: trend.summary, url: trend.url, source: trend.source, date, article: article.text },
    photo: article.photo && labelled(article.photo),
    photos: article.photos.map(labelled),
  }
}

/** A finished cover picture, stored as a layer image of the owner's. */
export async function storeCover(owner: { userId: string; accountId: string }, image: Buffer, origin: 'ai' | 'upload', locale: 'id' | 'en'): Promise<string> {
  const { width = 0, height = 0 } = await sharp(image).metadata()
  const asset = await createAsset(owner.userId, new Blob([new Uint8Array(image)], { type: 'image/jpeg' }), width, height,
    { accountId: owner.accountId, origin, layer: true, locale })
  return asset.id
}

export interface BoostCover {
  image: Buffer
  from: 'artikel' | 'commons' | 'ai'
  /** What the cover prints on its photo; null for a picture that is AI's alone. */
  label: string | null
  /** Who took the Commons photos and under what licence, for the caption. */
  credit: string
  /** The Commons pages of those photos. */
  pages: string[]
}

/** One image request: the prompt, its input pictures (data URLs) and the size. */
export type DrawCover = (prompt: string, images: string[], size: string) => Promise<Buffer>

const COVER_SIZE = '1088x1360'

/**
 * The cover's picture, best source first (the owner's order of 15 Dec 2026): the outlet's photo when it is good enough
 * (its own pixels, with its surroundings drawn on), else free photos from Wikimedia Commons blended into one scene that
 * carries the hook, else a picture by AI alone. A sensitive story's Commons photo is shown as taken, never blended.
 * `draw` is null when the owner turned AI pictures off. Null when there is no picture at all.
 */
export async function makeBoostCover(
  source: BoostSource,
  hook: Pick<ScriptSlide, 'title' | 'body' | 'visualAsked'>,
  newsPhoto: Buffer | null,
  plan: VisualPlan | null,
  slot: CoverSlot,
  draw: DrawCover | null,
  locale: 'id' | 'en',
  signal: AbortSignal,
): Promise<BoostCover | null> {
  const extend = draw && ((prompt: string, image: string, size: string) => draw(prompt, [image], size))
  const failed = (what: string) => (error: unknown) => {
    if (signal.aborted) throw error
    console.error(`[boost] ${what}:`, describeError(error))
    return null
  }
  const photographed = (photo: Buffer) => newsCover(photo, slot, extend, failed('latar foto gagal diperluas AI, pakai latar blur'))

  // The owner described the cover's picture: that one is drawn, not a photo found for the story.
  const asked = draw && hook.visualAsked ? draw : null
  // Without a plan the photo was never judged: its credit and size already passed.
  if (!asked && newsPhoto && source.photo && (plan?.newsPhotoFits ?? true)) {
    const made = await photographed(newsPhoto).catch(failed('foto berita gagal dipakai'))
    if (made) {
      const changed = locale === 'en' ? 'extended by AI' : 'latar diperluas AI'
      return { image: made.image, from: 'artikel', label: made.extended ? `${source.photo.label} · ${changed}` : source.photo.label, credit: '', pages: [] }
    }
  }
  const commons = !asked && plan && await findCommonsCover(source.story, hook.title, plan, signal).catch(failed('foto Wikimedia gagal dicari'))
  if (commons) {
    const blend = draw && !plan.sensitive
    const image = blend
      ? await coverReferences(commons).then((images) => draw(commonsCoverPrompt(commons, source.story, hook.title, plan.mood), images, COVER_SIZE))
        .then((picture) => drawnCover(picture, slot)).catch(failed('foto Wikimedia gagal dipadukan'))
      : null
    const single = image ? commons : { ...commons, photos: commons.photos.slice(0, 1) }
    const made = image ?? await photographed(single.photos[0].bytes).then((cover) => cover.image).catch(failed('foto Wikimedia gagal dipakai'))
    if (made) {
      const { label, caption } = commonsCredit(single, locale, image !== null)
      return { image: made, from: 'commons', label, credit: caption, pages: single.photos.map(({ photo }) => photo.pageUrl) }
    }
  }
  if (!draw) return null
  const prompt = boostIllustrationPrompt(source.story.title, hook, { scene: plan?.cover, mood: plan?.mood, shape: 'tall' })
  const image = await draw(prompt, [], COVER_SIZE).then((picture) => drawnCover(picture, slot)).catch(failed('cover AI gagal dibuat'))
  return image && { image, from: 'ai', label: null, credit: '', pages: [] }
}
