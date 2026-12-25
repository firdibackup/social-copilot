import { getLocale, getTranslations } from 'next-intl/server'
import { Notice } from '@/components/notice'
import { describeError } from '@/lib/errors'
import { formatShortDateTime } from '@/lib/format'
import { getRouterQuota } from '@/lib/router-quota'
import {
  IMAGE_PROVIDERS,
  QUOTA_PROVIDERS,
  estimateImages,
  estimateProvider,
  type QuotaAccount,
  type QuotaProvider,
  type QuotaSnapshot,
  type QuotaWindow,
} from '@/lib/router-quota-options'
import { CARD, CARD_TITLE } from './ui'

/** The worker reads every 5 minutes; three missed readings mean it has stopped or lost the password. */
const STALE_MS = 20 * 60_000

type Translate = Awaited<ReturnType<typeof getTranslations<'admin'>>>
type Locale = Parameters<typeof formatShortDateTime>[1]

const PROVIDER_NAMES: Record<QuotaProvider, string> = { antigravity: 'Gemini', codex: 'ChatGPT', claude: 'Claude' }

/** The remaining quota of 9Router's provider accounts, and how many images it is still good for. */
export async function QuotaCard() {
  const t = await getTranslations('admin')
  const locale = (await getLocale()) as Locale
  let snapshot: QuotaSnapshot | null
  try {
    snapshot = await getRouterQuota()
  } catch (error) {
    console.error('[admin] kuota 9Router gagal dimuat:', describeError(error))
    return <Notice tone="warning">{t('quota.loadError')}</Notice>
  }
  const stale = snapshot !== null && new Date().getTime() - Date.parse(snapshot.checkedAt) > STALE_MS

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={CARD_TITLE}>{t('quota.title')}</h2>
        {snapshot && <p className="text-xs text-zinc-500">{t('quota.checkedAt', { time: formatShortDateTime(new Date(snapshot.checkedAt), locale) })}</p>}
      </div>
      {!snapshot ? (
        <p className="text-sm text-zinc-500">{t('quota.empty')}</p>
      ) : (
        <>
          {stale && <Notice tone="warning">{t('quota.stale')}</Notice>}
          <div className="grid gap-3 sm:grid-cols-2">
            {IMAGE_PROVIDERS.map((provider) => (
              <ImageSummary key={provider} provider={provider} accounts={snapshot.accounts.filter((account) => account.provider === provider)} t={t} />
            ))}
          </div>
          <p className="text-xs text-zinc-500">{t('quota.estimateHint')}</p>
          {QUOTA_PROVIDERS.map((provider) => {
            const accounts = snapshot.accounts.filter((account) => account.provider === provider)
            if (accounts.length === 0) return null
            return (
              <div key={provider} className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                  {IMAGE_PROVIDERS.includes(provider) ? t('quota.imageAccounts', { name: PROVIDER_NAMES[provider] }) : t('quota.textAccounts', { name: PROVIDER_NAMES[provider] })}
                </h3>
                <ul className="grid gap-2 lg:grid-cols-3">
                  {accounts.map((account) => (
                    <AccountRow key={account.id} account={account} t={t} locale={locale} />
                  ))}
                </ul>
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}

function ImageSummary({ provider, accounts, t }: { provider: QuotaProvider; accounts: QuotaAccount[]; t: Translate }) {
  const total = estimateProvider(accounts)
  return (
    <div className="space-y-2 rounded-lg border border-zinc-200 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold text-zinc-900">{t('quota.imageTitle', { name: PROVIDER_NAMES[provider] })}</p>
        <p className="text-xs text-zinc-500">{t('quota.accounts', { count: total.accounts })}</p>
      </div>
      {total.remaining === null ? (
        <p className="text-sm text-zinc-500">{t('quota.noData')}</p>
      ) : (
        <>
          <Bar remaining={total.remaining} />
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span className="text-zinc-700">{t('quota.percentLeft', { percent: total.remaining })}</span>
            <span className="font-semibold text-zinc-900">
              {total.images === null ? t('quota.learning') : t(total.rough ? 'quota.imagesLeftRough' : 'quota.imagesLeft', { count: total.images })}
            </span>
          </p>
        </>
      )}
    </div>
  )
}

function AccountRow({ account, t, locale }: { account: QuotaAccount; t: Translate; locale: Locale }) {
  const estimate = estimateImages(account)
  const showsImages = IMAGE_PROVIDERS.includes(account.provider) && account.available
  return (
    <li className="space-y-2 rounded-lg bg-zinc-50 p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium text-zinc-900">
          {t('quota.account', { name: PROVIDER_NAMES[account.provider], number: account.number })}
          {account.plan && <span className="ml-1.5 text-xs font-normal text-zinc-500">{account.plan}</span>}
        </p>
        {showsImages && (
          <p className="text-xs font-medium text-zinc-700">
            {estimate.images === null ? t('quota.learningShort') : t(estimate.rough ? 'quota.imagesLeftRough' : 'quota.imagesLeft', { count: estimate.images })}
          </p>
        )}
      </div>
      {!account.available ? (
        <p className="text-xs text-zinc-500">{t('quota.unavailable')}</p>
      ) : (
        account.windows.map((window) => <WindowBar key={window.key} window={window} t={t} locale={locale} />)
      )}
    </li>
  )
}

function WindowBar({ window, t, locale }: { window: QuotaWindow; t: Translate; locale: Locale }) {
  return (
    <div className="space-y-1">
      <p className="flex justify-between gap-2 text-xs text-zinc-500">
        <span>{windowLabel(window.key, t)}</span>
        <span>
          <span className="font-medium text-zinc-900">{Math.round(window.remaining)}%</span>
          {window.resetAt && ` · ${t('quota.resetsAt', { time: formatShortDateTime(new Date(window.resetAt), locale) })}`}
        </span>
      </p>
      <Bar remaining={window.remaining} thin />
    </div>
  )
}

export function Bar({ remaining, thin = false }: { remaining: number; thin?: boolean }) {
  const tone = remaining <= 0 ? 'bg-red-500' : remaining < 20 ? 'bg-amber-500' : 'bg-emerald-500'
  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(remaining)}
      className={`overflow-hidden rounded-full bg-zinc-200 ${thin ? 'h-1.5' : 'h-2.5'}`}
    >
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(0, Math.min(100, remaining))}%` }} />
    </div>
  )
}

/** 9Router's window keys, for people; an unknown key is shown as it is. */
function windowLabel(key: string, t: Translate): string {
  if (/image/i.test(key)) return t('quota.windows.image')
  if (/fable/i.test(key)) return t('quota.windows.fable')
  if (key.startsWith('session')) return t('quota.windows.session')
  if (key.startsWith('weekly') || key === 'gemini_weekly') return t('quota.windows.weekly')
  return key
}
