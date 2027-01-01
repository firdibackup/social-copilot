/** What the owner picks for a post's TikTok version, shared by the form, the action and the worker. */

export const TIKTOK_PRIVACY_LEVELS = [
  'PUBLIC_TO_EVERYONE',
  'MUTUAL_FOLLOW_FRIENDS',
  'FOLLOWER_OF_CREATOR',
  'SELF_ONLY',
] as const
export type TikTokPrivacy = (typeof TIKTOK_PRIVACY_LEVELS)[number]

/** TikTok's limits for a photo post, in UTF-16 units as JavaScript counts them. */
export const TIKTOK_TITLE_MAX = 90
export const TIKTOK_DESCRIPTION_MAX = 4000
export const TIKTOK_MAX_PHOTOS = 35
/** A video has no title or description of its own, only this caption. */
export const TIKTOK_VIDEO_CAPTION_MAX = 2200

export interface TikTokOptions {
  title: string
  /** TikTok's own description (photos) or caption (video). Null follows the post's caption. */
  caption: string | null
  privacy: TikTokPrivacy
  allowComment: boolean
  /** Only a video has these two; a photo post leaves them off. */
  allowDuet: boolean
  allowStitch: boolean
  /** "Your brand": the post promotes the creator or their own business. */
  brandOrganic: boolean
  /** "Branded content": a paid partnership with a third party. */
  brandContent: boolean
  isAigc: boolean
}

/** What the account allows right now, as TikTok reports it. The form is built from this every time it opens. */
export interface TikTokCreator {
  nickname: string
  username: string
  privacyOptions: TikTokPrivacy[]
  commentDisabled: boolean
  duetDisabled: boolean
  stitchDisabled: boolean
  /** The longest video this account may post; null when TikTok doesn't say. */
  maxVideoSeconds: number | null
}

export type TikTokOptionsError =
  | 'title_too_long'
  | 'caption_too_long'
  | 'privacy_missing'
  | 'privacy_not_allowed'
  | 'branded_private'
  | 'comment_disabled'
  | 'duet_disabled'
  | 'stitch_disabled'

export const isTikTokPrivacy = (value: unknown): value is TikTokPrivacy =>
  TIKTOK_PRIVACY_LEVELS.some((level) => level === value)

/** Why TikTok would refuse these choices, or null. Without `creator` only the choices themselves are checked. */
export function tiktokOptionsError(
  options: Omit<TikTokOptions, 'privacy'> & { privacy: unknown },
  creator?: TikTokCreator,
): TikTokOptionsError | null {
  if (options.title.length > TIKTOK_TITLE_MAX) return 'title_too_long'
  if ((options.caption?.length ?? 0) > TIKTOK_DESCRIPTION_MAX) return 'caption_too_long'
  if (!isTikTokPrivacy(options.privacy)) return 'privacy_missing'
  if (options.brandContent && options.privacy === 'SELF_ONLY') return 'branded_private'
  if (creator && !creator.privacyOptions.includes(options.privacy)) return 'privacy_not_allowed'
  if (creator?.commentDisabled && options.allowComment) return 'comment_disabled'
  if (creator?.duetDisabled && options.allowDuet) return 'duet_disabled'
  if (creator?.stitchDisabled && options.allowStitch) return 'stitch_disabled'
  return null
}

/** The form's choices as a browser sent them; null when they aren't choices at all. Their rules are tiktokOptionsError's. */
export function readTikTokOptions(input: unknown): (Omit<TikTokOptions, 'privacy'> & { privacy: unknown }) | null {
  const fields = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const { title, privacy, allowComment, brandOrganic, brandContent, isAigc } = fields
  if (typeof title !== 'string' || typeof allowComment !== 'boolean' || typeof brandOrganic !== 'boolean') return null
  if (typeof brandContent !== 'boolean' || typeof isAigc !== 'boolean') return null
  return {
    title: title.trim(),
    caption: typeof fields.caption === 'string' ? fields.caption.trim() : null,
    privacy,
    allowComment,
    allowDuet: fields.allowDuet === true,
    allowStitch: fields.allowStitch === true,
    brandOrganic,
    brandContent,
    isAigc,
  }
}
