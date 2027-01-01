'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { reportablePurchaseAction } from '@/app/(app)/(halaman)/pengaturan/billing-actions'
import { isPublicPage, parsePixelEvent, pixelId, trackingAllowed, type Consent } from '@/lib/meta-pixel'
import { CONSENT_EVENT, OPEN_CONSENT_EVENT, readConsent, saveConsent, takePixelEventCookie, trackPixel } from '@/lib/meta-pixel-client'

const PURCHASE_SENT = 'cr_px_purchase_'

function subscribeConsent(onChange: () => void) {
  window.addEventListener(CONSENT_EVENT, onChange)
  return () => window.removeEventListener(CONSENT_EVENT, onChange)
}

/** Sends a paid order once per browser, after the return from Mayar (`?bayar=selesai&pesanan=<id>`). */
function reportReturnedPurchase(inFlight: Set<string>) {
  const params = new URLSearchParams(window.location.search)
  const order = params.get('pesanan')
  if (params.get('bayar') !== 'selesai' || !order || inFlight.has(order)) return
  try { if (localStorage.getItem(PURCHASE_SENT + order)) return } catch { return }
  inFlight.add(order)
  reportablePurchaseAction(order)
    .then((purchase) => {
      if (purchase && trackPixel('Purchase', { value: purchase.value, currency: 'IDR' }, purchase.eventId)) {
        localStorage.setItem(PURCHASE_SENT + order, '1')
      }
    })
    .catch(() => {})
    .finally(() => inFlight.delete(order))
}

/**
 * The Meta Pixel, mounted once in the root layout. It runs by default with no banner; the panel opens only from
 * "Pengaturan cookie" in the footer, where the visitor can turn it off (then nothing loads or is sent);
 * PageView (and ViewContent on /harga) only on public pages; a new account's CompleteRegistration and a paid
 * order's Purchase fire wherever the visitor lands, with the event_id the server sent to the Conversions API.
 */
export function MetaPixel() {
  const pathname = usePathname()
  // undefined on the server and while hydrating, so both render the same; then the cookie, updated on each answer.
  const consent = useSyncExternalStore<Consent | null | undefined>(subscribeConsent, readConsent, () => undefined)
  const [reopened, setReopened] = useState(false)
  const lastPage = useRef<string | null>(null)
  const purchases = useRef(new Set<string>())
  const enabled = pixelId() !== ''

  useEffect(() => {
    const onOpen = () => setReopened(true)
    window.addEventListener(OPEN_CONSENT_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_CONSENT_EVENT, onOpen)
  }, [])

  useEffect(() => {
    if (!enabled || consent === undefined || !trackingAllowed(consent)) return
    const pending = parsePixelEvent(takePixelEventCookie())
    if (pending) trackPixel(pending.name, {}, pending.eventId)
    reportReturnedPurchase(purchases.current)
    if (isPublicPage(pathname) && lastPage.current !== pathname) {
      lastPage.current = pathname
      trackPixel('PageView')
      if (pathname === '/harga') trackPixel('ViewContent', { content_name: 'Harga', content_category: 'pricing' })
    }
  }, [enabled, consent, pathname])

  if (!enabled || consent === undefined || !reopened) return null
  return <ConsentBanner current={consent} onAnswer={() => setReopened(false)} />
}

function ConsentBanner({ current, onAnswer }: { current: Consent | null; onAnswer: () => void }) {
  const t = useTranslations('common.consent')
  const button = 'min-h-10 flex-1 rounded-lg px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'
  return (
    <section
      role="region"
      aria-label={t('label')}
      className="fixed right-3 bottom-3 left-3 z-[90] rounded-xl border border-hairline bg-paper p-4 text-sm text-ink shadow-lg sm:right-auto sm:left-4 sm:bottom-4 sm:max-w-sm"
    >
      <p className="leading-relaxed text-ink-muted">
        {t('text')}{' '}
        <Link href="/privasi" className="font-medium text-ink underline underline-offset-2 hover:text-primary">{t('policy')}</Link>
      </p>
      <p className="mt-2 text-xs text-ink-soft">{trackingAllowed(current) ? t('nowAllowed') : t('nowDeclined')}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => { saveConsent('n'); onAnswer() }} className={`${button} border border-hairline text-ink hover:bg-bg`}>{t('decline')}</button>
        <button type="button" onClick={() => { saveConsent('y'); onAnswer() }} className={`${button} bg-primary text-white hover:bg-primary-hover`}>{t('allow')}</button>
      </div>
    </section>
  )
}

/** "Pengaturan cookie" in the footer: opens the panel where the visitor turns the Pixel off or on. */
export function ConsentSettingsButton({ className }: { className?: string }) {
  const t = useTranslations('common.consent')
  if (!pixelId()) return null
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN_CONSENT_EVENT))} className={className}>
      {t('settings')}
    </button>
  )
}
