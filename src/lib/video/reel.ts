import 'server-only'
import { createHash } from 'node:crypto'
import { AiOutputError, loadAccountBrandContext, runLogged } from '../ai'
import type { ContentLanguage } from '../ai-language'
import { getAppSettings } from '../app-settings'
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
import { makeCover } from './cover-auto'
import { answered, VideoError } from './error'
import type { JobContext } from './job-runner'
import { updateVideoJob } from './jobs'
import { reelMusic } from './music'
import { REEL_UNITS, VOICES, type VoiceName } from './options'
import { buildReelDoc, filmShare, sceneSpans, type ReelVisual } from './reel-doc'
import { NARRATORS, writeNarration } from './reel-narration'
import { reelSourceLabel } from './reel-prompt'
import { isGriefOrCrime, writeReelScript } from './reel-script'
import { scriptLines, scriptText, type ReelDraft, type ReelLength } from './reel-text'
import { findReelVisuals, type NewsPhoto } from './reel-visuals'
import { openTikTok, type TikTok } from './tiktok'
import { readTikTok, type TikTokAngle } from './tiktok-source'
import { docAssetIds } from './timeline'
import { parseVideoDoc } from './validate'
import { speak, type SpokenLine } from './voice'

/**
 * `tiktok`: `trendId` is a film from Viral di TikTok, told with this pillar and angle; without it, a news story. `textStyle`:
 * how the spoken words stand on the screen, the id of one of `SUPER_PRESETS`; the first of them without one. `script`: the
 * text its owner approved, read out as it stands; without it (a reel asked for before scripts were approved) it is written here.
 */
export interface ReelPayload { trendId: string; language: ContentLanguage; voice: VoiceName; music: boolean; textStyle?: string; tiktok?: TikTokAngle; length?: ReelLength; script?: string }

/** A film from Viral di TikTok as a story, with the film itself for its scenes. Asks again who may have it: the job may have waited. */
async function tikTokSource(trendId: string, told: TikTokAngle, { scope, dir, signal }: JobContext, locale: 'id' | 'en'): Promise<BoostSource & { tiktok: TikTok }> {
  const tiktok = (await mayUseTikTok(scope.userId)) ? await openTikTok(scope.userId, signal) : null
  if (!tiktok) throw new VideoError('reels_closed')
  const trend = await getTikTokTrend(trendId)
  if (!trend) throw new VideoError('trend_missing')
  return { ...(await readTikTok(trend, told, tiktok, { dir, signal }, locale)), photo: null, photos: [] }
}

/** The credits under the caption, whole lines only: half an address names nobody. */
const CREDITS_MAX = 1000
/** The photos of the article itself, its main one first: the only pictures of the event. */
const NEWS_PHOTOS_MAX = 6
/** What the frame around a wide photo is coloured with. */
const FRAME_ROLES = ['utama', 'sekunder', 'aksen'] as const
const brandColors = (kit: BrandVisual | null) => FRAME_ROLES.flatMap((role) => kit?.colors.find((color) => color.role === role)?.hex ?? [])

/** What a reel tells of, read again by every job. Refuses before anything is written, drawn or charged. */
async function readSource(context: JobContext, { trendId, language, tiktok: told }: ReelPayload): Promise<BoostSource & { tiktok?: TikTok }> {
  const { scope, signal, report } = context
  const locale = language === 'en' ? 'en' : 'id'
  // The switch may have closed since it was queued; it holds no credits yet.
  if (!(await canMakeReels(scope.userId))) throw new VideoError('reels_closed')
  report('reading', 3)
  const source = told ? await tikTokSource(trendId, told, context, locale) : await loadBoostSource(trendId, locale, signal)
  if (!source) throw new VideoError('trend_missing')
  const { story } = source
  // Without the article the reel would be made of a title. Before the credits are held and anything is drawn or read out.
  if (!story.article.trim()) throw new VideoError('article_unreadable')
  if (isGriefOrCrime(story)) throw new VideoError('story_sensitive')
  return source
}

/** The article is read for one job only: the log keeps its length and a hash, never the words. */
const logInput = ({ project_id }: JobContext['job'], { url, article }: BoostSource['story']) =>
  ({ projectId: project_id, url, articleChars: article.length, articleHash: createHash('sha256').update(article).digest('hex') })

/** The script alone, for its owner to read, change and approve. Costs them nothing; the day's limit of the kind keeps it from being used without end. */
export async function writeReelDraft(context: JobContext, payload: ReelPayload): Promise<ReelDraft> {
  const { job, scope, signal, report } = context
  const { story } = await readSource(context, payload)
  const length = payload.length ?? 'lengkap'
  return runLogged(scope.userId, 'content', { reelScript: true, length, ...logInput(job, story) }, async () => {
    report('writing', 20)
    const { lines, thin } = await writeNarration(story, payload.language, signal, length).catch((error: unknown) => {
      if (error instanceof AiOutputError) throw new VideoError('script_missing', error.snippet)
      // The other answer says that credits came back, and none were held.
      throw error instanceof VideoError && error.code === 'script' ? new VideoError('script_missing', error.message) : error
    })
    return { text: scriptText(lines), length, thin }
  }, { cost: 0, model: NARRATORS[0], logOutput: () => null })
}

/** A Boost story as a finished project: voice, subtitles, pictures, from the approved script. Charged once, and only when it is stored. */
export async function makeReel(context: JobContext, payload: ReelPayload): Promise<void> {
  const { job, scope, dir, signal, report, check } = context
  const { language, voice, music, textStyle } = payload
  const locale = language === 'en' ? 'en' : 'id'
  const source = await readSource(context, payload)
  const { story } = source
  const input = { reel: true, ...logInput(job, story) }
  await runLogged(scope.userId, 'content', input, async () => {
    report('dressing', 8)
    const [brand, settings, kit] = await Promise.all([loadAccountBrandContext(scope.userId, scope.accountId), getAppSettings(), getBrandVisual(scope.userId, scope.accountId).catch((error: unknown) => {
      // The frames have colours of their own; a brand kit that can't be read is no reason to fail.
      console.error('[video] warna brand gagal dibaca:', describeError(error))
      return null
    })])
    const script = await writeReelScript(story, brand, language, signal, payload.script === undefined ? undefined : scriptLines(payload.script)).catch((error: unknown) => {
      throw error instanceof AiOutputError ? new VideoError('script', error.snippet) : error
    })
    await check()
    const ratePct = VOICES.find((one) => one.name === voice)?.pace ?? 0
    const spoken: SpokenLine[] = []
    for (const [index, scene] of script.scenes.entries()) {
      report('voice', 25 + 15 * index / script.scenes.length)
      spoken.push(await speak(scope, { text: scene.say, voice, ratePct }, dir, signal))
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
    const track = music && job.project_id ? await reelMusic(scope, job.project_id) : null
    const look = { colors: brandColors(kit), font: isGoogleFont(kit?.headingFont) ? kit.headingFont : undefined, locale } as const
    const assemble = (visuals: ReelVisual[][]) => buildReelDoc(
      script.scenes.map((scene, index) => ({ scene, voice: spoken[index], visuals: visuals[index] })),
      { voiceName: voice, ratePct, calm: script.sensitive, source: reelSourceLabel(story, language), textStyle, look, music: track },
    )
    // The face of somebody in a TikTok has no place in a story of harm or fraud.
    const tiktok = script.sensitive || script.crime ? null : source.tiktok ?? await openTikTok(scope.userId, signal)
    const visuals = await findReelVisuals(context, story, script, sceneSpans(spoken.map((voice) => ({ voice }))), photos, assemble, (done, step) => report(step, 40 + done * 53), language, tiktok)
    report('assembling', 95)
    const doc = parseVideoDoc(assemble(visuals))
    const credits = [...new Set(doc.clips.filter((item) => item.credit && item.sourceUrl && item.sourceUrl !== story.url).map((item) => `${item.credit.split('\n')[0]} ${item.sourceUrl}`))]
      .reduce((text, line) => (text.length + line.length < CREDITS_MAX ? `${text}\n${line}` : text), '')
    // The hashtags stay last.
    const tags = /\n\n#[^\n]*$/.exec(script.caption)?.[0] ?? ''
    const told = script.caption.slice(0, script.caption.length - tags.length)
    const caption = credits ? `${clip(told, TEMPLATE_CAPTION_MAX - credits.length - tags.length - 1)}\n${credits}${tags}` : script.caption
    if (tiktok) await updateVideoJob(job, { result: { film: Math.round(100 * filmShare(doc)) } })
    // One that can't be made is no reason to fail: the reel then shows a frame of itself, as before.
    if (job.project_id) {
      await makeCover(scope, job.project_id, { doc, title: script.cover, source: reelSourceLabel(story, language), kit, own: script.sensitive ? story.url : null }, dir, AbortSignal.any([signal, AbortSignal.timeout(60_000)]))
        .catch((error: unknown) => {
          signal.throwIfAborted()
          console.error('[video] sampul otomatis tidak jadi:', describeError(error))
        })
    }
    await check()
    answered(await db().rpc('finish_video_reel', {
      p_id: job.id, p_lease: job.lease, p_doc: doc, p_media: docAssetIds(doc), p_script: script.scenes, p_caption: caption,
    }))
  }, {
    units: REEL_UNITS, model: NARRATORS[0], logOutput: () => null,
    onReserved: ({ reservation, trialUse }) => updateVideoJob(job, { reservation_id: reservation, trial_use: trialUse }),
  })
}
