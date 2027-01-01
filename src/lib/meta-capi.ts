import 'server-only'
import { createHash } from 'node:crypto'
import { describeError } from './errors'
import { isNonProductionDeployment } from './site'

/**
 * Meta Conversions API: the server's copy of CompleteRegistration and Purchase, sent unless the visitor turned the
 * Pixel off in "Pengaturan cookie", and with the browser event's event_id, so Meta counts each once. Off without META_CAPI_ACCESS_TOKEN or
 * the pixel id, and off on staging/previews unless META_TEST_EVENT_CODE marks the events as tests. Never throws.
 */
const GRAPH_VERSION = 'v24.0'
const TIMEOUT_MS = 4000

/** What Meta matches a visitor on. `em` is already SHA-256; stored with a payment so the webhook can send it later. */
export interface MetaVisitor {
  em?: string
  fbp?: string
  fbc?: string
  ip?: string
  ua?: string
  url?: string
}

export interface MetaServerEvent {
  name: 'CompleteRegistration' | 'Purchase'
  eventId: string
  visitor: MetaVisitor
  /** Rupiah; Purchase only. */
  value?: number
  time?: Date
}

export const hashEmail = (email: string) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex')

/** A stored visitor read back (a payment's meta_tracking), or null when it isn't one. */
export function parseVisitor(value: unknown): MetaVisitor | null {
  if (!value || typeof value !== 'object') return null
  const data = value as Record<string, unknown>
  const pick = (key: keyof MetaVisitor, max: number) => (typeof data[key] === 'string' && data[key] ? { [key]: (data[key] as string).slice(0, max) } : {})
  return { ...pick('em', 64), ...pick('fbp', 200), ...pick('fbc', 600), ...pick('ip', 64), ...pick('ua', 500), ...pick('url', 500) }
}

/** The request body for one event, or null when the CAPI is off for this deployment. */
export function buildMetaRequest(event: MetaServerEvent, env: Record<string, string | undefined> = process.env, nonProduction = isNonProductionDeployment()) {
  const pixel = (env.NEXT_PUBLIC_META_PIXEL_ID ?? '').trim()
  const token = (env.META_CAPI_ACCESS_TOKEN ?? '').trim()
  const testCode = (env.META_TEST_EVENT_CODE ?? '').trim()
  if (!pixel || !token || (nonProduction && !testCode)) return null
  const { visitor } = event
  const user_data = {
    ...(visitor.em && { em: [visitor.em] }),
    ...(visitor.fbp && { fbp: visitor.fbp }),
    ...(visitor.fbc && { fbc: visitor.fbc }),
    ...(visitor.ip && { client_ip_address: visitor.ip }),
    ...(visitor.ua && { client_user_agent: visitor.ua }),
  }
  return {
    url: `https://graph.facebook.com/${GRAPH_VERSION}/${pixel}/events`,
    body: {
      data: [{
        event_name: event.name,
        event_time: Math.floor((event.time ?? new Date()).getTime() / 1000),
        event_id: event.eventId,
        action_source: 'website',
        ...(visitor.url && { event_source_url: visitor.url }),
        user_data,
        ...(event.name === 'Purchase' && { custom_data: { value: event.value ?? 0, currency: 'IDR' } }),
      }],
      ...(testCode && { test_event_code: testCode }),
      access_token: token,
    },
  }
}

/** Sends one event. Failures are logged without the token or the visitor; sign-up and payment never wait long. */
export async function sendMetaEvent(event: MetaServerEvent): Promise<void> {
  const request = buildMetaRequest(event, process.env, isNonProductionDeployment())
  if (!request) return
  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
    if (!response.ok) console.error(`[meta] ${event.name} ditolak Meta: HTTP ${response.status}`)
  } catch (error) {
    console.error(`[meta] ${event.name} gagal dikirim:`, describeError(error))
  }
}
