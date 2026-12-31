'use client'

import { instagramLoginMessage } from '@/lib/instagram-login'
import { commonTranslations } from './client-translations'
import { confirmDialog } from './confirm-dialog'
import { InstagramIcon } from './platform-icons'

/** Whether an answer from the server means the owner must log in with Instagram before making content. */
export function isInstagramLoginNeeded(error: unknown): boolean {
  const message = error instanceof Error ? error.message : error
  return typeof message === 'string' && [instagramLoginMessage('id'), instagramLoginMessage('en')].includes(message.trim())
}

let showing = false

/** Asks for the Instagram login and starts it. A full page load: the route redirects to instagram.com. */
export async function showInstagramLoginDialog(): Promise<void> {
  const t = commonTranslations()
  if (showing) return
  showing = true
  try {
    const login = await confirmDialog({
      title: t('instagramLogin.title'),
      description: <><p>{t('instagramLogin.why')}</p><p>{t('instagramLogin.personal')}</p></>,
      confirmLabel: t('instagramLogin.login'),
      cancelLabel: t('instagramLogin.later'),
      icon: InstagramDialogIcon,
    })
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a route handler that leaves the site, not a page
    if (login) window.location.assign('/api/auth/instagram/start')
  } finally {
    showing = false
  }
}

/** The dialog also passes a stroke width, which this filled mark can't take. */
function InstagramDialogIcon({ size }: { size?: number }) {
  return <InstagramIcon size={size} />
}
