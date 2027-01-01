import { getLocale, getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { IntlMessages } from '@/i18n/client-messages'
import { resolveLocale } from '@/i18n/locale-config'
import { AiLimitError } from '@/lib/ai'
import { currentPeriod, currentUser, isAdmin, requireAccount } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { upcomingMoments } from '@/lib/sales-moments'
import { getAccountStrategy, getContentLanguage } from '@/lib/brand'
import { listIdeas } from '@/lib/ideas'
import { listTrendIdeas, type TrendList } from '@/lib/trend-ideas'
import { listTikTokTrends } from '@/lib/tiktok-trends'
import { canMakeReels, mayUseTikTok } from '@/lib/video/access'
import { assertReelAffordable } from '@/lib/video/requests'
import { IdeasView } from './ideas-view'
import { reelsMade } from './reels-made'
import type { TikTokTab } from './tiktok-view'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('ideas.page')
  return { title: t('title') }
}

export default async function BoostPage() {
  const t = await getTranslations('ideas.page')
  return (
    <Suspense fallback={<LoadingState label={t('loading')} />}>
      <Ideas />
    </Suspense>
  )
}

/** Null for whoever may not use it: the tab isn't there then. */
async function tikTokTab(userId: string, accountId: string): Promise<TikTokTab | null> {
  if (!(await mayUseTikTok(userId))) return null
  try {
    const strategy = await getAccountStrategy(userId, accountId)
    const pillars = (strategy?.pillars ?? []).map(({ id, name }) => ({ id, name }))
    return { ...(await listTikTokTrends(userId, accountId, strategy)), pillars, failed: false }
  } catch (cause) {
    console.error('[boost] tren TikTok gagal dimuat:', describeError(cause))
    return { trends: [], lastRunAt: null, pillars: [], failed: true }
  }
}

async function Ideas() {
  const { userId, accountId } = await requireAccount()
  const [period, user, locale, ideas] = await Promise.all([currentPeriod(userId), currentUser(), getLocale(),
    listIdeas(userId, accountId).catch((cause) => {
      console.error('[boost] ide tersimpan gagal dimuat:', describeError(cause))
      return []
    })])
  const paid = Boolean(period) || Boolean(user && isAdmin(user))
  const now = new Date()
  let list: TrendList | null = null
  let failed = false
  try {
    list = await listTrendIdeas(userId, accountId, paid, now)
  } catch (cause) {
    console.error('[boost] daftar tren gagal dimuat:', describeError(cause))
    failed = true
  }
  const reels = Boolean(user && await canMakeReels(user))
  // The page works without either: a story then offers Jadikan Reels, and the action itself checks both again.
  const [made, spent, reelLanguage, tiktok] = reels ? await Promise.all([
    reelsMade({ userId, accountId }).catch((cause) => {
      console.error('[boost] daftar reels gagal dimuat:', describeError(cause))
      return {}
    }),
    assertReelAffordable(userId).then(() => false, (cause) => cause instanceof AiLimitError),
    getContentLanguage(userId, accountId, resolveLocale(locale)),
    tikTokTab(userId, accountId),
  ]) : [{}, false, locale, null]
  return (
    <IntlMessages namespaces={['common', 'ideas']}>
      <IdeasView
        ideas={list?.ideas ?? []}
        lockedCount={list?.lockedCount ?? 0}
        lastRunAt={list?.lastRunAt ?? null}
        moments={upcomingMoments(now)}
        now={now.getTime()}
        locale={locale}
        reelLanguage={reelLanguage}
        failed={failed}
        reels={reels}
        reelsMade={made}
        reelsSpent={spent}
        tiktok={tiktok}
        saved={ideas.map((idea) => ({ id: idea.id, title: idea.title, scripted: idea.script !== null, boosted: idea.trendId !== null }))}
      />
    </IntlMessages>
  )
}
