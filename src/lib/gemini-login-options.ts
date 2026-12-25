/**
 * When the worker signs Google Gemini VPS's Google account in by itself (`scripts/gemini-vps/login.py`), shared by the
 * worker and Admin › Saluran gambar. Pure, so it is tested without a database.
 */

export const LOGIN_STATUSES = ['diam', 'berjalan', 'berhasil', 'perlu_bantuan', 'gagal'] as const
export type LoginStatus = (typeof LOGIN_STATUSES)[number]
export const LOGIN_MODES = ['otomatis', 'bantuan'] as const
export type LoginMode = (typeof LOGIN_MODES)[number]

/** How long a person has to finish a verification in the VPS browser. */
export const REMOTE_MINUTES = 20
/** The longest each kind of sign-in may run before the worker stops it. */
export const LOGIN_RUN_MS: Record<LoginMode, number> = { otomatis: 4 * 60_000, bantuan: (REMOTE_MINUTES + 1) * 60_000 }

const MINUTE = 60_000
const FIRST_WAIT_MS = 15 * MINUTE
const LONGEST_WAIT_MS = 6 * 60 * MINUTE
/**
 * /health reports the client down for a moment while Gemini-FastAPI restarts it, and a needless sign-in opens the
 * profile's copy of the session beside the server's; so only two signed-out checks in a row (a minute apart) count.
 */
export const SIGNED_OUT_CHECKS = 2

export interface LoginState {
  hasEmail: boolean
  hasPassword: boolean
  status: LoginStatus
  requested: LoginMode | null
  failures: number
  startedAt: string | null
  finishedAt: string | null
}

/**
 * The wait after the last sign-in before the next automatic one: 15 min, doubling with each failure in a row, at most
 * 6 h. Google asking for a person (a phone prompt, a captcha, a wrong password) waits the longest, since trying again
 * at once only makes Google stricter with the account.
 */
export function loginWaitMs(state: Pick<LoginState, 'status' | 'failures'>): number {
  if (state.status === 'perlu_bantuan') return LONGEST_WAIT_MS
  return Math.min(FIRST_WAIT_MS * 2 ** Math.max(0, state.failures - 1), LONGEST_WAIT_MS)
}

/**
 * The sign-in the worker starts now, if any: what the admin asked for, else an automatic one once the account has been
 * signed out for `SIGNED_OUT_CHECKS` checks, the email and password are saved, and the wait after the last one is over.
 * `running` is a sign-in of this process still under way; a `berjalan` row without one was lost with a restart.
 */
export function nextLogin(state: LoginState | null, signedOutChecks: number, running: boolean, now = Date.now()): LoginMode | null {
  if (!state || running) return null
  if (state.requested) return state.requested
  if (signedOutChecks < SIGNED_OUT_CHECKS || !state.hasEmail || !state.hasPassword) return null
  const last = state.finishedAt ?? state.startedAt
  if (last && now - Date.parse(last) < loginWaitMs(state)) return null
  return 'otomatis'
}

export type LoginForm = { email: string; password: string | null; totp: string | null | '' }

/**
 * The Admin form: an email, a password (blank keeps the saved one) and an optional authenticator key, the base32 text
 * Google shows under "Can't scan it?" (blank keeps it, `clearTotp` removes it). Never echo the password back.
 */
export function parseLoginForm(
  fields: Record<string, unknown>,
  hasPassword: boolean,
): { form: LoginForm } | { error: 'email' | 'password' | 'totp' } {
  const text = (key: string) => (typeof fields[key] === 'string' ? (fields[key] as string) : '')
  const email = text('email').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return { error: 'email' }
  const password = text('password')
  if (!password && !hasPassword) return { error: 'password' }
  if (password.length > 200) return { error: 'password' }
  const key = text('totp').replace(/[\s-]/g, '').toUpperCase()
  if (key && !/^[A-Z2-7]{16,128}=*$/.test(key)) return { error: 'totp' }
  return { form: { email, password: password || null, totp: fields.clearTotp ? '' : key || null } }
}

/**
 * The noVNC page of the VPS browser with everything in the fragment, which the browser never sends to a server:
 * connect at once, scale to the window, the websocket path behind nginx's prefix, and the one-time password.
 */
export function remoteLink(base: string, password: string): string {
  const url = new URL(base.endsWith('/') ? base : `${base}/`)
  const path = `${url.pathname.replace(/^\/+/, '')}websockify`
  return `${url.origin}${url.pathname}vnc.html#autoconnect=1&resize=scale&reconnect=1&path=${encodeURIComponent(path)}&password=${encodeURIComponent(password)}`
}
