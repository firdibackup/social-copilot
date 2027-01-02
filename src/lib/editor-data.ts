import 'server-only'
import { getPlan } from './app-settings'
import { getBillingCatalog } from './billing-catalog'
import { remainingCredits, trialCredits, trialStatus } from './ai'
import { listProductGroups, loadAssetsByIds } from './assets'
import { currentUser, type AccountScope } from './auth'
import { getBrandKit, listReferenceOptions } from './brand'
import { getConnection } from './connection'
import { getContentJob } from './content-jobs'
import { getDensityDefault } from './density'
import { DEFAULT_DENSITY } from './density-options'
import { describeError } from './errors'
import { toSlot } from './format'
import { getAccountIdea, getIdeaBrief } from './ideas'
import { firstValue, isUuid, type SearchParams } from './params'
import { listThreadItems } from './post-threads'
import { photoEditGroups } from './photo-edit'
import type { PhotoEdit } from './photo-edit-options'
import { getPostTikTok } from './post-tiktok'
import { getPost } from './posts'
import { getTrendIdea } from './trend-ideas'
import { getScheduleSettings, listTakenTimes } from './schedule'
import { nextEmptySlots, SLOT_LOOKAHEAD_DAYS } from './schedule-slots'
import { listEditSteps, listSlideEdits } from './slide-edit-jobs'
import { slideVersions, type SlideVersions } from './slide-edit-options'
import { ATTACHED_PHOTO } from './slide-photos'
import { listChangedPhotos, listUnfinishedSlides } from './slides'
import { ideaShape } from './template-pick'
import { getThreadsConnection } from './threads-connection'
import { getTikTokConnection, mayPostToTikTok } from './tiktok-connection'
import { canUseVideo } from './video/access'
import { getPostReel } from './video/reel-post'

const DAY_MS = 86_400_000

/** What the AI changed in the photos of finished slides, by the slide's image, with the original to lay beside it. */
async function photoEditsOf(userId: string, postId: string): Promise<Record<string, PhotoEdit[]>> {
  const slides = await listChangedPhotos(userId, postId)
  const originals = new Map((await loadAssetsByIds(userId, [...new Set(slides.flatMap((slide) => Object.keys(slide.photoChanges!)))].filter((id) => id !== ATTACHED_PHOTO))).map((asset) => [asset.id, asset.url]))
  return Object.fromEntries(slides.map((slide) => [slide.assetId, Object.entries(slide.photoChanges!).map(([id, note]) => ({ id, note, url: originals.get(id) ?? null }))]))
}

/** Independent of the selected draft. The browser reuses this for five minutes. */
export async function loadEditorSupport({ userId, accountId }: AccountScope) {
  const [instagram, kit, products, references, balance, trial, legacyPlan, threads, defaultDensity, billing, tiktok, free] = await Promise.all([
    getConnection(userId), getBrandKit(userId, accountId), listProductGroups(userId, accountId), listReferenceOptions(userId, accountId),
    remainingCredits(userId).catch(() => null), trialCredits(userId).catch(() => null), getPlan(),
    getThreadsConnection(userId, accountId).catch(logAndNull),
    getDensityDefault(userId, accountId).catch(() => DEFAULT_DENSITY),
    getBillingCatalog(),
    tiktokOf(userId, accountId).catch(logAndNull),
    trialStatus(userId).catch(() => null),
  ])
  return { instagram, kit: { logoUrl: kit.logoUrl, colors: kit.colors, name: kit.name, websiteUrl: kit.websiteUrl }, products, references, credits: balance?.remaining ?? null, trial,
    plan: balance?.period.plan ?? legacyPlan, rates: billing.catalog.rates, threads, defaultDensity, tiktok,
    /** What "Ubah dengan AI" offers this account; empty hides it. */
    photoEdits: photoEditGroups(userId),
    /** Messages to Mimo Chat a free user still has; null for a paying one, whose limit starts anew every day. */
    mimoLeft: free ? Math.max(0, free.limits.chatMessages - free.chatUsed) : null }
}

/** The TikTok account posts go to; null hides TikTok from who can't use it yet. */
async function tiktokOf(userId: string, accountId: string) {
  if (!(await mayPostToTikTok(userId))) return null
  const connection = await getTikTokConnection(userId, accountId)
  return { link: connection?.status ?? ('none' as const), name: connection?.displayName ?? null }
}

/** The post's Reel. Its video is only named to who can open it: the editor can be switched off after the post was made. */
async function reelOf(userId: string, postId: string) {
  const reel = await getPostReel(userId, postId)
  if (!reel?.projectId) return reel
  const user = await currentUser()
  return user && await canUseVideo(user) ? reel : { ...reel, projectId: null }
}

/** Authorization is checked by the caller; ownership is also scoped to the connected account. */
export async function loadEditorDetail({ userId, accountId }: AccountScope, params: SearchParams) {
  const id = firstValue(params.id)
  const ideaParam = firstValue(params.ide)
  const postId = isUuid(id) ? id : null
  const now = new Date()
  // Check account ownership before loading dependent records or signing their media.
  const post = postId ? await getPost(userId, postId, accountId) : null
  const jobPromise = post ? getContentJob(userId, post.id) : Promise.resolve(null)
  const [job, slides, edits, steps, idea, threadItems, schedule, taken, reel, tiktok, photoEdits] = await Promise.all([
    jobPromise,
    post ? listUnfinishedSlides(userId, post.id) : [],
    post ? listSlideEdits(userId, post.id, now) : [],
    post ? listEditSteps(userId, post.id) : [],
    jobPromise.then((job) => job?.kind === 'script' && job.idea_id
      ? getAccountIdea(userId, accountId, job.idea_id)
      : !postId && isUuid(ideaParam) ? getAccountIdea(userId, accountId, ideaParam) : null),
    post ? listThreadItems(userId, post.id) : [],
    getScheduleSettings(userId, accountId).catch(logAndNull),
    listTakenTimes(userId, accountId, now, new Date(now.getTime() + SLOT_LOOKAHEAD_DAYS * DAY_MS)).catch(() => []),
    post ? reelOf(userId, post.id).catch(logAndNull) : null,
    post ? mayPostToTikTok(userId).then((may) => (may ? getPostTikTok(userId, post.id) : null)).catch(logAndNull) : null,
    post ? photoEditsOf(userId, post.id).catch(logAndNull) : null,
  ])
  // What "Biar AI pilih" reads from the idea: its title, the facts it came with and its script.
  const shape = idea ? ideaShape({
    title: idea.title,
    brief: await getIdeaBrief(userId, idea.id),
    script: idea.script?.map((slide) => `${slide.title}\n${slide.body}`).join('\n') ?? '',
  }) : null
  // Boost FYP: the story the carousel is made from, shown with its source; gone once the trend is (after 7 days).
  const trend = idea?.trendId ? await getTrendIdea(idea.trendId).catch(logAndNull) : null
  const story = trend && { title: trend.title, summary: trend.summary, source: trend.source, url: trend.url, publishedAt: trend.publishedAt, imageUrl: trend.imageUrl }
  // Urungkan and Ulangi of each slide an AI edit drew, or one that was edited before it.
  const versions: Record<string, SlideVersions> = {}
  for (const { assetId } of post?.media ?? []) {
    const found = slideVersions(steps, assetId)
    if (found.undo || found.redo) versions[assetId] = found
  }
  return {
    post, job, edits, versions, idea, story, threadItems, shape, reel, tiktok, photoEdits: photoEdits ?? {},
    slides: slides.map(({ id, position, format, status, error }) => ({
      id, position, format, status: status === 'ready' ? 'generating' as const : status, error,
    })),
    queue: schedule ? nextEmptySlots(schedule.slots, taken, now, 5).map((at) => toSlot(at, now)) : [],
  }
}

function logAndNull(error: unknown): null {
  console.error('[buat] data pendukung gagal dimuat:', describeError(error))
  return null
}
