import { describe, expect, it } from 'vitest'
import { signAdminView, verifyAdminView } from './admin-view-token'

describe('temporary admin access', () => {
  const value = { adminId: 'admin', sessionId: 'session', userId: 'target', expiresAt: Date.now() + 60_000 }
  const token = signAdminView(value, 'secret')
  it('accepts only the issuing admin and login session', () => {
    expect(verifyAdminView(token, 'secret', 'admin', 'session')).toEqual(value)
    expect(verifyAdminView(token, 'secret', 'other', 'session')).toBeNull()
    expect(verifyAdminView(token, 'secret', 'admin', 'new-session')).toBeNull()
  })
  it('rejects tampering, expiry and malformed cookies', () => {
    expect(verifyAdminView(token, 'different-secret', 'admin', 'session')).toBeNull()
    expect(verifyAdminView(`${token}.extra`, 'secret', 'admin', 'session')).toBeNull()
    expect(verifyAdminView('garbage', 'secret', 'admin', 'session')).toBeNull()
    expect(verifyAdminView(signAdminView({ ...value, expiresAt: 0 }, 'secret'), 'secret', 'admin', 'session')).toBeNull()
  })
})
