import { getLocale, getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { Notice } from '@/components/notice'
import { getAppSettings } from '@/lib/app-settings'
import { requireAdmin } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { formatShortDateTime } from '@/lib/format'
import { getGeminiLoginInfo } from '@/lib/gemini-login'
import { getGeminiCookieInfo, type GeminiCookieInfo } from '@/lib/gemini-vps'
import { ANTIGRAVITY_MODEL, CHATGPT_MODEL, OTHER_CHATGPT_MODELS, type ChannelConfig, type ImageChannel } from '@/lib/image-channel-options'
import { readChannelOverview, type ChannelOverview } from '@/lib/image-channel-status'
import { isImageModel, listModels } from '@/lib/nine-router'
import { QuotaCard } from '../quota-card'
import { CARD, CARD_TITLE, HINT } from '../ui'
import { ChannelForm } from './channel-form'
import { CookieForm } from './cookie-form'
import { GeminiCredits } from './gemini-credits'
import { LiveRefresh } from '@/components/live-refresh'
import { LoginCard } from './login-card'

type Translate = Awaited<ReturnType<typeof getTranslations<'admin'>>>
type Locale = Parameters<typeof formatShortDateTime>[1]

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin')
  return { title: t('imageChannels.metaTitle') }
}

export default async function SaluranGambarPage() {
  const t = await getTranslations('admin')
  return (
    <Suspense fallback={<LoadingState variant="form" className="max-w-4xl" label={t('imageChannels.loading')} />}>
      <Channels />
    </Suspense>
  )
}

const quietly = <T,>(promise: Promise<T>, what: string): Promise<T | null> =>
  promise.catch((error: unknown) => {
    console.error(`[admin] ${what} gagal dimuat:`, describeError(error))
    return null
  })

async function Channels() {
  const t = await getTranslations('admin')
  const locale = (await getLocale()) as Locale
  await connection()
  await requireAdmin()
  const [settings, overview, cookie, login, models] = await Promise.all([
    getAppSettings(),
    quietly(readChannelOverview(), 'status saluran gambar'),
    quietly(getGeminiCookieInfo(), 'info cookie Gemini'),
    quietly(getGeminiLoginInfo(), 'info login Google'),
    quietly(listModels(), 'daftar model 9Router'),
  ])
  const config = settings.imageChannels
  const now = new Date().getTime()
  const imageModels = [...new Set([ANTIGRAVITY_MODEL, CHATGPT_MODEL, ...OTHER_CHATGPT_MODELS, ...(models ?? []).filter(isImageModel)])]

  return (
    <div className="max-w-4xl space-y-4">
      <section className={CARD}>
        <div className="space-y-1">
          <h2 className={CARD_TITLE}>{t('imageChannels.title')}</h2>
          <p className={HINT}>{t(`imageChannels.modes.${config.mode}.hint`)}</p>
          <p className={HINT}>{t('imageChannels.live')}</p>
        </div>
        <LiveRefresh everyMs={20_000} />
        {!overview && <Notice tone="warning">{t('imageChannels.migration')}</Notice>}
        <ol className="grid gap-3 lg:grid-cols-3">
          {config.order.map((channel, index) => (
            <ChannelCard key={channel} channel={channel} step={index + 1} config={config} overview={overview?.[channel] ?? null} now={now} t={t} locale={locale} />
          ))}
        </ol>
      </section>

      {config.enabled.gemini_vps && <GeminiCredits usage={cookie?.usage ?? null} t={t} locale={locale} />}

      <section className={CARD}>
        <h2 className={CARD_TITLE}>{t('imageChannels.form.title')}</h2>
        <ChannelForm config={config} imageModels={imageModels} />
      </section>

      <section className={CARD}>
        <div className="space-y-1">
          <h2 className={CARD_TITLE}>{t('imageChannels.login.title')}</h2>
          <p className={HINT}>{t('imageChannels.login.intro')}</p>
        </div>
        <LoginCard key={[login?.status, login?.requested, login?.startedAt, login?.finishedAt, login?.email, login?.hasPassword, login?.hasTotp].join('|')} initial={login} />
      </section>

      <section className={CARD}>
        <div className="space-y-1">
          <h2 className={CARD_TITLE}>{t('imageChannels.cookie.title')}</h2>
          <p className={HINT}>{t('imageChannels.cookie.intro')}</p>
        </div>
        <CookieState cookie={cookie} t={t} locale={locale} />
        <CookieForm />
      </section>

      <section className={CARD}>
        <h2 className={CARD_TITLE}>{t('imageChannels.limits.title')}</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-700">
          <li>{t('imageChannels.limits.gemini')}</li>
          <li>{t('imageChannels.limits.window')}</li>
          <li>
            {t('imageChannels.limits.check')}{' '}
            <a href="https://gemini.google.com/" target="_blank" rel="noreferrer" className="font-medium text-zinc-900 underline">
              gemini.google.com
            </a>
          </li>
          <li>{t('imageChannels.limits.router')}</li>
        </ul>
      </section>

      <QuotaCard />
    </div>
  )
}

function ChannelCard({
  channel,
  step,
  config,
  overview,
  now,
  t,
  locale,
}: {
  channel: ImageChannel
  step: number
  config: ChannelConfig
  overview: ChannelOverview | null
  now: number
  t: Translate
  locale: Locale
}) {
  const status = overview?.status ?? null
  const on = config.enabled[channel]
  const tone = !on ? 'off' : !status ? 'unknown' : status.state === 'sehat' ? 'ok' : 'failed'
  const badge = {
    off: 'bg-zinc-100 text-zinc-600',
    unknown: 'bg-zinc-100 text-zinc-600',
    ok: 'bg-emerald-50 text-emerald-700',
    failed: 'bg-red-50 text-red-700',
  }[tone]
  const kind = status?.state === 'gagal' ? (status.errorKind ?? 'lainnya') : null
  const explanation = kind && (channel !== 'gemini_vps' && (kind === 'limit_habis' || kind === 'mati') ? t(`imageChannels.routerErrors.${kind}`) : t(`imageChannels.errors.${kind}`))

  return (
    <li className="space-y-3 rounded-lg border border-zinc-200 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs text-zinc-500">{t('imageChannels.step', { step })}</p>
          <h3 className="text-sm font-semibold text-zinc-900">{t(`imageChannels.names.${channel}`)}</h3>
          <p className="font-mono text-xs text-zinc-500">{channel === 'gemini_vps' ? 'Gemini-FastAPI' : config.models[channel]}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${badge}`}>{t(`imageChannels.state.${tone}`)}</span>
      </div>
      {explanation && (
        <div className="space-y-1 text-sm">
          <p className="font-medium text-red-700">{t(`imageChannels.kinds.${kind}`)}</p>
          <p className="text-zinc-700">{explanation}</p>
          {status?.until && <p className="text-xs text-zinc-500">{t('imageChannels.until', { time: formatShortDateTime(new Date(status.until), locale) })}</p>}
          {status?.errorDetail && <p className="break-words rounded bg-zinc-50 px-2 py-1 font-mono text-xs text-zinc-600">{status.errorDetail}</p>}
        </div>
      )}
      {!status && on && <p className={HINT}>{t(channel === 'gemini_vps' ? 'imageChannels.noStatusVps' : 'imageChannels.noStatus')}</p>}
      {status && <p className={HINT}>{t('imageChannels.checkedAt', { time: formatShortDateTime(new Date(status.updatedAt), locale), ago: ago(status.updatedAt, now, t) })}</p>}
      {overview && (
        <dl className="grid grid-cols-4 gap-2 border-t border-zinc-100 pt-3 text-center">
          {(['last5h', 'last24h', 'last7d', 'failed24h'] as const).map((key) => (
            <div key={key}>
              <dd className="text-base font-semibold text-zinc-900">{overview.usage[key]}</dd>
              <dt className="text-[11px] text-zinc-500">{t(`imageChannels.usage.${key}`)}</dt>
            </div>
          ))}
        </dl>
      )}
    </li>
  )
}

/** How long ago, in the largest whole unit: the worker writes each channel's status about once a minute. */
function ago(time: string, now: number, t: Translate): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(time)) / 1000))
  if (seconds < 60) return t('imageChannels.ago.seconds', { count: seconds })
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return t('imageChannels.ago.minutes', { count: minutes })
  return t('imageChannels.ago.hours', { count: Math.round(minutes / 60) })
}

function CookieState({ cookie, t, locale }: { cookie: GeminiCookieInfo | null; t: Translate; locale: Locale }) {
  if (!cookie) return <p className="text-sm text-zinc-500">{t('imageChannels.cookie.none')}</p>
  const applied = cookie.appliedVersion >= cookie.version
  return (
    <p className="text-sm text-zinc-700">
      {t('imageChannels.cookie.saved_at', { version: cookie.version, time: formatShortDateTime(new Date(cookie.updatedAt), locale) })}{' '}
      {applied && cookie.appliedAt
        ? t('imageChannels.cookie.applied', { time: formatShortDateTime(new Date(cookie.appliedAt), locale) })
        : t('imageChannels.cookie.pending')}
    </p>
  )
}
