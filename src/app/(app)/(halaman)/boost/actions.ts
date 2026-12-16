'use server'

import { getLocale, getTranslations } from 'next-intl/server'
import { currentPeriod, currentUser, isAdmin, requireAccount } from '@/lib/auth'
import { IDEA_MAX_LENGTH } from '@/lib/content-ai'
import { describeError } from '@/lib/errors'
import { addBriefedIdea } from '@/lib/ideas'
import { isUuid } from '@/lib/params'
import { isMomentAngle, upcomingMoments } from '@/lib/sales-moments'
import { getTrendIdea, isFreeTrendIdea, markTrendUsed } from '@/lib/trend-ideas'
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
    const locale = await getLocale()
    const date = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' })
      .format(new Date(trend.publishedAt))
    const brief = t('trendBrief', { source: trend.source, date, title: trend.title, summary: trend.summary || trend.title })
    // Boost writes the news itself: the idea is named after the headline, not the card's selling angle.
    const ideaId = await addBriefedIdea(userId, accountId, clip(trend.title, IDEA_MAX_LENGTH), clip(brief, 2000), trend.id)
    await markTrendUsed(userId, accountId, trend.id)
    return { href: `/buat?ide=${ideaId}` }
  } catch (error) {
    console.error('[boost] boost jadi carousel gagal:', describeError(error))
    return { error: t('errors.failed') }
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
