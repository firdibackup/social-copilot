import { getLocale, getTranslations } from 'next-intl/server'
import { Notice } from '@/components/notice'
import { TikTokIcon } from '@/components/platform-icons'
import { requireUser } from '@/lib/auth'
import { formatDay } from '@/lib/calendar'
import { getConnectedAccountId } from '@/lib/connection'
import { describeError } from '@/lib/errors'
import { wibDateKey } from '@/lib/format'
import { firstValue, type SearchParams } from '@/lib/params'
import { getTikTokConnection, mayPostToTikTok, type TikTokConnection } from '@/lib/tiktok-connection'
import { TikTokDisconnectButton } from './disconnect-button'

const ERROR_CODES = [
  'gagal_mulai', 'ditolak', 'state_tidak_valid', 'sesi_lain', 'perlu_instagram', 'izin_kurang',
  'gagal_token', 'gagal_profil', 'gagal_database', 'akun_dipakai', 'gagal_putus',
] as const

const isErrorCode = (code: string): code is (typeof ERROR_CODES)[number] => (ERROR_CODES as readonly string[]).includes(code)

type LoadResult = { hasInstagram: boolean; connection: TikTokConnection | null } | null

/** Null when the connection can't be read. */
async function loadTikTok(userId: string): Promise<LoadResult> {
  try {
    // TikTok belongs to the connected Instagram account, like Threads.
    const accountId = await getConnectedAccountId(userId)
    return { hasInstagram: accountId !== null, connection: accountId ? await getTikTokConnection(userId, accountId) : null }
  } catch (error) {
    console.error('[pengaturan] koneksi TikTok gagal dimuat:', describeError(error))
    return null
  }
}

/** Posting carousels to TikTok. Hidden while the app has no TikTok keys or this user may not use it yet. */
export async function TikTokSettings({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getTranslations('settings.tiktok_settings')
  const userId = await requireUser()
  if (!(await mayPostToTikTok(userId))) return null

  const params = await searchParams
  const result = await loadTikTok(userId)
  const outcome = firstValue(params.tt)
  const errorCode = firstValue(params.tt_error)

  return (
    <section id="tiktok" aria-labelledby="tiktok-heading" className="space-y-4">
      {(outcome === 'connected' || outcome === 'disconnected') && <Notice tone="success">{t(outcome)}</Notice>}
      {errorCode && <Notice tone="error">{t(isErrorCode(errorCode) ? `errors.${errorCode}` : 'errors.unknown')}</Notice>}

      <div className="rounded-xl border border-zinc-200 bg-white p-6">
        <div className="flex items-start gap-4">
          <div className="rounded-lg bg-zinc-100 p-2.5 text-zinc-700">
            <TikTokIcon />
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <h2 id="tiktok-heading" className="font-medium text-zinc-900">
              TikTok
            </h2>
            {!result ? (
              <Notice tone="warning">{t('errors.gagal_database')}</Notice>
            ) : !result.hasInstagram ? (
              <p className="text-sm text-zinc-600">{t('needsInstagram')}</p>
            ) : (
              <TikTokDetails connection={result.connection} />
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

async function TikTokDetails({ connection }: { connection: TikTokConnection | null }) {
  const locale = await getLocale()
  const t = await getTranslations('settings.tiktok_settings')

  if (!connection) {
    return (
      <>
        <p className="text-sm text-zinc-600">{t('intro')}</p>
        <ConnectLink label={t('connect')} />
      </>
    )
  }

  const needsReconnect = connection.status === 'needs_reconnect'
  return (
    <>
      <p className="break-words text-sm text-zinc-600">
        <span className="font-medium text-zinc-900">{connection.displayName}</span>
        {' · '}
        {t('connectedSince', { date: formatDay(wibDateKey(connection.connectedAt), locale) })}
      </p>
      {needsReconnect ? (
        <Notice tone="error">{t('expired')}</Notice>
      ) : (
        <p className="flex items-center gap-1.5 text-sm text-emerald-700">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
          {t('active')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <ConnectLink label={t('reconnect')} secondary={!needsReconnect} />
        <TikTokDisconnectButton name={connection.displayName} />
      </div>
    </>
  )
}

function ConnectLink({ label, secondary = false }: { label: string; secondary?: boolean }) {
  // A plain <a>: the route handler redirects off-site to TikTok, which a client-side <Link> can't follow.
  return (
    <a
      href="/api/auth/tiktok/start"
      className={
        secondary
          ? 'inline-flex min-h-11 items-center rounded-lg border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50'
          : 'inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover'
      }
    >
      {label}
    </a>
  )
}
