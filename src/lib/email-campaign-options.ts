/** Pure rules of Admin › Email: who gets a campaign, what a valid campaign is, and the HTML Resend receives. */

export const AUDIENCES = ['all', 'active', 'never', 'expired'] as const
export type Audience = (typeof AUDIENCES)[number]

export const MAX_SUBJECT = 150
/** Gmail clips a message above about 102 KB; well past that is a paste mistake. */
export const MAX_HTML = 200_000
/** Resend's free Marketing plan sends Broadcasts to up to 1,000 contacts. */
export const FREE_CONTACTS = 1000

/** Resend swaps these for each contact when it sends a Broadcast. */
export const UNSUBSCRIBE_TAG = '{{{RESEND_UNSUBSCRIBE_URL}}}'
const CONTACT_TAG = /\{\{\{\s*contact\.([a-z_]+)\s*(?:\|([^}]*))?\}\}\}/g

export interface CampaignInput {
  audience: Audience
  subject: string
  html: string
}

export interface Recipient {
  email: string
  firstName: string
}

/** The fields of a user the audience rules read. */
export interface RecipientSource {
  email: string
  name?: string | null
  bannedUntil: Date | null
  /** End of the last paid period, past or future; null when the user never paid. */
  activeUntil: Date | null
}

const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/

export function audienceOf(user: Pick<RecipientSource, 'activeUntil'>, now: Date): Exclude<Audience, 'all'> {
  if (!user.activeUntil) return 'never'
  return user.activeUntil > now ? 'active' : 'expired'
}

/** Users in `audience` that can get mail: a valid address, not blocked, each address once. */
export function pickRecipients(users: RecipientSource[], audience: Audience, now: Date): Recipient[] {
  const seen = new Set<string>()
  const recipients: Recipient[] = []
  for (const user of users) {
    const email = user.email.trim().toLowerCase()
    if (!EMAIL.test(email) || seen.has(email) || user.bannedUntil) continue
    if (audience !== 'all' && audienceOf(user, now) !== audience) continue
    seen.add(email)
    recipients.push({ email, firstName: user.name?.trim().split(/\s+/)[0] ?? '' })
  }
  return recipients
}

/** How many users each audience reaches, for the picker. */
export function audienceCounts(users: RecipientSource[], now: Date): Record<Audience, number> {
  return Object.fromEntries(AUDIENCES.map((audience) => [audience, pickRecipients(users, audience, now).length])) as Record<Audience, number>
}

export type ParsedCampaign = { value: CampaignInput } | { error: 'audience' | 'subject' | 'subjectLong' | 'html' | 'htmlLong' }

export function parseCampaign(fields: { audience?: unknown; subject?: unknown; html?: unknown }): ParsedCampaign {
  const audience = String(fields.audience ?? '') as Audience
  if (!AUDIENCES.includes(audience)) return { error: 'audience' }
  const subject = String(fields.subject ?? '').replace(/\s+/g, ' ').trim()
  if (!subject) return { error: 'subject' }
  if (subject.length > MAX_SUBJECT) return { error: 'subjectLong' }
  const html = String(fields.html ?? '').trim()
  if (!html) return { error: 'html' }
  if (html.length > MAX_HTML) return { error: 'htmlLong' }
  return { value: { audience, subject, html } }
}

/** Every marketing email carries an unsubscribe link: a footer is added when the HTML has none. */
export function withUnsubscribe(html: string, label: string): string {
  if (html.includes(UNSUBSCRIBE_TAG)) return html
  const footer = `<p style="margin:24px 0 0;text-align:center;font:12px/1.5 Arial,sans-serif;color:#8a8a99"><a href="${UNSUBSCRIBE_TAG}" style="color:#8a8a99">${label}</a></p>`
  const end = html.search(/<\/body>/i)
  return end === -1 ? html + footer : html.slice(0, end) + footer + html.slice(end)
}

/** The HTML as one person sees it, for the preview and the test email: tags filled with their fallbacks. */
export function previewHtml(html: string, firstName = ''): string {
  return html
    .replaceAll(UNSUBSCRIBE_TAG, '#')
    .replace(CONTACT_TAG, (_tag, key: string, fallback: string | undefined) => (key === 'first_name' && firstName) || (fallback ?? ''))
}

/** Text width of the templates' card (560 px less 32 px padding each side). */
export const IMAGE_WIDTH = 496

const attr = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

/**
 * An uploaded image as email HTML: a fixed `width` for Outlook, fluid below it for phones, and a link only when it is
 * http(s), so a pasted `javascript:` never ends up in the email.
 */
export function emailImageHtml({ url, alt, href }: { url: string; alt: string; href?: string }): string {
  const image = `<img src="${attr(url)}" alt="${attr(alt.trim())}" width="${IMAGE_WIDTH}" style="display:block;width:100%;max-width:${IMAGE_WIDTH}px;height:auto;border:0;border-radius:12px">`
  const link = href?.trim() ?? ''
  const body = /^https?:\/\/\S+$/i.test(link) ? `<a href="${attr(link)}" target="_blank">${image}</a>` : image
  return `<p style="margin:0 0 16px">${body}</p>`
}

/**
 * Puts `block` on its own line at `cursor`, or, when the admin hasn't placed the cursor, after the greeting (the first
 * paragraph), else before </body>, else at the end. Returns the new HTML and where the cursor goes after it.
 */
export function insertBlock(html: string, block: string, cursor: number | null): { html: string; cursor: number } {
  let at = cursor
  if (at === null) {
    const greeting = html.search(/<\/p>/i)
    const body = html.search(/<\/body>/i)
    at = greeting !== -1 ? greeting + 4 : body !== -1 ? body : html.length
  }
  at = Math.max(0, Math.min(at, html.length))
  const text = `\n${block}\n`
  return { html: html.slice(0, at) + text + html.slice(at), cursor: at + text.length }
}

const csvCell =(value: string) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)

/** The contact import file Resend reads: one row per recipient. */
export function recipientsCsv(recipients: Recipient[]): string {
  return ['email,first_name', ...recipients.map((recipient) => `${csvCell(recipient.email)},${csvCell(recipient.firstName)}`)].join('\n')
}

/** Resend writes timestamps as Postgres does ("2026-11-01 15:13:31.723+00"), which `new Date` refuses. */
export function parseResendDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) return null
  const date = new Date(value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'))
  return Number.isNaN(date.getTime()) ? null : date
}

/** A Broadcast Resend still delivers. The campaign segment is rebuilt per campaign, so none may be running then. */
/** Resend refuses a Broadcast whose `name` is longer than this (2026-12-22). */
export const MAX_BROADCAST_NAME = 70

/** "<subject> · <audience>", the subject shortened with … so the audience always fits within Resend's limit. */
export function broadcastName(subject: string, audience: string): string {
  const tail = ` · ${audience}`
  const full = `${subject}${tail}`
  if (full.length <= MAX_BROADCAST_NAME) return full
  let head = ''
  for (const char of subject.trim()) {
    if ((head + char).length + 1 + tail.length > MAX_BROADCAST_NAME) break
    head += char
  }
  return `${head.trimEnd()}…${tail}`
}

export const isBroadcastBusy = (status: string) => ['queued', 'scheduled', 'sending'].includes(status)
