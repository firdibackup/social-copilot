import { getTranslations } from 'next-intl/server'
import Link from 'next/link'
import { ConnectInstagramNotice } from '@/components/connect-instagram-notice'
import { Notice } from '@/components/notice'
import { getCurrentPeriod } from '@/lib/billing'
import type { Connection } from '@/lib/connection'
import { COMMENTS_SCOPE, MESSAGES_SCOPE } from '@/lib/instagram'

export const RECONNECT_LINK = 'font-medium underline underline-offset-2'

/** What keeps `scope` from working on this connection, with the link that fixes it; null when nothing does. */
export async function InstagramNotice({ instagram, scope }: { instagram: Connection | null; scope: typeof COMMENTS_SCOPE | typeof MESSAGES_SCOPE }) {
  const t = await getTranslations('inbox.page')
  if (!instagram) return <Notice tone="warning">{t('connectYourInstagramAccountInSettingsFirst')}</Notice>
  if (instagram.provisional) return <ConnectInstagramNotice />
  // A plain <a>: the route redirects off-site to Instagram.
  const values = { username: instagram.username, reconnect: (chunks: React.ReactNode) => <a href="/api/auth/instagram/start" className={RECONNECT_LINK}>{chunks}</a> }
  if (instagram.status === 'needs_reconnect') return <Notice tone="error">{t.rich('instagramExpired', values)}</Notice>
  if (!instagram.scopes.includes(scope)) {
    return <Notice tone="warning">{t.rich(scope === MESSAGES_SCOPE ? 'dmPermission' : 'instagramPermission', values)}</Notice>
  }
  return null
}

/** The DM tab and the Auto DM form: the permission, then the paid plan the webhook asks for before it stores or answers. */
export async function DmNotices({ userId, instagram }: { userId: string; instagram: Connection | null }) {
  const t = await getTranslations('inbox.page')
  const paid = await getCurrentPeriod(userId).then(Boolean, () => true)
  return (
    <>
      <InstagramNotice instagram={instagram} scope={MESSAGES_SCOPE} />
      {!paid && (
        <Notice tone="warning">
          {t.rich('dmNeedsPlan', { plans: (chunks) => <Link href="/langganan" className={RECONNECT_LINK}>{chunks}</Link> })}
        </Notice>
      )}
    </>
  )
}
