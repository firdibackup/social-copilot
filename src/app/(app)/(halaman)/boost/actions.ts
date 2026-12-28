'use server'

import { getLocale, getTranslations } from 'next-intl/server'
import { AiLimitError } from '@/lib/ai'
import { currentPeriod, currentUser, isAdmin, requireAccount } from '@/lib/auth'
import { resolveLocale } from '@/i18n/locale-config'
import { IDEA_MAX_LENGTH } from '@/lib/content-ai'
import { describeError } from '@/lib/errors'
import { addBriefedIdea } from '@/lib/ideas'
import { isUuid } from '@/lib/params'
import { isMomentAngle, upcomingMoments } from '@/lib/sales-moments'
import { getTrendIdea, isFreeTrendIdea, markTrendUsed } from '@/lib/trend-ideas'
import { getContentLanguage } from '@/lib/brand'
import { canMakeReels } from '@/lib/video/access'
import { requireVideo } from '@/lib/video/require-video'
import { emptyDoc } from '@/lib/video/defaults'
import { VideoError } from '@/lib/video/error'
import { enqueueVideoJob, openReelProject } from '@/lib/video/jobs'
import { isVoice, voicesFor } from '@/lib/video/options'
import { createVideoProject, deleteVideoProject } from '@/lib/video/projects'
import type { ReelPayload } from '@/lib/video/reel'
import { isGriefOrCrime } from '@/lib/video/reel-script'
import { assertReelAffordable } from '@/lib/video/requests'
import { momentText } from './moment-text'

export type StartResult = { href: string } | { error: string }

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`)

/** Buat carousel on a trend idea: it becomes one of the account's ideas with the story as its facts, opened in Buat. */
export async function startTrendCarouselAction(trendId: unknown): Promise<StartResult> {
  const t = await getTranslations('ideas')
  const { userId, accountId } = await requireAccount()
  if (!isUuid(trendId)) return { error: t('errors.missing') }
  try {
    const [trend, period, user] = await Promise.all([getTrendIdea(trendId), currentPeriod(userId), currentUser()])
    if (!trend) return { error: t('errors.missing') }
    if (!period && !(user && isAdmin(user)) && !(await isFreeTrendIdea(trendId))) return { error: t('errors.locked') }
    // Without a date: the feed's is off by weeks at times, and nobody has opened the article yet.
    const brief = t('trendBrief', { source: trend.source, title: trend.title, summary: trend.summary || trend.title })
    // Boost writes the news itself: the idea is named after the headline, not the card's selling angle.
    const ideaId = await addBriefedIdea(userId, accountId, clip(trend.title, IDEA_MAX_LENGTH), clip(brief, 2000), trend.id)
    await markTrendUsed(userId, accountId, trend.id)
    return { href: `/buat?ide=${ideaId}` }
  } catch (error) {
    console.error('[boost] boost jadi carousel gagal:', describeError(error))
    return { error: t('errors.failed') }
  }
}

/** Jadikan Reels on a trend idea: a new video project the worker fills with script, voice and pictures. Charged when it is done. */
export async function startTrendReelAction(trendId: unknown, voice?: unknown, music: unknown = true): Promise<StartResult> {
  const t = await getTranslations('ideas')
  const scope = await requireVideo()
  if (!isUuid(trendId) || (voice !== undefined && !isVoice(voice))) return { error: t('errors.missing') }
  try {
    if (!(await canMakeReels(scope.userId))) throw new VideoError('reels_closed')
    const [trend, period, user] = await Promise.all([getTrendIdea(trendId), currentPeriod(scope.userId), currentUser()])
    if (!trend) return { error: t('errors.missing') }
    if (!period && !(user && isAdmin(user)) && !(await isFreeTrendIdea(trendId))) return { error: t('errors.locked') }
    if (isGriefOrCrime(trend)) throw new VideoError('story_sensitive')
    const open = await openReelProject(scope, trendId)
    if (open) return { href: `/video/${open}` }
    await assertReelAffordable(scope.userId)
    const language = await getContentLanguage(scope.userId, scope.accountId, resolveLocale(await getLocale()))
    const projectId = await createVideoProject(scope, {
      title: trend.title, doc: emptyDoc(), source: { trendId, title: trend.title, url: trend.url, source: trend.source },
    })
    const payload: ReelPayload = { trendId, language, voice: voice ?? voicesFor(language)[0].name, music: music !== false }
    try {
      await enqueueVideoJob(scope, { kind: 'reel', projectId, payload })
    } catch (error) {
      await deleteVideoProject(scope, projectId)
      // Another tab was first by a blink; the database lets only one through.
      const theirs = await openReelProject(scope, trendId)
      if (theirs) return { href: `/video/${theirs}` }
      throw error
    }
    await markTrendUsed(scope.userId, scope.accountId, trend.id)
    return { href: `/video/${projectId}` }
  } catch (error) {
    if (error instanceof AiLimitError) return { error: error.message }
    if (error instanceof VideoError) return { error: (await getTranslations('video'))(`errors.${error.code}`) }
    console.error('[boost] boost jadi reels gagal:', describeError(error))
    return { error: t('errors.reelFailed') }
  }
}

/** Buat carousel on a sales moment with one of its angles: only a moment still on the upcoming list, so the date in the brief is real. */
export async function startMomentCarouselAction(key: unknown, date: unknown, angle: unknown): Promise<StartResult> {
  const t = await getTranslations('ideas')
  const { userId, accountId } = await requireAccount()
  const moment = upcomingMoments(new Date()).find((item) => item.key === key && item.date === date)
  if (!moment || !isMomentAngle(angle)) return { error: t('errors.missing') }
  try {
    const locale = await getLocale()
    const { name, angles, dateLabel } = momentText(t, moment, locale)
    const brief = t('momentBrief', { name, date: dateLabel, approximate: moment.approximate ? 'true' : 'false' })
    const ideaId = await addBriefedIdea(userId, accountId, clip(angles[angle], IDEA_MAX_LENGTH), brief)
    return { href: `/buat?ide=${ideaId}` }
  } catch (error) {
    console.error('[ide] momen jualan gagal dibuka:', describeError(error))
    return { error: t('errors.failed') }
  }
}
