import { describe, expect, it } from 'vitest'
import { loginWaitMs, nextLogin, parseLoginForm, remoteLink, type LoginState } from './gemini-login-options'

const NOW = Date.parse('2026-12-25T15:00:00Z')
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
const saved: LoginState = { hasEmail: true, hasPassword: true, status: 'diam', requested: null, failures: 0, startedAt: null, finishedAt: null }

describe('nextLogin', () => {
  it('signs in once the account is signed out on two checks in a row', () => {
    expect(nextLogin(saved, 1, false, NOW)).toBeNull()
    expect(nextLogin(saved, 2, false, NOW)).toBe('otomatis')
  })

  it('never signs in a second time beside one that runs, or without a saved password', () => {
    expect(nextLogin(saved, 2, true, NOW)).toBeNull()
    expect(nextLogin({ ...saved, hasPassword: false }, 2, false, NOW)).toBeNull()
    expect(nextLogin(null, 2, false, NOW)).toBeNull()
  })

  it('starts what the admin asked for at once, even while signed in', () => {
    expect(nextLogin({ ...saved, requested: 'bantuan', hasPassword: false }, 0, false, NOW)).toBe('bantuan')
    expect(nextLogin({ ...saved, requested: 'otomatis', status: 'perlu_bantuan', finishedAt: minutesAgo(1) }, 0, false, NOW)).toBe('otomatis')
  })

  it('waits longer after each failure in a row, and longest when Google wants a person', () => {
    expect(nextLogin({ ...saved, status: 'berhasil', finishedAt: minutesAgo(10) }, 2, false, NOW)).toBeNull()
    expect(nextLogin({ ...saved, status: 'berhasil', finishedAt: minutesAgo(16) }, 2, false, NOW)).toBe('otomatis')
    expect(nextLogin({ ...saved, status: 'gagal', failures: 3, finishedAt: minutesAgo(50) }, 2, false, NOW)).toBeNull()
    expect(nextLogin({ ...saved, status: 'gagal', failures: 3, finishedAt: minutesAgo(61) }, 2, false, NOW)).toBe('otomatis')
    expect(loginWaitMs({ status: 'gagal', failures: 20 })).toBe(6 * 3_600_000)
    expect(nextLogin({ ...saved, status: 'perlu_bantuan', failures: 1, finishedAt: minutesAgo(300) }, 2, false, NOW)).toBeNull()
  })
})

describe('parseLoginForm', () => {
  it('keeps the saved password and key when their fields are blank', () => {
    expect(parseLoginForm({ email: ' Akun.Gambar@Gmail.com ', password: '', totp: '' }, true)).toEqual({
      form: { email: 'akun.gambar@gmail.com', password: null, totp: null },
    })
  })

  it('reads an authenticator key with spaces and refuses one that is not base32', () => {
    expect(parseLoginForm({ email: 'a@b.co', password: 'rahasia', totp: 'abcd efgh ijkl mnop' }, false)).toEqual({
      form: { email: 'a@b.co', password: 'rahasia', totp: 'ABCDEFGHIJKLMNOP' },
    })
    expect(parseLoginForm({ email: 'a@b.co', password: 'rahasia', totp: '123456' }, false)).toEqual({ error: 'totp' })
    expect(parseLoginForm({ email: 'a@b.co', password: '', clearTotp: 'on' }, true)).toEqual({ form: { email: 'a@b.co', password: null, totp: '' } })
  })

  it('needs an email, and a password the first time', () => {
    expect(parseLoginForm({ email: 'bukan-email', password: 'x' }, false)).toEqual({ error: 'email' })
    expect(parseLoginForm({ email: 'a@b.co', password: '' }, false)).toEqual({ error: 'password' })
  })
})

describe('remoteLink', () => {
  it('puts the websocket path and the password in the fragment only', () => {
    expect(remoteLink('https://vps.carousely.ai.id/gemini-login/', 'Ab3dE6gH')).toBe(
      'https://vps.carousely.ai.id/gemini-login/vnc.html#autoconnect=1&resize=scale&reconnect=1&path=gemini-login%2Fwebsockify&password=Ab3dE6gH',
    )
  })
})
