import 'server-only'
import { parseResendDate } from './email-campaign-options'
import { env } from './env'

/** Raw HTTP to Resend (https://resend.com/docs/api-reference). The key travels in a header only. */

const BASE_URL = 'https://api.resend.com'
const REQUEST_TIMEOUT_MS = 20_000
const IMPORT_WAIT_MS = 40_000
const DEFAULT_FROM = 'Carousely <halo@carousely.ai.id>'

export class ResendApiError extends Error {
  override name = 'ResendApiError'

  constructor(
    message: string,
    /** 0 when Resend could not be reached. */
    readonly status: number,
  ) {
    super(message)
  }
}

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null

async function request(path: string, init: { method?: string; json?: unknown; form?: FormData } = {}): Promise<Json> {
  const headers: Record<string, string> = { Authorization: `Bearer ${env('RESEND_API_KEY')}` }
  if (init.json !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${BASE_URL}${path}`, {
    method: init.method ?? (init.json !== undefined || init.form ? 'POST' : 'GET'),
    headers,
    body: init.form ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  }).catch((error: unknown) => {
    throw new ResendApiError(`Resend tidak bisa dihubungi (${error instanceof Error ? error.name : 'unknown'})`, 0)
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok || !isObject(body)) {
    const message = isObject(body) && typeof body.message === 'string' ? body.message : `HTTP ${response.status}`
    throw new ResendApiError(message, response.status)
  }
  return body
}

const idOf = (body: Json): string => {
  if (typeof body.id !== 'string' || !body.id) throw new ResendApiError('Respons Resend tanpa id', 200)
  return body.id
}

/** Sender of every email; EMAIL_FROM must be an address on a domain verified in Resend. */
export const emailFrom = () => process.env.EMAIL_FROM?.trim() || DEFAULT_FROM
const replyTo = () => process.env.EMAIL_REPLY_TO?.trim() || undefined

/** True when the key is set, so the page can say what is missing instead of failing on send. */
export const resendConfigured = () => Boolean(process.env.RESEND_API_KEY?.trim())

/** Name of the one segment campaigns send to. Resend's free plan holds 3 segments, so it is rebuilt per campaign. */
const CAMPAIGN_SEGMENT = 'Carousely kampanye'

/**
 * An empty campaign segment: the previous one goes first. Deleting a segment keeps its contacts and their
 * unsubscribes (checked against the API on 2026-12-21), it only drops who was in it.
 */
export async function freshCampaignSegment(): Promise<string> {
  const body = await request('/segments?limit=100')
  const old = (Array.isArray(body.data) ? body.data.filter(isObject) : []).filter((segment) => segment.name === CAMPAIGN_SEGMENT)
  for (const segment of old) await request(`/segments/${encodeURIComponent(String(segment.id))}`, { method: 'DELETE' })
  return idOf(await request('/segments', { json: { name: CAMPAIGN_SEGMENT } }))
}

/**
 * Adds the CSV's contacts to a segment and waits for Resend to finish. `upsert` keeps a contact's unsubscribe,
 * so someone who unsubscribed from an earlier campaign stays out of this one.
 */
export async function importContacts(csv: string, segmentId: string): Promise<{ imported: number; failed: number }> {
  const form = new FormData()
  form.append('file', new Blob([csv], { type: 'text/csv' }), 'contacts.csv')
  form.append('column_map', JSON.stringify({ email: 'email', first_name: 'first_name' }))
  form.append('on_conflict', 'upsert')
  form.append('segments', JSON.stringify([{ id: segmentId }]))
  const importId = idOf(await request('/contacts/imports', { form }))

  const deadline = Date.now() + IMPORT_WAIT_MS
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const job = await request(`/contacts/imports/${encodeURIComponent(importId)}`)
    if (job.status === 'failed') throw new ResendApiError('Impor kontak di Resend gagal', 200)
    if (job.status === 'completed') {
      const counts = isObject(job.counts) ? job.counts : {}
      const count = (key: string) => (typeof counts[key] === 'number' ? counts[key] : 0)
      return { imported: count('created') + count('updated') + count('skipped'), failed: count('failed') }
    }
  }
  throw new ResendApiError('Impor kontak di Resend belum selesai', 200)
}

/** Sends one Broadcast to every subscribed contact of the segment now. */
export async function sendBroadcast(input: { segmentId: string; name: string; subject: string; html: string }): Promise<string> {
  return idOf(
    await request('/broadcasts', {
      json: {
        segment_id: input.segmentId,
        from: emailFrom(),
        reply_to: replyTo(),
        subject: input.subject,
        html: input.html,
        name: input.name.slice(0, 100),
        send: true,
      },
    }),
  )
}

/** One transactional email, for the admin's test send. */
export async function sendEmail(input: { to: string; subject: string; html: string }): Promise<string> {
  return idOf(await request('/emails', { json: { from: emailFrom(), reply_to: replyTo(), to: [input.to], subject: input.subject, html: input.html } }))
}

export interface BroadcastSummary {
  id: string
  name: string
  status: string
  createdAt: Date | null
  sentAt: Date | null
}


export async function listBroadcasts(limit = 20): Promise<BroadcastSummary[]> {
  const body = await request(`/broadcasts?limit=${limit}`)
  const rows = Array.isArray(body.data) ? body.data.filter(isObject) : []
  return rows.map((row) => ({
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    status: String(row.status ?? ''),
    createdAt: parseResendDate(row.created_at),
    sentAt: parseResendDate(row.sent_at),
  }))
}
