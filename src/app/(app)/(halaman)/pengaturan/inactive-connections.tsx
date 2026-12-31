
import { getTranslations } from 'next-intl/server'
import { getConnection, getConnectedAccountId } from '@/lib/connection'
import { getThreadsConnection } from '@/lib/threads-connection'
import { tiktokConfigured } from '@/lib/tiktok-api'
import { getTikTokConnection, tiktokDmLogin } from '@/lib/tiktok-connection'
import { tiktokDmConfigured } from '@/lib/tiktok-dm-api'
import { firstValue, type SearchParams } from '@/lib/params'
import { Notice } from '@/components/notice'
import { disconnectInstagram, disconnectThreads, disconnectTikTok, disconnectTikTokDm } from './actions'

/** Connection removal stays available even when paid features and onboarding are unavailable. */
export async function InactiveConnections({ userId, params }: { userId: string; params: SearchParams }) {
  const t = await getTranslations('settings')

  const [connection, accountId] = await Promise.all([getConnection(userId), getConnectedAccountId(userId)])
  // The placeholder from onboarding's username isn't a login with Instagram: nothing to disconnect.
  const instagram = connection?.provisional ? null : connection
  const threads = accountId ? await getThreadsConnection(userId, accountId) : null
  const tiktok = accountId && tiktokConfigured() ? await getTikTokConnection(userId, accountId) : null
  const tiktokDm = accountId && tiktokDmConfigured() ? await tiktokDmLogin.getConnection(userId, accountId) : null
  const disconnected = ['ig', 'th', 'tt', 'ttdm'].some((key) => firstValue(params[key]) === 'disconnected')
  const failed = ['ig_error', 'th_error', 'tt_error', 'ttdm_error'].some((key) => firstValue(params[key]) === 'gagal_putus')
  return <section className="space-y-4">
    {disconnected && <Notice tone="success">{t('inactive_connections.accountDisconnected')}</Notice>}
    {failed && <Notice tone="error">{t('inactive_connections.couldnTDisconnectTryAgain')}</Notice>}
    {(instagram || threads || tiktok || tiktokDm) && <><h2 className="text-lg font-semibold">{t('inactive_connections.accountConnections')}</h2><p className="text-sm text-ink-muted">{t('inactive_connections.accessTokensAreStoredEncryptedDisconnectAn')}</p>
      <div className="flex flex-wrap gap-2">{[
        { show: instagram, label: t('inactive_connections.disconnectInstagram', { v0: instagram?.username ?? '' }), action: disconnectInstagram },
        { show: threads, label: t('inactive_connections.disconnectThreads'), action: disconnectThreads },
        { show: tiktok, label: t('inactive_connections.disconnectTikTok'), action: disconnectTikTok },
        { show: tiktokDm, label: t('inactive_connections.disconnectTikTokDm'), action: disconnectTikTokDm },
      ].filter((item) => item.show).map((item) => <form key={item.label} action={item.action}><button className="min-h-11 rounded-lg border border-hairline px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50">{item.label}</button></form>)}</div></>}
  </section>
}
