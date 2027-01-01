import { describe, expect, it, vi } from 'vitest'
import { buildMetaRequest, hashEmail, parseVisitor, sendMetaEvent } from './meta-capi'

const ENV = { NEXT_PUBLIC_META_PIXEL_ID: '1060173263770444', META_CAPI_ACCESS_TOKEN: 'secret-token' }
const visitor = { em: hashEmail(' Owner@Example.ID '), fbp: 'fb.1.1700000000000.123', ip: '1.2.3.4', ua: 'Mozilla/5.0', url: 'https://carousely.ai.id/langganan' }
const time = new Date('2026-12-23T03:00:00Z')

describe('Meta Conversions API', () => {
  it('hashes the email trimmed and lower-cased', () => {
    expect(visitor.em).toBe(hashEmail('owner@example.id'))
    expect(visitor.em).toMatch(/^[0-9a-f]{64}$/)
  })

  it('is off without a token or pixel, and on previews without a test code', () => {
    const event = { name: 'CompleteRegistration' as const, eventId: 'reg_abc', visitor, time }
    expect(buildMetaRequest(event, { ...ENV, META_CAPI_ACCESS_TOKEN: '' }, false)).toBeNull()
    expect(buildMetaRequest(event, { ...ENV, NEXT_PUBLIC_META_PIXEL_ID: '' }, false)).toBeNull()
    expect(buildMetaRequest(event, ENV, true)).toBeNull()
    expect(buildMetaRequest(event, { ...ENV, META_TEST_EVENT_CODE: 'TEST123' }, true)?.body.test_event_code).toBe('TEST123')
  })

  it('sends a Purchase in rupiah with the browser event id and the visitor\'s match keys', () => {
    const request = buildMetaRequest({ name: 'Purchase', eventId: 'purchase_p1', visitor, value: 149000, time }, ENV, false)
    expect(request?.url).toBe('https://graph.facebook.com/v24.0/1060173263770444/events')
    expect(request?.body).toEqual({
      data: [{
        event_name: 'Purchase', event_time: 1797994800, event_id: 'purchase_p1', action_source: 'website',
        event_source_url: 'https://carousely.ai.id/langganan',
        user_data: { em: [visitor.em], fbp: visitor.fbp, client_ip_address: '1.2.3.4', client_user_agent: 'Mozilla/5.0' },
        custom_data: { value: 149000, currency: 'IDR' },
      }],
      access_token: 'secret-token',
    })
    const registration = buildMetaRequest({ name: 'CompleteRegistration', eventId: 'reg_abc', visitor: {}, time }, ENV, false)
    expect(registration?.body.data[0]).not.toHaveProperty('custom_data')
  })

  it('reads a stored visitor back and ignores anything else', () => {
    expect(parseVisitor(null)).toBeNull()
    expect(parseVisitor('x')).toBeNull()
    expect(parseVisitor({ em: 'h', fbp: 5, extra: 'x', ua: '' })).toEqual({ em: 'h' })
  })

  it('never throws when Meta is down, and never logs the token', async () => {
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', ENV.NEXT_PUBLIC_META_PIXEL_ID)
    vi.stubEnv('META_CAPI_ACCESS_TOKEN', ENV.META_CAPI_ACCESS_TOKEN)
    vi.stubEnv('VERCEL_ENV', 'production')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('network down')).mockResolvedValueOnce(new Response('{}', { status: 400 }))
    await expect(sendMetaEvent({ name: 'CompleteRegistration', eventId: 'reg_abc', visitor })).resolves.toBeUndefined()
    await expect(sendMetaEvent({ name: 'CompleteRegistration', eventId: 'reg_abc', visitor })).resolves.toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(error.mock.calls)).not.toContain('secret-token')
    vi.unstubAllEnvs()
    fetch.mockRestore()
  })
})
