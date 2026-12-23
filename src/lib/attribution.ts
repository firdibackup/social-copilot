/**
 * Where a visitor came from, kept in a first-party cookie for 30 days and saved with the account when they sign up
 * (blog SPEC §11): the `ref` of the link they followed (e.g. `blog-<slug>` from a post's button), the first page they
 * landed on, the host of the site that sent them, and the campaign's UTM tags (utm_source, utm_medium, utm_campaign,
 * utm_content). No personal data. The proxy writes it; sign-up reads it.
 */
export const ATTRIBUTION_COOKIE = 'cr_src'
export const ATTRIBUTION_MAX_AGE = 30 * 24 * 60 * 60

export interface Attribution {
  source: string
  landingPath: string
  referrerHost: string
  utmSource: string
  utmMedium: string
  utmCampaign: string
  utmContent: string
}

export type Utm = Pick<Attribution, 'utmSource' | 'utmMedium' | 'utmCampaign' | 'utmContent'>
const UTM_KEYS = { utmSource: 'utm_source', utmMedium: 'utm_medium', utmCampaign: 'utm_campaign', utmContent: 'utm_content' } as const
const NO_UTM: Utm = { utmSource: '', utmMedium: '', utmCampaign: '', utmContent: '' }

const SOURCE = /^[a-z0-9][a-z0-9-]{0,79}$/
const HOST = /^[a-z0-9.-]{1,120}$/
/** Ad tools fill UTM tags with campaign names: letters, digits, spaces and plain punctuation, at most 100. */
const UTM = /^[\p{L}\p{N} ._+|:\-]{1,100}$/u

const clean = (value: unknown, pattern: RegExp) => (typeof value === 'string' && pattern.test(value) ? value : '')
const cleanPath = (value: unknown) => (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value.slice(0, 200) : '')

/** The cookie's value read back, or null when missing or not ours. */
export function parseAttribution(value: string | undefined): Attribution | null {
  if (!value) return null
  try {
    const data = JSON.parse(value) as Record<string, unknown>
    return {
      source: clean(data.s, SOURCE), landingPath: cleanPath(data.p), referrerHost: clean(data.r, HOST),
      utmSource: clean(data.us, UTM), utmMedium: clean(data.um, UTM), utmCampaign: clean(data.uc, UTM), utmContent: clean(data.ux, UTM),
    }
  } catch {
    return null
  }
}

/** Empty UTM tags are left out, so a visit without a campaign keeps the cookie as small as before. */
export const serializeAttribution = (value: Attribution) => JSON.stringify({
  s: value.source, p: value.landingPath, r: value.referrerHost,
  ...(value.utmSource && { us: value.utmSource }), ...(value.utmMedium && { um: value.utmMedium }),
  ...(value.utmCampaign && { uc: value.utmCampaign }), ...(value.utmContent && { ux: value.utmContent }),
})

/** The UTM tags of a link, trimmed; all empty when it has none. */
export function readUtm(params: { get(name: string): string | null }): Utm {
  const utm = { ...NO_UTM }
  for (const [key, name] of Object.entries(UTM_KEYS) as [keyof Utm, string][]) utm[key] = clean(params.get(name)?.trim().slice(0, 100), UTM)
  return utm
}

const hasUtm = (utm: Utm) => Object.values(utm).some(Boolean)
const sameUtm = (a: Utm, b: Utm) => (Object.keys(UTM_KEYS) as (keyof Utm)[]).every((key) => a[key] === b[key])

/**
 * The cookie after this page view, or null to leave it. The first view sets everything; a later link with a `ref`
 * replaces the source (the button that brought them to sign up counts) and a later link with UTM tags replaces all
 * four (the last campaign counts), keeping the first landing page.
 */
export function nextAttribution(current: Attribution | null, visit: { ref: string | null; pathname: string; referer: string | null; host: string; utm?: Utm }): Attribution | null {
  const source = clean(visit.ref?.toLowerCase(), SOURCE)
  const utm = visit.utm ?? NO_UTM
  if (current) {
    const newSource = source && source !== current.source
    const newUtm = hasUtm(utm) && !sameUtm(utm, current)
    return newSource || newUtm ? { ...current, ...(newSource && { source }), ...(newUtm && utm) } : null
  }
  let referrerHost = ''
  try {
    const host = visit.referer ? new URL(visit.referer).hostname.toLowerCase() : ''
    if (host !== visit.host.toLowerCase() && !host.endsWith(`.${visit.host.toLowerCase()}`)) referrerHost = clean(host, HOST)
  } catch {
    // An unreadable Referer counts as none.
  }
  return { source, landingPath: cleanPath(visit.pathname), referrerHost, ...utm }
}
