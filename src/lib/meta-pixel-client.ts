/**
 * The browser side of the Meta Pixel (rules in meta-pixel.ts). fbevents.js is injected unless the visitor turned it off, with
 * automatic collection off (autoConfig false, no history-change PageViews): every event is sent here on purpose.
 */
import { CONSENT_COOKIE, CONSENT_MAX_AGE, PIXEL_EVENT_COOKIE, parseConsent, pixelId, trackingAllowed, type Consent } from './meta-pixel'

type Fbq = ((...args: unknown[]) => void) & { queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown; callMethod?: (...args: unknown[]) => void; disablePushState?: boolean; allowDuplicatePageViews?: boolean }
declare global {
  interface Window { fbq?: Fbq; _fbq?: Fbq }
}

/** Fired on window when the visitor answers the banner, and to reopen it ("Pengaturan cookie"). */
export const CONSENT_EVENT = 'cr-consent'
export const OPEN_CONSENT_EVENT = 'cr-consent-open'

const readCookie = (name: string) => document.cookie.split('; ').find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) ?? null

export const readConsent = (): Consent | null => parseConsent(readCookie(CONSENT_COOKIE))

const expireCookie = (name: string) => {
  // _fbp/_fbc are set by fbevents.js on the parent domain (.carousely.ai.id), so clear both forms.
  document.cookie = `${name}=; Max-Age=0; path=/`
  document.cookie = `${name}=; Max-Age=0; path=/; domain=.${location.hostname.replace(/^www\./, '')}`
}

export function saveConsent(consent: Consent) {
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${CONSENT_COOKIE}=${consent}; Max-Age=${CONSENT_MAX_AGE}; path=/; SameSite=Lax${secure}`
  if (consent === 'n') {
    window.fbq?.('consent', 'revoke')
    for (const name of ['_fbp', '_fbc', PIXEL_EVENT_COOKIE]) expireCookie(name)
  } else {
    window.fbq?.('consent', 'grant')
  }
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: consent }))
}

/** Reads and clears the conversion the server left for the browser (a new account's CompleteRegistration). */
export function takePixelEventCookie(): string | null {
  const value = readCookie(PIXEL_EVENT_COOKIE)
  if (value !== null) expireCookie(PIXEL_EVENT_COOKIE)
  return value ? decodeURIComponent(value) : null
}

/** Injects fbevents.js once. False, and nothing loaded, without a pixel id or when the visitor turned it off. */
function ensurePixel(): boolean {
  const id = pixelId()
  if (!id || !trackingAllowed(readConsent())) return false
  if (window.fbq) return true
  const fbq: Fbq = function (...args: unknown[]) {
    if (fbq.callMethod) fbq.callMethod(...args)
    else fbq.queue!.push(args)
  }
  fbq.push = fbq
  fbq.loaded = true
  fbq.version = '2.0'
  fbq.queue = []
  fbq.disablePushState = true
  // fbevents.js drops every PageView after the first of a page load unless this is set; the component already
  // sends one per public route change.
  fbq.allowDuplicatePageViews = true
  window.fbq = fbq
  window._fbq = fbq
  const script = document.createElement('script')
  script.async = true
  script.src = 'https://connect.facebook.net/en_US/fbevents.js'
  document.head.appendChild(script)
  fbq('set', 'autoConfig', false, id)
  fbq('init', id)
  return true
}

/** Sends one standard event, with an event_id when the server sends the same one. Nothing once turned off. */
export function trackPixel(name: string, params?: Record<string, unknown>, eventId?: string): boolean {
  if (!ensurePixel()) return false
  window.fbq!('track', name, params ?? {}, eventId ? { eventID: eventId } : undefined)
  return true
}

/** For an event right before leaving the site (InitiateCheckout before Mayar): gives the request a moment to go. */
export function trackPixelBeforeLeaving(name: string, params?: Record<string, unknown>): Promise<void> {
  if (!trackPixel(name, params)) return Promise.resolve()
  return new Promise((resolve) => setTimeout(resolve, 600))
}
