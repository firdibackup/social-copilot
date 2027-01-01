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
import { postContentProblem, projectContentProblem } from '@/lib/tiktok-content'
import { getTikTokAccessToken, markTikTokNeedsReconnect, mayPostToTikTok, TikTokReconnectError } from '@/lib/tiktok-connection'
import { readTikTokOptions, tiktokOptionsError, type TikTokCreator, type TikTokOptions } from '@/lib/tiktok-options'

export type TikTokCreatorResult = { creator: TikTokCreator } | { error: string }

/**
 * What the TikTok account allows right now. TikTok wants it read again every time the form opens. `content` names the
 * post or the video project, so its owner hears before choosing anything that TikTok doesn't take it.
 */
export async function loadTikTokCreatorAction(content: { postId: string } | { projectId: string }): Promise<TikTokCreatorResult> {
  const t = await getTranslations('editor.tiktokActions')
  const { userId, accountId } = await requireAccount()
  const { postId, projectId } = (content ?? {}) as { postId?: unknown; projectId?: unknown }
  const id = postId ?? projectId
  if (!isUuid(id)) return { error: t('invalid') }
  if (!(await mayPostToTikTok(userId))) return { error: t('unavailable') }
  try {
    const problem = await (postId ? postContentProblem : projectContentProblem)(userId, id)
    if (problem) return { error: t(`content.${problem}`) }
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

/**
 * Saves the choices for the post's TikTok version, which goes out with the schedule; `now` posts one that is already
 * out. The worker checks them against the account again. Returns a message, or null once saved.
 */
export async function saveTikTokAction(postId: unknown, input: unknown, now: unknown): Promise<string | null> {
  const t = await getTranslations('editor.tiktokActions')
  const { userId, accountId } = await requireAccount()
  const options = readTikTokOptions(input)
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
    const forbidden = await postContentProblem(userId, postId)
    if (forbidden) return t(`content.${forbidden}`)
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
