import { getLocale, getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { IntlMessages } from '@/i18n/client-messages'
import { currentPeriod, currentUser, isAdmin, requireAccount } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { upcomingMoments } from '@/lib/sales-moments'
import { listTrendIdeas, type TrendList } from '@/lib/trend-ideas'
import { IdeasView } from './ideas-view'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('ideas.page')
  return { title: t('title') }
}

export default async function IdePage() {
  const t = await getTranslations('ideas.page')
  return (
    <Suspense fallback={<LoadingState label={t('loading')} />}>
      <Ideas />
    </Suspense>
  )
}

async function Ideas() {
  const { userId, accountId } = await requireAccount()
  const [period, user, locale] = await Promise.all([currentPeriod(userId), currentUser(), getLocale()])
  const paid = Boolean(period) || Boolean(user && isAdmin(user))
  const now = new Date()
  let list: TrendList | null = null
  let error: string | null = null
  try {
    list = await listTrendIdeas(userId, accountId, paid, now)
  } catch (cause) {
    console.error('[ide] daftar ide tren gagal dimuat:', describeError(cause))
    error = describeError(cause)
  }
  return (
    <IntlMessages namespaces={['common', 'ideas']}>
      <IdeasView
        ideas={list?.ideas ?? []}
        lockedCount={list?.lockedCount ?? 0}
        lastRunAt={list?.lastRunAt ?? null}
        moments={upcomingMoments(now)}
        now={now.getTime()}
        locale={locale}
        error={error}
      />
    </IntlMessages>
  )
}
