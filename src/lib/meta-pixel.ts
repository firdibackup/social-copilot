/**
 * Meta Pixel rules shared by the browser and the server. The Pixel runs by default (owner, 2026-12-23: no banner);
 * "Pengaturan cookie" in the footer lets a visitor turn it off, which writes CONSENT_COOKIE = 'n' ('y' turns it back
 * on). Off means nothing is sent to Meta, from the browser or the server. The browser sends PageView
 * only on public pages; conversions (CompleteRegistration, InitiateCheckout, Purchase) may fire on app pages, with
 * the same event_id as their Conversions API copy so Meta counts each once.
 */
import { INDEXABLE_PATHS } from './site'

export const CONSENT_COOKIE = 'cr_consent'
export const CONSENT_MAX_AGE = 180 * 24 * 60 * 60
/** A conversion the server saw for the browser to send too, e.g. `CompleteRegistration.reg_ab12`; read once. */
export const PIXEL_EVENT_COOKIE = 'cr_px'
export const PIXEL_EVENT_MAX_AGE = 60 * 60

export type Consent = 'y' | 'n'

export const parseConsent = (value: string | undefined | null): Consent | null => (value === 'y' || value === 'n' ? value : null)

/** On unless the visitor turned it off; no answer counts as on. */
export const trackingAllowed = (consent: Consent | null): boolean => consent !== 'n'

/** The pixel id, or '' when tracking is off for this deployment (left empty on staging and previews by default). */
export const pixelId = () => (process.env.NEXT_PUBLIC_META_PIXEL_ID ?? '').trim()

const PUBLIC_PAGES = new Set<string>([...INDEXABLE_PATHS, '/masuk', '/daftar'])

/** Public pages, where the banner shows and PageView is sent. Never the app, /admin, auth or API. */
export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGES.has(pathname) || pathname.startsWith('/panduan/') || pathname.startsWith('/blog/')
}

const PIXEL_EVENTS = ['CompleteRegistration'] as const
const EVENT_ID = /^[a-z]+_[a-z0-9-]{8,64}$/

export const serializePixelEvent = (name: (typeof PIXEL_EVENTS)[number], eventId: string) => `${name}.${eventId}`

/** The cookie's event read back, or null when it isn't one of ours. */
export function parsePixelEvent(value: string | undefined | null): { name: (typeof PIXEL_EVENTS)[number]; eventId: string } | null {
  const [name, eventId = ''] = (value ?? '').split('.')
  const known = PIXEL_EVENTS.find((event) => event === name)
  return known && EVENT_ID.test(eventId) ? { name: known, eventId } : null
}

export const purchaseEventId = (paymentId: string) => `purchase_${paymentId}`
