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

export interface TikTokOptions {
  title: string
  privacy: TikTokPrivacy
  allowComment: boolean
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
}

export type TikTokOptionsError =
  | 'title_too_long'
  | 'privacy_missing'
  | 'privacy_not_allowed'
  | 'branded_private'
  | 'comment_disabled'

export const isTikTokPrivacy = (value: unknown): value is TikTokPrivacy =>
  TIKTOK_PRIVACY_LEVELS.some((level) => level === value)

/** Why TikTok would refuse these choices, or null. Without `creator` only the choices themselves are checked. */
export function tiktokOptionsError(
  options: Omit<TikTokOptions, 'privacy'> & { privacy: unknown },
  creator?: TikTokCreator,
): TikTokOptionsError | null {
  if (options.title.length > TIKTOK_TITLE_MAX) return 'title_too_long'
  if (!isTikTokPrivacy(options.privacy)) return 'privacy_missing'
  if (options.brandContent && options.privacy === 'SELF_ONLY') return 'branded_private'
  if (creator && !creator.privacyOptions.includes(options.privacy)) return 'privacy_not_allowed'
  if (creator?.commentDisabled && options.allowComment) return 'comment_disabled'
  return null
}
