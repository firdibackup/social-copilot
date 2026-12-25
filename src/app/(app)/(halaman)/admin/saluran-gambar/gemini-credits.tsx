import type { getTranslations } from 'next-intl/server'
import { Notice } from '@/components/notice'
import { formatShortDateTime } from '@/lib/format'
import { geminiImagesLeft, type GeminiUsage } from '@/lib/gemini-usage-options'
import { Bar } from '../quota-card'
import { CARD, CARD_TITLE, HINT } from '../ui'

type Translate = Awaited<ReturnType<typeof getTranslations<'admin'>>>
type Locale = Parameters<typeof formatShortDateTime>[1]

/** The worker reads every 5 minutes; three missed readings mean it has stopped or the account signed out. */
const STALE_MS = 20 * 60_000

/** Google Gemini VPS's remaining credits per window and about how many images they still make. */
export function GeminiCredits({ usage, t, locale }: { usage: GeminiUsage | null; t: Translate; locale: Locale }) {
  const stale = usage !== null && new Date().getTime() - Date.parse(usage.checkedAt) > STALE_MS
  const left = usage && geminiImagesLeft(usage)
  return (
    <section className={CARD}>
      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className={CARD_TITLE}>{t('imageChannels.credits.title')}</h2>
          {usage && <span className="text-xs text-zinc-500">{t('quota.checkedAt', { time: formatShortDateTime(new Date(usage.checkedAt), locale) })}</span>}
        </div>
        <p className={HINT}>{t('imageChannels.credits.intro')}</p>
      </div>
      {!usage && <p className="text-sm text-zinc-500">{t('imageChannels.credits.empty')}</p>}
      {stale && <Notice tone="warning">{t('imageChannels.credits.stale')}</Notice>}
      {usage && left && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-2xl font-semibold text-zinc-900">{t('imageChannels.credits.imagesLeft', { count: left.images })}</p>
            {usage.plan && <p className="text-xs text-zinc-500">{t('imageChannels.credits.plan', { plan: usage.plan })}</p>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {usage.windows.map((window) => (
              <div key={window.key} className="space-y-1">
                <p className="flex justify-between gap-2 text-xs text-zinc-500">
                  <span>{t(`imageChannels.credits.windows.${window.key}`)}</span>
                  <span>
                    <span className="font-medium text-zinc-900">
                      {window.total
                        ? t('imageChannels.credits.credits', { remaining: window.remaining, total: window.total })
                        : t('imageChannels.credits.creditsNoTotal', { remaining: window.remaining })}
                    </span>
                    {window.resetAt && ` · ${t('quota.resetsAt', { time: formatShortDateTime(new Date(window.resetAt), locale) })}`}
                  </span>
                </p>
                {window.total ? <Bar remaining={(window.remaining / window.total) * 100} /> : null}
              </div>
            ))}
          </div>
          <p className={HINT}>{t(left.rough ? 'imageChannels.credits.perImageRough' : 'imageChannels.credits.perImage', { credits: Math.round(usage.perImage) })}</p>
        </div>
      )}
    </section>
  )
}
