import { getLocale, getTranslations } from 'next-intl/server'
import { Notice } from '@/components/notice'
import { TikTokIcon } from '@/components/tiktok-icon'
import { requireUser } from '@/lib/auth'
import { formatDay } from '@/lib/calendar'
import { getConnectedAccountId } from '@/lib/connection'
import { describeError } from '@/lib/errors'
import { wibDateKey } from '@/lib/format'
import { firstValue, type SearchParams } from '@/lib/params'
import { getTikTokConnection, mayPostToTikTok, mayUseTikTokDm, tiktokDmLogin, type TikTokConnection } from '@/lib/tiktok-connection'
import { TikTokDisconnectButton, type TikTokLoginKey } from './disconnect-button'

const ERROR_CODES = [
  'gagal_mulai', 'ditolak', 'state_tidak_valid', 'sesi_lain', 'perlu_instagram', 'izin_kurang',
  'gagal_token', 'gagal_profil', 'gagal_database', 'akun_dipakai', 'gagal_putus',
] as const

const isErrorCode = (code: string): code is (typeof ERROR_CODES)[number] => (ERROR_CODES as readonly string[]).includes(code)

/** TikTok gives posting and messages to two different apps, so each has a login and a card of its own. */
const LOGINS = {
  tiktok_settings: { id: 'tiktok', param: 'tt', start: '/api/auth/tiktok/start', isAllowed: mayPostToTikTok, getConnection: getTikTokConnection },
  tiktok_dm_settings: { id: 'tiktok-dm', param: 'ttdm', start: '/api/auth/tiktok-dm/start', isAllowed: mayUseTikTokDm, getConnection: tiktokDmLogin.getConnection },
} as const

type LoadResult = { hasInstagram: boolean; connection: TikTokConnection | null } | null

/** Null when the connection can't be read. */
async function loadTikTok(login: TikTokLoginKey, userId: string): Promise<LoadResult> {
  try {
    // TikTok belongs to the connected Instagram account, like Threads.
    const accountId = await getConnectedAccountId(userId)
    return { hasInstagram: accountId !== null, connection: accountId ? await LOGINS[login].getConnection(userId, accountId) : null }
  } catch (error) {
    console.error(`[pengaturan] ${login} gagal dimuat:`, describeError(error))
    return null
  }
}

/** Posting carousels to TikTok, or its DMs. Hidden while the app has no keys for it or this user may not use it yet. */
export async function TikTokSettings({ login, searchParams }: { login: TikTokLoginKey; searchParams: Promise<SearchParams> }) {
  const t = await getTranslations('settings')
  const { id, param, isAllowed } = LOGINS[login]
  const userId = await requireUser()
  if (!(await isAllowed(userId))) return null

  const params = await searchParams
  const result = await loadTikTok(login, userId)
  const outcome = firstValue(params[param])
  const errorCode = firstValue(params[`${param}_error`])

  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="space-y-4">
      {(outcome === 'connected' || outcome === 'disconnected') && <Notice tone="success">{t(`${login}.${outcome}`)}</Notice>}
      {errorCode && <Notice tone="error">{t(`${login}.errors.${isErrorCode(errorCode) ? errorCode : 'unknown'}`)}</Notice>}

      <div className="rounded-xl border border-zinc-200 bg-white p-6">
        <div className="flex items-start gap-4">
          <div className="rounded-lg bg-zinc-100 p-2.5 text-zinc-700">
            <TikTokIcon />
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <h2 id={`${id}-heading`} className="font-medium text-zinc-900">
              {login === 'tiktok_settings' ? 'TikTok' : 'DM TikTok'}
            </h2>
            {!result ? (
              <Notice tone="warning">{t(`${login}.errors.gagal_database`)}</Notice>
            ) : !result.hasInstagram ? (
              <p className="text-sm text-zinc-600">{t(`${login}.needsInstagram`)}</p>
            ) : (
              <TikTokDetails login={login} connection={result.connection} />
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

async function TikTokDetails({ login, connection }: { login: TikTokLoginKey; connection: TikTokConnection | null }) {
  const locale = await getLocale()
  const t = await getTranslations('settings')
  const { start } = LOGINS[login]

  if (!connection) {
    return (
      <>
        <p className="max-w-prose text-sm text-zinc-600">{t(`${login}.intro`)}</p>
        <ConnectLink href={start} label={t(`${login}.connect`)} />
      </>
    )
  }

  const needsReconnect = connection.status === 'needs_reconnect'
  return (
    <>
      <p className="break-words text-sm text-zinc-600">
        <span className="font-medium text-zinc-900">{connection.displayName}</span>
        {' · '}
        {t(`${login}.connectedSince`, { date: formatDay(wibDateKey(connection.connectedAt), locale) })}
      </p>
      {needsReconnect ? (
        <Notice tone="error">{t(`${login}.expired`)}</Notice>
      ) : (
        <p className="flex items-center gap-1.5 text-sm text-emerald-700">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
          {t(`${login}.active`)}
        </p>
      )}
      {login === 'tiktok_dm_settings' && <p className="max-w-prose text-sm text-zinc-600">{t('tiktok_dm_settings.howItWorks')}</p>}
      <div className="flex flex-wrap gap-2">
        <ConnectLink href={start} label={t(`${login}.reconnect`)} secondary={!needsReconnect} />
        <TikTokDisconnectButton login={login} name={connection.displayName} />
      </div>
    </>
  )
}

function ConnectLink({ href, label, secondary = false }: { href: string; label: string; secondary?: boolean }) {
  // A plain <a>: the route handler redirects off-site to TikTok, which a client-side <Link> can't follow.
  return (
    <a
      href={href}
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
