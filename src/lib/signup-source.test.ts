import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordSignupSource } from './signup-source'

const upsert = vi.hoisted(() => vi.fn(async () => ({ data: null, error: null })))
const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }))
vi.mock('./supabase', () => ({ db: () => ({ from: () => ({ upsert }) }), unwrap: (result: { data: unknown }) => result.data }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (cookie.value ? { value: cookie.value } : undefined) }) }))

const NOW = Date.parse('2026-12-12T10:00:00Z')

beforeEach(() => {
  upsert.mockClear()
  cookie.value = JSON.stringify({ s: 'blog-cara-carousel', p: '/blog/cara-carousel', r: 'www.google.com' })
})

describe('recordSignupSource', () => {
  it('saves the visitor\'s source once for a new account', async () => {
    await recordSignupSource({ id: 'user-1', created_at: '2026-12-12T09:59:00Z' }, NOW)
    expect(upsert).toHaveBeenCalledExactlyOnceWith(
      { user_id: 'user-1', source: 'blog-cara-carousel', landing_path: '/blog/cara-carousel', referrer_host: 'www.google.com' },
      { onConflict: 'user_id', ignoreDuplicates: true },
    )
  })

  it('skips an old account signing in with Google again, and a missing user', async () => {
    await recordSignupSource({ id: 'user-1', created_at: '2026-11-01T00:00:00Z' }, NOW)
    await recordSignupSource(null, NOW)
    expect(upsert).not.toHaveBeenCalled()
  })

  it('still records a direct sign-up without the cookie, and never throws', async () => {
    cookie.value = undefined
    upsert.mockRejectedValueOnce(new Error('down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(recordSignupSource({ id: 'user-2', created_at: '2026-12-12T10:00:00Z' }, NOW)).resolves.toBeUndefined()
    expect(upsert).toHaveBeenCalledWith({ user_id: 'user-2', source: '', landing_path: '', referrer_host: '' }, expect.anything())
  })
})
