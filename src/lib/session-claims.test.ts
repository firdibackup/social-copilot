import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionClaims } from './session-claims'

/** A client whose session holds `token`; `check` stands for the auth server. */
const client = (token: string | null, check: (token: string) => Promise<unknown>) =>
  ({ auth: { getSession: async () => ({ data: { session: token && { access_token: token } } }), getClaims: check } }) as never
const accepted = (sub: string) => vi.fn(async () => ({ data: { claims: { sub } }, error: null }))

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('sessionClaims', () => {
  it('asks the auth server once for requests arriving together, and again after a minute', async () => {
    const check = accepted('u')
    const all = await Promise.all(Array.from({ length: 20 }, () => sessionClaims(client('token-a', check))))
    expect(all.every((claims) => claims?.sub === 'u')).toBe(true)
    expect(check).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60_001)
    await sessionClaims(client('token-a', check))
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('never answers one token with what another one proved', async () => {
    await sessionClaims(client('token-b', accepted('u')))
    const refused = vi.fn(async () => ({ data: null, error: { message: 'bad jwt' } }))
    expect(await sessionClaims(client('token-b-forged', refused))).toBeNull()
    expect(refused).toHaveBeenCalledWith('token-b-forged')
    expect(await sessionClaims(client(null, refused))).toBeNull()
  })

  it('does not remember a refusal or a check that failed', async () => {
    const flaky = vi.fn()
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValueOnce({ data: null, error: { message: 'timeout' } })
      .mockResolvedValue({ data: { claims: { sub: 'u' } }, error: null })
    await expect(sessionClaims(client('token-c', flaky))).rejects.toThrow('fetch failed')
    expect(await sessionClaims(client('token-c', flaky))).toBeNull()
    expect((await sessionClaims(client('token-c', flaky)))?.sub).toBe('u')
  })
})
