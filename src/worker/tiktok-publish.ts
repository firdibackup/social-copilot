import { getCurrentPeriod } from '@/lib/billing'
import { describeError } from '@/lib/errors'
import { markTikTokSent, setTikTokPublishId, settleTikTok, type ClaimedTikTok } from '@/lib/post-tiktok'
import { getMediaPaths } from '@/lib/posts'
import { fetchTikTokCreator, fetchTikTokPostStatus, startTikTokPhotoPost, startTikTokVideoPost, TikTokApiError } from '@/lib/tiktok-api'
import { postContentProblem, type TikTokContentProblem } from '@/lib/tiktok-content'
import { getTikTokAccessToken, markTikTokNeedsReconnect, mayPostToTikTok, TikTokReconnectError } from '@/lib/tiktok-connection'
import { tiktokPhotoUrls, tiktokVideoUrl } from '@/lib/tiktok-media'
import { tiktokOptionsError } from '@/lib/tiktok-options'
import { getPostVideoPath } from '@/lib/video/reel-post'
import { LATE_LIMIT_MS, MAX_ATTEMPTS, RETRY_DELAYS_MINUTES } from './publish'

/** Looks at the post before giving the attempt back; TikTok usually needs a few seconds for photos, longer for a video. */
const STATUS_CHECKS = 6
const VIDEO_STATUS_CHECKS = 18
const STATUS_DELAY_MS = 5_000

const RECONNECT_MESSAGE = 'TikTok belum terhubung atau perlu disambungkan ulang. Hubungkan di Pengaturan, lalu pilih Coba lagi.'
const LATE_MESSAGE = 'Terlewat lebih dari 60 menit dari jadwal. Pilih Coba lagi untuk menerbitkan sekarang.'
const EXPIRED_MESSAGE = 'Langganan berakhir. Perpanjang di halaman Langganan, lalu pilih Coba lagi.'
const CLOSED_MESSAGE = 'Posting ke TikTok belum dibuka untuk akunmu.'
const OTHER_ACCOUNT_MESSAGE = 'Akun Instagram berbeda'
const NO_PHOTO_MESSAGE = 'Post ini tidak punya foto untuk TikTok.'
const CHANGED_MESSAGE = 'Pengaturan akun TikTok berubah. Buka Platform di post ini dan pilih ulang privasi serta komentarnya.'
const UNCERTAIN_MESSAGE = 'Post mungkin sudah terkirim ke TikTok. Cek akun TikTok dulu, dan pilih Coba lagi hanya kalau belum ada.'
const PROCESSING_MESSAGE = 'TikTok masih memproses post.'

/** What TikTok's refusals mean for the owner; the rest are shown as TikTok wrote them. */
const REFUSALS: Record<string, string> = {
  unaudited_client_can_only_post_to_private_accounts:
    'Aplikasi belum disetujui TikTok, jadi sementara akun TikTok harus privat dan post hanya bisa untuk "Hanya saya".',
  reached_active_user_cap: 'Batas jumlah akun harian dari TikTok sudah tercapai. Coba lagi besok.',
  spam_risk_too_many_posts: 'Batas posting harian TikTok untuk akun ini sudah habis. Coba lagi besok.',
  spam_risk_too_many_pending_share: 'Terlalu banyak post TikTok yang masih menunggu. Coba lagi besok.',
  spam_risk_user_banned_from_posting: 'TikTok sedang melarang akun ini membuat post.',
  spam_risk: 'TikTok menolak post ini karena dianggap berisiko spam.',
  spam_risk_text: 'TikTok menolak teks post ini karena dianggap berisiko spam.',
  privacy_level_option_mismatch: CHANGED_MESSAGE,
  url_ownership_unverified: 'Alamat media belum diverifikasi di TikTok. Hubungi admin Carousely.',
  file_format_check_failed: 'TikTok tidak menerima format media post ini.',
  duration_check_failed: 'Video ini terlalu panjang atau terlalu pendek untuk akun TikTok ini.',
  frame_rate_check_failed: 'TikTok tidak menerima kecepatan gambar video ini.',
  picture_size_check_failed: 'TikTok tidak menerima ukuran foto post ini.',
  auth_removed: RECONNECT_MESSAGE,
}
const CONTENT_MESSAGES: Record<TikTokContentProblem, string> = {
  logo: 'TikTok tidak menerima gambar yang ditempeli logo oleh aplikasi. Matikan Logo, lalu buat ulang slidenya.',
  brand: 'TikTok tidak menerima nama brand, akun, atau website yang ditempel di gambar. Hapus teks itu dari slide, lalu coba lagi.',
  not_original: 'TikTok hanya menerima konten asli. Video ini memakai klip dari platform lain.',
}
const refusal = (code: string, message = code) => REFUSALS[code] ?? `TikTok menolak post: ${message}`

const BUSY_CODES = ['rate_limit_exceeded', 'internal', 'internal_error', 'photo_pull_failed', 'video_pull_failed']

/** Not worth another automatic try. `notOut`: TikTok said so, so Coba lagi may send it again. */
class PublishFailed extends Error {
  constructor(
    message: string,
    readonly notOut = false,
  ) {
    super(message)
  }
}

/** Worth another try. With `notOut` that one sends the post again, else it only asks about it. */
class RetryLater extends Error {
  constructor(
    message: string,
    readonly notOut = false,
  ) {
    super(message)
  }
}

type Sleep = (ms: number) => Promise<void>
const sleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Sends the post to TikTok, once. Anything but a clear answer leaves it as "may be out". */
async function start(accessToken: string, claimed: ClaimedTikTok, video: string | null): Promise<string> {
  // TikTok's rules: the account's choices are read again right before posting, never assumed.
  const creator = await fetchTikTokCreator(accessToken)
  if (tiktokOptionsError(claimed.options, creator)) throw new PublishFailed(CHANGED_MESSAGE)
  const paths = video ? [] : await getMediaPaths(claimed.postId)
  if (!video && paths.length === 0) throw new PublishFailed(NO_PHOTO_MESSAGE)
  const send = video
    ? () => startTikTokVideoPost(accessToken, claimed.options, claimed.caption, tiktokVideoUrl(video))
    : () => startTikTokPhotoPost(accessToken, claimed.options, claimed.caption, tiktokPhotoUrls(paths))

  await markTikTokSent(claimed.postId)
  const publishId = await send().catch(async (error: unknown) => {
    if (!(error instanceof TikTokApiError) || !error.isRefusal) throw new PublishFailed(UNCERTAIN_MESSAGE)
    if (BUSY_CODES.includes(error.code!)) throw new RetryLater(error.message, true)
    if (error.isInvalidToken) {
      await markTikTokNeedsReconnect(claimed.userId)
      throw new PublishFailed(RECONNECT_MESSAGE, true)
    }
    throw new PublishFailed(refusal(error.code!, error.message), true)
  })
  await setTikTokPublishId(claimed.postId, publishId)
  return publishId
}

/** Waits for the outcome. Returns the public post's id, or null when TikTok doesn't give one (a private post). */
async function waitUntilOut(accessToken: string, publishId: string, checks: number, wait: Sleep): Promise<string | null> {
  for (let check = 1; check <= checks; check++) {
    const { state, failReason, postId } = await fetchTikTokPostStatus(accessToken, publishId)
    if (state === 'published') return postId
    if (state === 'failed') {
      const reason = failReason ?? 'internal'
      if (BUSY_CODES.includes(reason)) throw new RetryLater(refusal(reason), true)
      throw new PublishFailed(refusal(reason), true)
    }
    if (check < checks) await wait(STATUS_DELAY_MS)
  }
  throw new RetryLater(PROCESSING_MESSAGE)
}

/** Returns the post's link on TikTok, when it is public already. */
async function publish(claimed: ClaimedTikTok, now: Date, wait: Sleep): Promise<string | null> {
  const isNew = !claimed.wasSent && !claimed.publishId
  if (isNew && claimed.attemptCount === 1 && now.getTime() - claimed.dueAt.getTime() > LATE_LIMIT_MS) {
    throw new PublishFailed(LATE_MESSAGE)
  }
  if (claimed.wasSent && !claimed.publishId) throw new PublishFailed(UNCERTAIN_MESSAGE)
  if (isNew) {
    if (!(await mayPostToTikTok(claimed.userId))) throw new PublishFailed(CLOSED_MESSAGE)
    if (!(await getCurrentPeriod(claimed.userId, now))) throw new PublishFailed(EXPIRED_MESSAGE)
    // Asked when the choices were saved too, but a slide may have been made or added since.
    const problem = await postContentProblem(claimed.userId, claimed.postId)
    if (problem) throw new PublishFailed(CONTENT_MESSAGES[problem])
  }
  if (!claimed.accountId) throw new PublishFailed(OTHER_ACCOUNT_MESSAGE)
  const accessToken = await getTikTokAccessToken(claimed.userId, claimed.accountId)

  const video = await getPostVideoPath(claimed.postId)
  const publishId = claimed.publishId ?? (await start(accessToken, claimed, video))
  const postId = await waitUntilOut(accessToken, publishId, video ? VIDEO_STATUS_CHECKS : STATUS_CHECKS, wait)
  if (!postId) return null
  const { username } = await fetchTikTokCreator(accessToken).catch(() => ({ username: null }))
  return username ? `https://www.tiktok.com/@${username}/${video ? 'video' : 'photo'}/${postId}` : null
}

async function settle(claimed: ClaimedTikTok, error: unknown, now: Date): Promise<void> {
  console.error(`[worker] TikTok ${claimed.postId} percobaan ${claimed.attemptCount} gagal:`, describeError(error))
  const fail = (message: string, clearSent = false) =>
    settleTikTok(claimed.postId, { status: 'failed', error: message, nextAttemptAt: null, permalink: null, clearSent })

  if (error instanceof PublishFailed) return fail(error.message, error.notOut)
  if (error instanceof TikTokReconnectError) return fail(RECONNECT_MESSAGE)
  if (error instanceof TikTokApiError && error.isInvalidToken) {
    await markTikTokNeedsReconnect(claimed.userId)
    return fail(RECONNECT_MESSAGE)
  }
  if (error instanceof TikTokApiError && error.isRefusal && !BUSY_CODES.includes(error.code!)) {
    return fail(refusal(error.code!, error.message))
  }

  const message = error instanceof Error ? error.message : 'Kesalahan tidak dikenal'
  const clearSent = error instanceof RetryLater && error.notOut
  if (claimed.attemptCount >= MAX_ATTEMPTS) return fail(message, clearSent)
  const delayMinutes = RETRY_DELAYS_MINUTES[claimed.attemptCount - 1] ?? RETRY_DELAYS_MINUTES.at(-1)!
  await settleTikTok(claimed.postId, {
    status: 'pending',
    error: message,
    nextAttemptAt: new Date(now.getTime() + delayMinutes * 60_000),
    permalink: null,
    clearSent,
  })
}

/** One attempt for a claimed TikTok version. The outcome lands on post_tiktok; the post itself keeps its own status. */
export async function processTikTokPost(claimed: ClaimedTikTok, now = new Date(), wait: Sleep = sleep): Promise<void> {
  await publish(claimed, now, wait).then(
    (permalink) => settleTikTok(claimed.postId, { status: 'published', error: null, nextAttemptAt: null, permalink, clearSent: false }),
    (error: unknown) => settle(claimed, error, now),
  )
}
