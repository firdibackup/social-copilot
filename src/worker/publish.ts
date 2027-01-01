import { signMediaUrls } from '@/lib/assets'
import { trialLimits } from '@/lib/app-settings'
import { getCurrentPeriod } from '@/lib/billing'
import { freePublishUsedMessage } from '@/lib/billing-options'
import { getPublishingAccount, markNeedsReconnect, NeedsReconnectError } from '@/lib/connection'
import { describeError } from '@/lib/errors'
import { returnFreePublish, takeFreePublish } from '@/lib/free-publish'
import {
  createContainer,
  getContainerStatus,
  getPermalink,
  InstagramApiError,
  publishContainer,
  type ContainerStatus,
} from '@/lib/instagram'
import {
  finishAttempt,
  getMediaPaths,
  markFailed,
  markPublished,
  scheduleRetry,
  setContainerId,
  setPermalink,
  startAttempt,
  type AttemptOutcome,
  type ClaimedPost,
} from '@/lib/posts'
import { getPostVideoPath } from '@/lib/video/reel-post'
import { mayPublishReels } from '@/lib/video/reel-publish'
import { signVideoPaths } from '@/lib/video/storage'

// The Threads loop (threads-publish.ts) retries on the same schedule.
export const MAX_ATTEMPTS = 5
export const RETRY_DELAYS_MINUTES = [1, 5, 15, 30]
export const LATE_LIMIT_MS = 60 * 60 * 1000
/** A fresh carousel container is IN_PROGRESS for a few seconds; checked this often before the attempt gives up. */
const READY_CHECKS = 6
const READY_DELAY_MS = 5_000
/** A Reel is converted by Instagram, which takes a minute or more. What is left waits in the retries, so other posts go on. */
const REEL_READY_CHECKS = 12
/** Instagram fetches the video while it works on the container. */
const REEL_LINK_SECONDS = 6 * 60 * 60

type Sleep = (ms: number) => Promise<void>
const sleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const RECONNECT_MESSAGE = 'Sambungkan ulang Instagram di Pengaturan, lalu pilih Coba lagi.'
const LATE_MESSAGE = 'Terlewat lebih dari 60 menit dari jadwal. Pilih Coba lagi untuk menerbitkan sekarang.'
const processingMessage = (video: boolean) => `Instagram masih memproses ${video ? 'video' : 'foto'}.`
const REEL_HELD_MESSAGE = 'Terbit otomatis untuk Reels belum dibuka untuk akun ini. Unduh videonya, lalu unggah sendiri di Instagram.'
const OTHER_ACCOUNT_MESSAGE = 'Akun Instagram berbeda'

/** The post certainly did not go out and should not be retried. */
class PublishFailed extends Error {
  constructor(
    message: string,
    readonly clearContainer: boolean,
  ) {
    super(message)
  }
}

/** Worth another attempt; any container stays, since it may still publish. */
class RetryLater extends Error {}

interface Settled {
  outcome: AttemptOutcome
  error: string | null
}

const withCaption = (params: Record<string, string>, caption: string) => (caption ? { ...params, caption } : params)

async function createPostContainer(accessToken: string, userId: string, post: ClaimedPost, videoPath: string | null): Promise<string> {
  const paths = await getMediaPaths(post.id)
  if (paths.length === 0) throw new PublishFailed('Post tidak punya foto.', false)
  const urls = await signMediaUrls(paths)

  if (videoPath) {
    const video = (await signVideoPaths([videoPath], REEL_LINK_SECONDS)).get(videoPath)
    if (!video) throw new PublishFailed('File video sudah tidak ada. Render ulang videonya, lalu jadwalkan lagi.', false)
    return createContainer(accessToken, userId, withCaption({ media_type: 'REELS', video_url: video, cover_url: urls[0], share_to_feed: 'true' }, post.caption))
  }

  if (urls.length === 1) return createContainer(accessToken, userId, withCaption({ image_url: urls[0] }, post.caption))
  // One at a time: Instagram downloads each image while the request runs, and nine downloads at once from the
  // Storage VPS made it give up on some ("Fatal", "could not be fetched", 2026-10-30).
  const children: string[] = []
  for (const url of urls) children.push(await createContainer(accessToken, userId, { image_url: url, is_carousel_item: 'true' }))
  return createContainer(
    accessToken,
    userId,
    withCaption({ media_type: 'CAROUSEL', children: children.join(',') }, post.caption),
  )
}

/** The container's status once Instagram is done with it, or IN_PROGRESS when it still isn't after the last check. */
async function waitUntilReady(accessToken: string, containerId: string, video: boolean, wait: Sleep): Promise<ContainerStatus> {
  for (let check = 1; ; check++) {
    const status = await getContainerStatus(accessToken, containerId)
    if (status !== 'IN_PROGRESS' || check === (video ? REEL_READY_CHECKS : READY_CHECKS)) return status
    await wait(READY_DELAY_MS)
  }
}

async function publish(post: ClaimedPost, now: Date, wait: Sleep): Promise<void> {
  if (post.attemptCount === 1 && now.getTime() - post.scheduledAt.getTime() > LATE_LIMIT_MS) {
    throw new PublishFailed(LATE_MESSAGE, false)
  }
  const free = !(await getCurrentPeriod(post.userId, now))
  const { accessToken, instagramUserId } = await getPublishingAccount(post.userId)
  // The owner switched accounts since: this post must never go out on the account connected now. Any container
  // stays, since it belongs to the old account and only that account can say whether it went out.
  if (post.accountId !== instagramUserId) throw new PublishFailed(OTHER_ACCOUNT_MESSAGE, false)

  const videoPath = await getPostVideoPath(post.id)
  // An earlier attempt left a container: Instagram may already have published it.
  let containerId = post.igContainerId
  if (containerId) {
    const status = await waitUntilReady(accessToken, containerId, Boolean(videoPath), wait)
    if (status === 'PUBLISHED') {
      // An earlier attempt published it and gave its free post back: it counts after all, even past the limit.
      if (free) await takeFreePublish(post.userId)
      return markPublished(post.id, null)
    }
    if (status === 'IN_PROGRESS') throw new RetryLater(processingMessage(Boolean(videoPath)))
    if (status === 'ERROR' || status === 'EXPIRED') {
      await setContainerId(post.id, null)
      containerId = null
    }
  }

  // Asked last, whichever way the post was scheduled, and after a container that may have gone out already.
  if (videoPath && !(await mayPublishReels(post.userId))) throw new PublishFailed(REEL_HELD_MESSAGE, false)

  // Without a paid period the post takes one of the free automatic posts, given back when this attempt fails. Any
  // container stays: after subscribing, Coba lagi asks Instagram about it before publishing again.
  if (!free) return publishNow(post, accessToken, instagramUserId, containerId, videoPath, wait)
  if (!(await takeFreePublish(post.userId))) throw new PublishFailed(freePublishUsedMessage((await trialLimits()).publish), false)
  try {
    await publishNow(post, accessToken, instagramUserId, containerId, videoPath, wait)
  } catch (error) {
    await returnFreePublish(post.userId).catch((failure: unknown) => {
      console.error(`[worker] jatah posting gratis post ${post.id} gagal dikembalikan:`, describeError(failure))
    })
    throw error
  }
}

/** Creates the container when there is none yet, publishes it and saves the result. */
async function publishNow(post: ClaimedPost, accessToken: string, instagramUserId: string, containerId: string | null, videoPath: string | null, wait: Sleep): Promise<void> {
  if (!containerId) {
    containerId = await createPostContainer(accessToken, instagramUserId, post, videoPath)
    // Saved before publishing, so a crash or timeout from here on is caught by the check above.
    await setContainerId(post.id, containerId)
    const status = await waitUntilReady(accessToken, containerId, Boolean(videoPath), wait)
    if (status === 'IN_PROGRESS') throw new RetryLater(processingMessage(Boolean(videoPath)))
    if (status !== 'FINISHED') throw new PublishFailed(`Instagram gagal memproses ${videoPath ? 'video' : 'foto'} (${status}).`, true)
  }

  const mediaId = await publishContainer(accessToken, instagramUserId, containerId)
  await markPublished(post.id, mediaId)
  try {
    await setPermalink(post.id, await getPermalink(accessToken, mediaId))
  } catch (error) {
    console.error(`[worker] permalink post ${post.id} gagal diambil:`, describeError(error))
  }
}

async function fail(post: ClaimedPost, message: string, clearContainer: boolean): Promise<Settled> {
  await markFailed(post.id, message, clearContainer)
  return { outcome: 'failed', error: message }
}

async function settle(post: ClaimedPost, error: unknown, now: Date): Promise<Settled> {
  console.error(`[worker] post ${post.id} percobaan ${post.attemptCount} gagal:`, describeError(error))

  if (error instanceof PublishFailed) return fail(post, error.message, error.clearContainer)
  if (error instanceof NeedsReconnectError) return fail(post, RECONNECT_MESSAGE, false)
  if (error instanceof InstagramApiError && error.isInvalidToken) {
    await markNeedsReconnect(post.userId)
    return fail(post, RECONNECT_MESSAGE, false)
  }
  // A rejection is final, and a rejected request published nothing, so the container can go.
  if (error instanceof InstagramApiError && !error.isTransient) {
    return fail(post, `Instagram menolak post: ${error.message}`, true)
  }

  // Network trouble, Instagram hiccups, the database, or a container still processing.
  const message = error instanceof Error ? error.message : 'Kesalahan tidak dikenal'
  if (post.attemptCount >= MAX_ATTEMPTS) return fail(post, message, false)
  const delayMinutes = RETRY_DELAYS_MINUTES[post.attemptCount - 1] ?? RETRY_DELAYS_MINUTES.at(-1)!
  await scheduleRetry(post.id, new Date(now.getTime() + delayMinutes * 60_000), message)
  return { outcome: 'retry', error: message }
}

/** One publishing attempt for a claimed post. Every outcome is written to the post and to publish_attempts. */
export async function processPost(post: ClaimedPost, now = new Date(), wait: Sleep = sleep): Promise<void> {
  const attemptId = await startAttempt(post.id)
  const settled = await publish(post, now, wait).then(
    (): Settled => ({ outcome: 'published', error: null }),
    (error: unknown) => settle(post, error, now),
  )
  await finishAttempt(attemptId, settled.outcome, settled.error)
}
