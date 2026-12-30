import 'server-only'
import { createHash } from 'node:crypto'
import { AiOutputError, loadAccountBrandContext, runLogged } from '../ai'
import type { ContentLanguage } from '../ai-language'
import { getAppSettings, writerModel } from '../app-settings'
import { loadBoostSource, type BoostSource } from '../boost-job'
import { fetchNewsPhoto } from '../boost-photo'
import { getBrandVisual, type BrandVisual } from '../brand'
import { describeError } from '../errors'
import { isGoogleFont } from '../google-fonts'
import { clip } from '../script-options'
import { db } from '../supabase'
import { TEMPLATE_CAPTION_MAX } from '../template-fill-ai'
import { getTikTokTrend } from '../tiktok-trends'
import { canMakeReels, mayUseTikTok } from './access'
import { answered, VideoError } from './error'
import type { JobContext } from './job-runner'
import { updateVideoJob } from './jobs'
import { reelMusic } from './music'
import { REEL_UNITS, VOICES, type VoiceName } from './options'
import { SUPER_PRESETS, superPreset } from './presets'
import { buildReelDoc, filmShare, sceneSpans, type SceneVisuals } from './reel-doc'
import { reelSourceLabel } from './reel-prompt'
import { isGriefOrCrime, reviseReelScript, shortenReel, writeReelScript } from './reel-script'
import { findReelVisuals, type NewsPhoto, type Revise } from './reel-visuals'
import { openTikTok, type TikTok } from './tiktok'
import { readTikTok, type TikTokAngle } from './tiktok-source'
import { docAssetIds } from './timeline'
import { parseVideoDoc } from './validate'
import { speak, type SpokenLine } from './voice'

/** `tiktok`: `trendId` is a film from Viral di TikTok, told with this pillar and angle; without it, a news story. `textStyle`: a text style of `SUPER_PRESETS`. */
export interface ReelPayload { trendId: string; language: ContentLanguage; voice: VoiceName; music: boolean; textStyle?: string; tiktok?: TikTokAngle }

/** A film from Viral di TikTok as a story, with the film itself for its scenes. Asks again who may have it: the job may have waited. */
async function tikTokSource(trendId: string, told: TikTokAngle, { scope, dir, signal }: JobContext, locale: 'id' | 'en'): Promise<BoostSource & { tiktok: TikTok }> {
  const tiktok = (await mayUseTikTok(scope.userId)) ? await openTikTok(scope.userId, signal) : null
  if (!tiktok) throw new VideoError('reels_closed')
  const trend = await getTikTokTrend(trendId)
  if (!trend) throw new VideoError('trend_missing')
  return { ...(await readTikTok(trend, told, tiktok, { dir, signal }, locale)), photo: null, photos: [] }
}

const RATE_PCT = 0
/** The credits under the caption, whole lines only: half an address names nobody. */
const CREDITS_MAX = 1000
/** The photos of the article itself, its main one first: the only pictures of the event. */
const NEWS_PHOTOS_MAX = 6
/** What a card is coloured with; the background and the text colour of a brand kit are the card's own business. */
const CARD_ROLES = ['utama', 'sekunder', 'aksen'] as const
const brandColors = (kit: BrandVisual | null) => CARD_ROLES.flatMap((role) => kit?.colors.find((color) => color.role === role)?.hex ?? [])

/** A Boost story as a finished project: script, voice, subtitles, pictures. Charged once, and only when it is stored. */
export async function makeReel(context: JobContext, { trendId, language, voice, music, textStyle, tiktok: told }: ReelPayload): Promise<void> {
  const { job, scope, dir, signal, report, check } = context
  const locale = language === 'en' ? 'en' : 'id'
  // The switch may have closed since it was queued; it holds no credits yet.
  if (!(await canMakeReels(scope.userId))) throw new VideoError('reels_closed')
  report('reading', 3)
  const film = told ? await tikTokSource(trendId, told, context, locale) : null
  const source = film ?? await loadBoostSource(trendId, locale, signal)
  if (!source) throw new VideoError('trend_missing')
  const { story } = source
  // Without the article the reel would be made of a title. Before the credits are held and anything is drawn or read out.
  if (!story.article.trim()) throw new VideoError('article_unreadable')
  if (isGriefOrCrime(story)) throw new VideoError('story_sensitive')
  // The article is read for this job only: the log keeps its length and a hash, never the words.
  const input = { reel: true, projectId: job.project_id, url: story.url, articleChars: story.article.length, articleHash: createHash('sha256').update(story.article).digest('hex') }
  await runLogged(scope.userId, 'content', input, async () => {
    report('writing', 8)
    const [brand, settings, kit] = await Promise.all([loadAccountBrandContext(scope.userId, scope.accountId), getAppSettings(), getBrandVisual(scope.userId, scope.accountId).catch((error: unknown) => {
      // The cards have colours of their own; a brand kit that can't be read is no reason to fail.
      console.error('[video] warna brand gagal dibaca:', describeError(error))
      return null
    })])
    const voiceLabel = VOICES.find((one) => one.name === voice)!.label
    let script = await writeReelScript(story, brand, language, voiceLabel, signal).catch((error: unknown) => {
      throw error instanceof AiOutputError ? new VideoError('script', error.snippet) : error
    })
    await check()
    const read = (text: string) => speak(scope, { text, voice, ratePct: RATE_PCT }, dir, signal)
    let spoken: SpokenLine[] = []
    for (const [index, scene] of script.scenes.entries()) {
      report('voice', 25 + 15 * index / script.scenes.length)
      spoken.push(await read(scene.say))
    }
    await check()
    report('visuals', 40)
    const photos: NewsPhoto[] = []
    for (const photo of settings.boostNewsPhotos ? [...(source.photo ? [source.photo] : []), ...source.photos].slice(0, NEWS_PHOTOS_MAX) : []) {
      const bytes = await fetchNewsPhoto(photo.url).catch((error: unknown) => {
        signal.throwIfAborted()
        console.error('[video] foto berita gagal diambil:', describeError(error))
        return null
      })
      if (bytes) photos.push({ bytes, label: photo.label, caption: photo.caption, main: photo === source.photo, pageUrl: story.url })
    }
    const spansOf = (lines: SpokenLine[]) => sceneSpans(lines.map((line) => ({ voice: line })))
    const track = music && job.project_id ? await reelMusic(scope, job.project_id) : null
    const look = { colors: brandColors(kit), font: isGoogleFont(kit?.headingFont) ? kit.headingFont : undefined, locale } as const
    const assemble = (visuals: SceneVisuals[]) => buildReelDoc(
      script.scenes.map((scene, index) => ({ scene, voice: spoken[index], visuals: visuals[index] })),
      { voiceName: voice, ratePct: RATE_PCT, calm: script.sensitive, source: reelSourceLabel(story, language), look, music: track, words: (superPreset(textStyle) ?? SUPER_PRESETS[0]).look },
    )
    // Only what changed is read out again. When any of it fails the first script stays, which has its voice already.
    const revise: Revise = async (bare, pictures) => {
      try {
        const next = pictures ? await reviseReelScript(script, bare, pictures, { story, brand, language, voiceLabel, signal }) : shortenReel(script, bare, story, language)
        if (!next) return null
        const lines: SpokenLine[] = []
        for (const { say } of next.script.scenes) {
          const same = script.scenes.findIndex((scene) => scene.say === say)
          lines.push(same >= 0 ? spoken[same] : await read(say))
        }
        ;[script, spoken] = [next.script, lines]
        return { scenes: script.scenes, spansMs: spansOf(spoken), from: next.from }
      } catch (error) {
        signal.throwIfAborted()
        console.error('[video] naskah tidak jadi disesuaikan dengan gambarnya:', describeError(error))
        return null
      }
    }
    // The face of somebody in a TikTok has no place in a story of harm or fraud.
    const tiktok = script.sensitive || script.crime ? null : film?.tiktok ?? await openTikTok(scope.userId, signal)
    const visuals = await findReelVisuals(context, story, script, spansOf(spoken), photos, assemble, (done, step) => report(step, 40 + done * 53), language, revise, tiktok)
    report('assembling', 95)
    const doc = parseVideoDoc(assemble(visuals))
    const credits = [...new Set(doc.clips.filter((item) => item.credit && item.sourceUrl && item.sourceUrl !== story.url).map((item) => `${item.credit.split('\n')[0]} ${item.sourceUrl}`))]
      .reduce((text, line) => (text.length + line.length < CREDITS_MAX ? `${text}\n${line}` : text), '')
    const caption = credits ? `${clip(script.caption, TEMPLATE_CAPTION_MAX - credits.length - 1)}\n${credits}` : script.caption
    if (tiktok) await updateVideoJob(job, { result: { film: Math.round(100 * filmShare(doc)) } })
    await check()
    answered(await db().rpc('finish_video_reel', {
      p_id: job.id, p_lease: job.lease, p_doc: doc, p_media: docAssetIds(doc), p_script: script.scenes, p_caption: caption,
    }))
  }, {
    units: REEL_UNITS, model: writerModel(), logOutput: () => null,
    onReserved: ({ reservation, trialUse }) => updateVideoJob(job, { reservation_id: reservation, trial_use: trialUse }),
  })
}
