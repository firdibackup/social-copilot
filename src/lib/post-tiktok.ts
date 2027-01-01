import 'server-only'
import { db, unwrap } from './supabase'
import type { TikTokOptions, TikTokPrivacy } from './tiktok-options'

export type PostTikTokStatus = 'pending' | 'publishing' | 'published' | 'failed'

/** A post's TikTok version as the editor sees it. */
export interface PostTikTok {
  enabled: boolean
  status: PostTikTokStatus
  lastError: string | null
  permalink: string | null
  options: TikTokOptions
}

interface PostTikTokRow {
  enabled: boolean
  status: PostTikTokStatus
  last_error: string | null
  permalink: string | null
  title: string
  caption: string | null
  privacy_level: TikTokPrivacy
  allow_comment: boolean
  allow_duet: boolean
  allow_stitch: boolean
  brand_organic: boolean
  brand_content: boolean
  is_aigc: boolean
}

const FIELDS =
  'enabled, status, last_error, permalink, title, caption, privacy_level, allow_comment, allow_duet, allow_stitch, brand_organic, brand_content, is_aigc'

const toOptions = (
  row: Omit<PostTikTokRow, 'enabled' | 'status' | 'last_error' | 'permalink'>,
): TikTokOptions => ({
  title: row.title,
  caption: row.caption,
  privacy: row.privacy_level,
  allowComment: row.allow_comment,
  allowDuet: row.allow_duet,
  allowStitch: row.allow_stitch,
  brandOrganic: row.brand_organic,
  brandContent: row.brand_content,
  isAigc: row.is_aigc,
})

/** The post's TikTok version, null while the owner never set one up. */
export async function getPostTikTok(userId: string, postId: string): Promise<PostTikTok | null> {
  const row = unwrap(
    await db().from('post_tiktok').select(FIELDS).eq('post_id', postId).eq('user_id', userId).maybeSingle(),
  ) as PostTikTokRow | null
  if (!row) return null
  return {
    enabled: row.enabled,
    status: row.status,
    lastError: row.last_error,
    permalink: row.permalink,
    options: toOptions(row),
  }
}

const SAVE_ERRORS = ['not_found', 'tiktok_locked', 'tiktok_not_out', 'tiktok_no_photo'] as const
export type SaveTikTokError = (typeof SAVE_ERRORS)[number]

/** Saves the owner's choice; `now` sends a post that is already out (see save_post_tiktok). Returns why it can't. */
export async function savePostTikTok(
  userId: string,
  postId: string,
  options: TikTokOptions,
  now: boolean,
): Promise<SaveTikTokError | null> {
  const { error } = await db().rpc('save_post_tiktok', {
    p_user_id: userId,
    p_post_id: postId,
    p_title: options.title,
    p_privacy_level: options.privacy,
    p_allow_comment: options.allowComment,
    p_brand_organic: options.brandOrganic,
    p_brand_content: options.brandContent,
    p_is_aigc: options.isAigc,
    p_now: now,
    p_allow_duet: options.allowDuet,
    p_allow_stitch: options.allowStitch,
    p_caption: options.caption,
  })
  if (!error) return null
  const known = SAVE_ERRORS.find((code) => code === error.message)
  if (known) return known
  throw new Error(`Supabase: ${error.message}`)
}

/** Takes TikTok off a post. False once it is going out or already there. */
export async function removePostTikTok(userId: string, postId: string): Promise<boolean> {
  const rows = unwrap(
    await db()
      .from('post_tiktok')
      .update({ enabled: false, due_at: null, next_attempt_at: null, updated_at: new Date().toISOString() })
      .eq('post_id', postId)
      .eq('user_id', userId)
      .in('status', ['pending', 'failed'])
      .select('post_id'),
  ) as unknown[]
  return rows.length === 1
}

// Worker side

export interface ClaimedTikTok {
  postId: string
  userId: string
  /** The Instagram account (brand) the post belongs to. */
  accountId: string | null
  caption: string
  options: TikTokOptions
  dueAt: Date
  attemptCount: number
  /** TikTok was asked to post this once. Without a publishId nobody knows what it answered. */
  wasSent: boolean
  publishId: string | null
}

export async function claimDueTikTok(): Promise<ClaimedTikTok | null> {
  const rows = unwrap(await db().rpc('claim_due_tiktok')) as (Parameters<typeof toOptions>[0] & {
    post_id: string
    user_id: string
    account_id: string | null
    caption: string | null
    due_at: string | null
    attempt_count: number
    sent_at: string | null
    publish_id: string | null
  })[]
  const row = rows[0]
  if (!row) return null
  return {
    postId: row.post_id,
    userId: row.user_id,
    accountId: row.account_id,
    caption: row.caption ?? '',
    options: toOptions(row),
    dueAt: row.due_at ? new Date(row.due_at) : new Date(),
    attemptCount: row.attempt_count,
    wasSent: row.sent_at !== null,
    publishId: row.publish_id,
  }
}

async function update(postId: string, values: Record<string, unknown>): Promise<void> {
  unwrap(await db().from('post_tiktok').update({ ...values, updated_at: new Date().toISOString() }).eq('post_id', postId))
}

/** Before TikTok is asked: from then on the post may be there. */
export const markTikTokSent = (postId: string) => update(postId, { sent_at: new Date().toISOString() })
/** TikTok's answer, saved at once, so a retry asks about this post instead of making another. */
export const setTikTokPublishId = (postId: string, publishId: string) => update(postId, { publish_id: publishId })

export interface TikTokSettlement {
  status: 'pending' | 'published' | 'failed'
  error: string | null
  nextAttemptAt: Date | null
  permalink: string | null
  /** TikTok said it did not go out, so another try may send it again. */
  clearSent: boolean
}

export async function settleTikTok(postId: string, settlement: TikTokSettlement): Promise<void> {
  unwrap(
    await db().rpc('settle_tiktok', {
      p_post_id: postId,
      p_status: settlement.status,
      p_error: settlement.error,
      p_next_attempt_at: settlement.nextAttemptAt?.toISOString() ?? null,
      p_permalink: settlement.permalink,
      p_clear_sent: settlement.clearSent,
    }),
  )
}
