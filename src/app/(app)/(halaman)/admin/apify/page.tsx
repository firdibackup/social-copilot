import { getLocale, getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { Notice } from '@/components/notice'
import { APIFY_KEY_SLOTS, isLeftOut, type ApifyKeyInfo, type ApifyKeyStatus } from '@/lib/apify-key-options'
import { listApifyKeys } from '@/lib/apify-keys'
import { requireAdmin } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { formatShortDateTime } from '@/lib/format'
import { CARD, CARD_TITLE, HINT } from '../ui'
import { CheckButton, KeyButtons, KeyForm } from './key-forms'

type Translate = Awaited<ReturnType<typeof getTranslations<'admin'>>>
type Locale = Parameters<typeof formatShortDateTime>[1]

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin')
  return { title: t('apify.metaTitle') }
}

export default async function ApifyPage() {
  const t = await getTranslations('admin')
  return (
    <Suspense fallback={<LoadingState variant="form" className="max-w-4xl" label={t('apify.loading')} />}>
      <Keys />
    </Suspense>
  )
}

const BADGE: Record<ApifyKeyStatus, string> = {
  belum_dicek: 'bg-zinc-100 text-zinc-700',
  sehat: 'bg-emerald-50 text-emerald-700',
  hampir_habis: 'bg-amber-50 text-amber-800',
  habis: 'bg-red-50 text-red-700',
  ditolak: 'bg-red-50 text-red-700',
  limit: 'bg-amber-50 text-amber-800',
  error: 'bg-zinc-100 text-zinc-700',
}

async function Keys() {
  const t = await getTranslations('admin')
  const locale = (await getLocale()) as Locale
  await connection()
  await requireAdmin()
  const keys = await listApifyKeys().catch((error: unknown) => {
    console.error('[admin] kunci Apify gagal dimuat:', describeError(error))
    return null
  })
  const now = new Date().getTime()

  return (
    <div className="max-w-4xl space-y-4">
      <section className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className={CARD_TITLE}>{t('apify.title')}</h2>
            <p className={HINT}>{t('apify.intro')}</p>
            <p className={HINT}>{t('apify.telegram')}</p>
            {keys?.length === 0 && <p className={HINT}>{t('apify.fallback')}</p>}
          </div>
          {keys && keys.length > 0 && <CheckButton />}
        </div>
        {!keys && <Notice tone="warning">{t('apify.migration')}</Notice>}
        {keys && (
          <ol className="grid gap-3 lg:grid-cols-3">
            {APIFY_KEY_SLOTS.map((slot) => (
              <SlotCard key={slot} slot={slot} info={keys.find((key) => key.slot === slot) ?? null} now={now} t={t} locale={locale} />
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}

function SlotCard({ slot, info, now, t, locale }: { slot: number; info: ApifyKeyInfo | null; now: number; t: Translate; locale: Locale }) {
  const date = (iso: string) => formatShortDateTime(new Date(iso), locale)
  const usage = info?.usage && info.usage.limitUsd > 0 ? info.usage : null
  const percent = usage ? Math.min(100, Math.round((usage.usedUsd / usage.limitUsd) * 100)) : 0
  return (
    <li className="space-y-3 rounded-lg border border-zinc-200 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-zinc-900">{t('apify.slot', { slot })}</p>
        {info && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${info.active ? BADGE[info.status] : BADGE.belum_dicek}`}>
            {info.active ? t(`apify.status.${info.status}`) : t('apify.off')}
          </span>
        )}
      </div>
      {!info && <p className={HINT}>{t('apify.empty')}</p>}
      {info && (
        <div className="space-y-2 text-sm text-zinc-700">
          <p className="font-mono text-xs">•••• {info.hint}</p>
          {usage && (
            <div className="space-y-1">
              <p>{t('apify.usage', { used: usage.usedUsd.toFixed(2), limit: usage.limitUsd.toFixed(2), percent })}</p>
              <div className="h-2 overflow-hidden rounded-full bg-zinc-100" role="presentation">
                <div className={`h-full ${percent >= 100 ? 'bg-red-500' : percent >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${percent}%` }} />
              </div>
              {usage.cycleEnd && <p className={HINT}>{t('apify.cycleEnd', { date: date(usage.cycleEnd) })}</p>}
            </div>
          )}
          {info.status === 'habis' && info.skipUntil && isLeftOut(info, now) && <p className={HINT}>{t('apify.backAt', { date: date(info.skipUntil) })}</p>}
          <p className={HINT}>{info.checkedAt ? t('apify.checkedAt', { date: date(info.checkedAt) }) : t('apify.notChecked')}</p>
          <p className={HINT}>{info.lastUsedAt ? t('apify.usedAt', { date: date(info.lastUsedAt) }) : t('apify.notUsed')}</p>
          {info.lastError && info.status !== 'sehat' && <p className="text-xs text-red-700">{info.lastError}</p>}
          <KeyButtons slot={slot} active={info.active} />
        </div>
      )}
      <KeyForm slot={slot} hasKey={Boolean(info)} />
    </li>
  )
}
