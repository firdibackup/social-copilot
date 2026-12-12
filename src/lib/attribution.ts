/**
 * Where a visitor came from, kept in a first-party cookie for 30 days and saved with the account when they sign up
 * (blog SPEC §11): the `ref` of the link they followed (e.g. `blog-<slug>` from a post's button), the first page they
 * landed on, and the host of the site that sent them. No personal data. The proxy writes it; sign-up reads it.
 */
export const ATTRIBUTION_COOKIE = 'cr_src'
export const ATTRIBUTION_MAX_AGE = 30 * 24 * 60 * 60

export interface Attribution {
  source: string
  landingPath: string
  referrerHost: string
}

const SOURCE = /^[a-z0-9][a-z0-9-]{0,79}$/
const HOST = /^[a-z0-9.-]{1,120}$/

const clean = (value: unknown, pattern: RegExp) => (typeof value === 'string' && pattern.test(value) ? value : '')
const cleanPath = (value: unknown) => (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value.slice(0, 200) : '')

/** The cookie's value read back, or null when missing or not ours. */
export function parseAttribution(value: string | undefined): Attribution | null {
  if (!value) return null
  try {
    const data = JSON.parse(value) as Record<string, unknown>
    return { source: clean(data.s, SOURCE), landingPath: cleanPath(data.p), referrerHost: clean(data.r, HOST) }
  } catch {
    return null
  }
}

export const serializeAttribution = (value: Attribution) => JSON.stringify({ s: value.source, p: value.landingPath, r: value.referrerHost })

/**
 * The cookie after this page view, or null to leave it. The first view sets all three; a later link with a `ref`
 * replaces the source (the button that brought them to sign up counts), keeping the first landing page.
 */
export function nextAttribution(current: Attribution | null, visit: { ref: string | null; pathname: string; referer: string | null; host: string }): Attribution | null {
  const source = clean(visit.ref?.toLowerCase(), SOURCE)
  if (current) return source && source !== current.source ? { ...current, source } : null
  let referrerHost = ''
  try {
    const host = visit.referer ? new URL(visit.referer).hostname.toLowerCase() : ''
    if (host !== visit.host.toLowerCase() && !host.endsWith(`.${visit.host.toLowerCase()}`)) referrerHost = clean(host, HOST)
  } catch {
    // An unreadable Referer counts as none.
  }
  return { source, landingPath: cleanPath(visit.pathname), referrerHost }
}
