import { getLocale, getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { Notice } from '@/components/notice'
import { listAdminUsers } from '@/lib/admin'
import { requireAdmin } from '@/lib/auth'
import { audienceCounts } from '@/lib/email-campaign-options'
import { emailTemplates } from '@/lib/email-templates'
import { appUrl } from '@/lib/env'
import { ConfigError, describeError } from '@/lib/errors'
import { formatShortDateTime } from '@/lib/format'
import { emailFrom, listBroadcasts, resendConfigured, type BroadcastSummary } from '@/lib/resend'
import { CARD, CARD_TITLE, HINT, TABLE, TD, TH } from '../ui'
import { CampaignForm } from './campaign-form'

const STATUSES = ['draft', 'scheduled', 'queued', 'sending', 'sent', 'canceled', 'failed'] as const

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin')
  return { title: t('email.metaTitle') }
}

export default async function AdminEmailPage() {
  const t = await getTranslations('admin')
  return (
    <Suspense fallback={<LoadingState label={t('email.loading')} />}>
      <EmailCampaigns />
    </Suspense>
  )
}

async function EmailCampaigns() {
  const t = await getTranslations('admin')
  await connection()
  await requireAdmin()
  let counts
  try {
    counts = audienceCounts(await listAdminUsers(), new Date())
  } catch (error) {
    console.error('[admin] email gagal dimuat:', describeError(error))
    return <Notice tone="warning">{error instanceof ConfigError ? t('loadErrors.configuration', { message: error.message }) : t('loadErrors.database')}</Notice>
  }
  const configured = resendConfigured()
  return (
    <div className="space-y-4">
      {configured
        ? <p className={HINT}>{t('email.from', { from: emailFrom() })}</p>
        : <Notice tone="warning">{t('email.errors.noKey')}</Notice>}
      <CampaignForm templates={emailTemplates(appUrl('/'))} counts={counts} />
      {configured && <History />}
    </div>
  )
}

async function History() {
  const t = await getTranslations('admin')
  const locale = await getLocale()
  let broadcasts: BroadcastSummary[]
  try {
    broadcasts = await listBroadcasts(20)
  } catch (error) {
    console.error('[admin] riwayat email gagal dimuat:', describeError(error))
    return <Notice tone="warning">{t('email.historyFailed')}</Notice>
  }
  const statusLabel = (status: string) =>
    (STATUSES as readonly string[]).includes(status) ? t(`email.statuses.${status as (typeof STATUSES)[number]}`) : status
  return (
    <section className={CARD}>
      <h2 className={CARD_TITLE}>{t('email.history')}</h2>
      {broadcasts.length === 0
        ? <p className={HINT}>{t('email.historyEmpty')}</p>
        : (
          <div className="overflow-x-auto">
            <table className={TABLE}>
              <thead>
                <tr>
                  <th className={TH}>{t('email.historyName')}</th>
                  <th className={TH}>{t('email.historyStatus')}</th>
                  <th className={TH}>{t('email.historyDate')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {broadcasts.map((broadcast) => {
                  const date = broadcast.sentAt ?? broadcast.createdAt
                  return (
                    <tr key={broadcast.id}>
                      <td className={TD}>{broadcast.name || '—'}</td>
                      <td className={TD}>{statusLabel(broadcast.status)}</td>
                      <td className={`${TD} whitespace-nowrap`}>{date ? formatShortDateTime(date, locale) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      <p className={HINT}>{t('email.historyHint')}</p>
    </section>
  )
}
