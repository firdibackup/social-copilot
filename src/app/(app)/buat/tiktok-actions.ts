'use server'

import { getTranslations } from 'next-intl/server'
import { refresh } from 'next/cache'
import { requireAccount } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { isUuid } from '@/lib/params'
import { getPost } from '@/lib/posts'
import { removePostTikTok, savePostTikTok } from '@/lib/post-tiktok'
import { hasSlidesInProgress } from '@/lib/slides'
import { fetchTikTokCreator, TikTokApiError } from '@/lib/tiktok-api'
import { getTikTokAccessToken, markTikTokNeedsReconnect, mayPostToTikTok, TikTokReconnectError } from '@/lib/tiktok-connection'
import { tiktokOptionsError, type TikTokCreator, type TikTokOptions } from '@/lib/tiktok-options'

export type TikTokCreatorResult = { creator: TikTokCreator } | { error: string }

/** What the TikTok account allows right now. TikTok wants it read again every time the form opens. */
export async function loadTikTokCreatorAction(): Promise<TikTokCreatorResult> {
  const t = await getTranslations('editor.tiktokActions')
  const { userId, accountId } = await requireAccount()
  if (!(await mayPostToTikTok(userId))) return { error: t('unavailable') }
  try {
    const creator = await fetchTikTokCreator(await getTikTokAccessToken(userId, accountId))
    // An account that can't post at all right now gets no audience to pick from.
    return creator.privacyOptions.length > 0 ? { creator } : { error: t('cannotPost') }
  } catch (error) {
    if (error instanceof TikTokReconnectError) return { error: t('reconnect') }
    if (error instanceof TikTokApiError) {
      if (error.isInvalidToken) {
        await markTikTokNeedsReconnect(userId)
        return { error: t('reconnect') }
      }
      // Such as spam_risk_too_many_posts: the account has posted all it may for today.
      if (error.isRefusal) return { error: t('cannotPost') }
    }
    console.error('[buat] akun TikTok gagal dibaca:', describeError(error))
    return { error: t('unreachable') }
  }
}

function readOptions(input: unknown): (Omit<TikTokOptions, 'privacy'> & { privacy: unknown }) | null {
  const fields = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const { title, privacy, allowComment, brandOrganic, brandContent, isAigc } = fields
  if (typeof title !== 'string' || typeof allowComment !== 'boolean' || typeof brandOrganic !== 'boolean') return null
  if (typeof brandContent !== 'boolean' || typeof isAigc !== 'boolean') return null
  return { title: title.trim(), privacy, allowComment, brandOrganic, brandContent, isAigc }
}

/**
 * Saves the choices for the post's TikTok version, which goes out with the schedule; `now` posts one that is already
 * out. The worker checks them against the account again. Returns a message, or null once saved.
 */
export async function saveTikTokAction(postId: unknown, input: unknown, now: unknown): Promise<string | null> {
  const t = await getTranslations('editor.tiktokActions')
  const { userId, accountId } = await requireAccount()
  const options = readOptions(input)
  if (!isUuid(postId) || !options || typeof now !== 'boolean') return t('invalid')
  const problem = tiktokOptionsError(options)
  if (problem) return t(`options.${problem}`)
  try {
    if (!(await mayPostToTikTok(userId))) return t('unavailable')
    const post = await getPost(userId, postId, accountId)
    if (!post) return t('save.not_found')
    // Published since the form opened: without `now` the choices would wait for a schedule that has passed.
    if (!now && post.status === 'published') return t('alreadyOut')
    if (now && (await hasSlidesInProgress(userId, postId))) return t('slidesInProgress')
    const failure = await savePostTikTok(userId, postId, options as TikTokOptions, now)
    if (failure) return t(`save.${failure}`)
  } catch (error) {
    console.error('[buat] pilihan TikTok gagal disimpan:', describeError(error))
    return t('saveFailed')
  }
  refresh()
  return null
}

/** Takes TikTok off the post. Returns a message, or null once done. */
export async function removeTikTokAction(postId: unknown): Promise<string | null> {
  const t = await getTranslations('editor.tiktokActions')
  const { userId } = await requireAccount()
  if (!isUuid(postId)) return t('invalid')
  try {
    if (!(await removePostTikTok(userId, postId))) return t('save.tiktok_locked')
  } catch (error) {
    console.error('[buat] TikTok gagal dilepas dari post:', describeError(error))
    return t('saveFailed')
  }
  refresh()
  return null
}
