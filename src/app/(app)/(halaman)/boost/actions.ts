'use server'

import { getLocale, getTranslations } from 'next-intl/server'
import { currentPeriod, currentUser, isAdmin, requireAccount } from '@/lib/auth'
import { IDEA_MAX_LENGTH } from '@/lib/content-ai'
import { describeError } from '@/lib/errors'
import { addBriefedIdea } from '@/lib/ideas'
import { isUuid } from '@/lib/params'
import { isMomentAngle, upcomingMoments } from '@/lib/sales-moments'
import { getTrendIdea, isFreeTrendIdea, markTrendUsed } from '@/lib/trend-ideas'
import { canMakeReels } from '@/lib/video/access'
import { requireVideo } from '@/lib/video/require-video'
import { VideoError } from '@/lib/video/error'
import { isVoice } from '@/lib/video/options'
import { momentText } from './moment-text'
import { reelFailure, startReel } from './reel-start'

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
export async function startTrendReelAction(trendId: unknown, voice?: unknown, music: unknown = true, textStyle?: unknown, length?: unknown): Promise<StartResult> {
  const t = await getTranslations('ideas')
  const scope = await requireVideo()
  if (!isUuid(trendId) || (voice !== undefined && !isVoice(voice))) return { error: t('errors.missing') }
  try {
    if (!(await canMakeReels(scope.userId))) throw new VideoError('reels_closed')
    const [trend, period, user] = await Promise.all([getTrendIdea(trendId), currentPeriod(scope.userId), currentUser()])
    if (!trend) return { error: t('errors.missing') }
    if (!period && !(user && isAdmin(user)) && !(await isFreeTrendIdea(trendId))) return { error: t('errors.locked') }
    return await startReel(scope, trend, { voice, music: music !== false, textStyle, length }, () => markTrendUsed(scope.userId, scope.accountId, trend.id))
  } catch (error) {
    return reelFailure(error)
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
