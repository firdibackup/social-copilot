'use server'

import { getTranslations } from 'next-intl/server'
import { requireAccount, type AccountScope } from '@/lib/auth'
import { getAccountStrategy } from '@/lib/brand'
import { IDEA_MAX_LENGTH } from '@/lib/content-ai'
import { describeError } from '@/lib/errors'
import { addBriefedIdea } from '@/lib/ideas'
import { isUuid } from '@/lib/params'
import { clip } from '@/lib/script-options'
import { listTikTokTrends, markTikTokTrend } from '@/lib/tiktok-trends'
import type { TikTokTrendCard } from '@/lib/tiktok-trend-options'
import { mayUseTikTok } from '@/lib/video/access'
import { VideoError } from '@/lib/video/error'
import { isVoice } from '@/lib/video/options'
import { requireVideo } from '@/lib/video/require-video'
import type { StartResult } from './actions'
import { reelFailure, startReel } from './reel-start'

/** The trend as this account sees it, with the pillar it is told for: its own angle belongs to the pillar it was matched with. */
async function chosen({ userId, accountId }: AccountScope, trendId: string, pillarId: unknown): Promise<{ trend: TikTokTrendCard; pillar: string; angle: string } | null> {
  const strategy = await getAccountStrategy(userId, accountId)
  const trend = (await listTikTokTrends(userId, accountId, strategy)).trends.find(({ id }) => id === trendId)
  if (!trend) return null
  const pillar = strategy?.pillars.find(({ id }) => id === pillarId)
  return { trend, pillar: pillar?.name ?? '', angle: pillar && trend.pillarId === pillar.id ? trend.angle : '' }
}

/** Jadikan Reels on a TikTok trend: our own version, with silent pieces of that film. Only with the owner's word that they may use them. */
export async function startTikTokReelAction(trendId: unknown, input: { voice?: unknown; music?: unknown; textStyle?: unknown; length?: unknown; pillarId?: unknown; rights?: unknown }): Promise<StartResult> {
  const t = await getTranslations('ideas')
  const scope = await requireVideo()
  const { voice, music, textStyle, length, pillarId, rights } = input ?? {}
  if (!isUuid(trendId) || !isVoice(voice)) return { error: t('errors.missing') }
  try {
    if (!(await mayUseTikTok(scope.userId))) throw new VideoError('reels_closed')
    if (rights !== true) return { error: t('tiktok.rightsMissing') }
    const found = await chosen(scope, trendId, pillarId)
    if (!found) return { error: t('errors.missing') }
    const { trend, pillar, angle } = found
    return await startReel(scope, { ...trend, source: `@${trend.maker} (TikTok)` }, { voice, music: music !== false, textStyle, length, tiktok: { pillar, angle } },
      () => markTikTokTrend(scope.userId, scope.accountId, trend.id, { made: true }))
  } catch (error) {
    return reelFailure(error)
  }
}

/** Buat carousel: the topic becomes an idea with what is known of the film as its facts. Nothing of the film itself is used. */
export async function startTikTokCarouselAction(trendId: unknown): Promise<StartResult> {
  const t = await getTranslations('ideas')
  const scope = await requireAccount()
  const { userId, accountId } = scope
  if (!isUuid(trendId) || !(await mayUseTikTok(userId))) return { error: t('errors.missing') }
  try {
    const found = await chosen(scope, trendId, null)
    if (!found) return { error: t('errors.missing') }
    const { trend } = found
    const brief = t('tiktok.brief', { maker: trend.maker, title: trend.title, summary: clip(trend.summary, 500), caption: clip(trend.caption, 300), angle: clip(trend.angle, 300) })
    const ideaId = await addBriefedIdea(userId, accountId, clip(trend.title, IDEA_MAX_LENGTH), clip(brief, 2000))
    await markTikTokTrend(userId, accountId, trend.id, { made: true })
    return { href: `/buat?ide=${ideaId}` }
  } catch (error) {
    console.error('[boost] tren TikTok jadi carousel gagal:', describeError(error))
    return { error: t('errors.failed') }
  }
}

/** Abaikan and its Urungkan: only this account stops seeing it. */
export async function hideTikTokAction(trendId: unknown, hidden: unknown): Promise<{ error?: string }> {
  const t = await getTranslations('ideas')
  const { userId, accountId } = await requireAccount()
  if (!isUuid(trendId) || !(await mayUseTikTok(userId))) return { error: t('errors.missing') }
  try {
    await markTikTokTrend(userId, accountId, trendId, { hidden: hidden === true })
    return {}
  } catch (error) {
    console.error('[boost] tren TikTok tidak bisa diabaikan:', describeError(error))
    return { error: t('errors.failed') }
  }
}
