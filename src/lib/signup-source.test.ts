import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordSignupSource, registrationEventId } from './signup-source'

const inserted = vi.hoisted(() => ({ rows: [{ user_id: 'x' }] as unknown[] }))
const select = vi.hoisted(() => vi.fn(async () => ({ data: inserted.rows, error: null })))
const upsert = vi.hoisted(() => vi.fn<(row: unknown, options: unknown) => { select: typeof select }>(() => ({ select })))
const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }))
const set = vi.hoisted(() => vi.fn())
const visitor = vi.hoisted(() => ({ value: null as null | { em: string } }))
const sendMetaEvent = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('./supabase', () => ({ db: () => ({ from: () => ({ upsert }) }), unwrap: (result: { data: unknown }) => result.data }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (cookie.value ? { value: cookie.value } : undefined), set }) }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => task() }))
vi.mock('./meta-visitor', () => ({ consentedVisitor: async () => visitor.value }))
vi.mock('./meta-capi', () => ({ sendMetaEvent }))

const NOW = Date.parse('2026-12-12T10:00:00Z')
const NEW_USER = { id: 'user-1', email: 'a@b.id', created_at: '2026-12-12T09:59:00Z' }

beforeEach(() => {
  upsert.mockClear(); select.mockClear(); set.mockClear(); sendMetaEvent.mockClear()
  inserted.rows = [{ user_id: 'user-1' }]
  visitor.value = null
  cookie.value = JSON.stringify({ s: 'blog-cara-carousel', p: '/blog/cara-carousel', r: 'www.google.com', us: 'facebook', um: 'paid_social', uc: 'promo', ux: 'video-1' })
})

describe('recordSignupSource', () => {
  it('saves the visitor\'s source and UTM tags once for a new account', async () => {
    await recordSignupSource(NEW_USER, NOW)
    expect(upsert).toHaveBeenCalledExactlyOnceWith(
      {
        user_id: 'user-1', source: 'blog-cara-carousel', landing_path: '/blog/cara-carousel', referrer_host: 'www.google.com',
        utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'promo', utm_content: 'video-1',
      },
      { onConflict: 'user_id', ignoreDuplicates: true },
    )
  })

  it('reports the registration to Meta only with consent, and only on the first save', async () => {
    await recordSignupSource(NEW_USER, NOW)
    expect(sendMetaEvent).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()

    visitor.value = { em: 'hash' }
    await recordSignupSource(NEW_USER, NOW)
    const eventId = registrationEventId('user-1')
    expect(eventId).toMatch(/^reg_[0-9a-f]{32}$/)
    expect(sendMetaEvent).toHaveBeenCalledExactlyOnceWith({ name: 'CompleteRegistration', eventId, visitor: { em: 'hash' } })
    expect(set).toHaveBeenCalledWith('cr_px', `CompleteRegistration.${eventId}`, expect.objectContaining({ maxAge: 3600, path: '/' }))

    // The row already existed (a second callback for the same account): nothing is sent again.
    sendMetaEvent.mockClear()
    inserted.rows = []
    await recordSignupSource(NEW_USER, NOW)
    expect(sendMetaEvent).not.toHaveBeenCalled()
  })

  it('skips an old account signing in with Google again, and a missing user', async () => {
    visitor.value = { em: 'hash' }
    await recordSignupSource({ id: 'user-1', created_at: '2026-11-01T00:00:00Z' }, NOW)
    await recordSignupSource(null, NOW)
    expect(upsert).not.toHaveBeenCalled()
    expect(sendMetaEvent).not.toHaveBeenCalled()
  })

  it('still records a direct sign-up without the cookie, and never throws', async () => {
    cookie.value = undefined
    select.mockRejectedValueOnce(new Error('down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(recordSignupSource({ id: 'user-2', created_at: '2026-12-12T10:00:00Z' }, NOW)).resolves.toBeUndefined()
    expect(upsert).toHaveBeenCalledWith(
      { user_id: 'user-2', source: '', landing_path: '', referrer_host: '', utm_source: '', utm_medium: '', utm_campaign: '', utm_content: '' },
      expect.anything(),
    )
  })
})
