import 'server-only'
import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { decryptToken, encryptToken } from './crypto'
import { describeError } from './errors'
import { saveGeminiCookie } from './gemini-vps'
import {
  LOGIN_RUN_MS,
  REMOTE_MINUTES,
  nextLogin,
  remoteLink,
  type LoginForm,
  type LoginMode,
  type LoginState,
  type LoginStatus,
} from './gemini-login-options'
import { readCookieHeader } from './image-channel-options'
import { db, unwrap } from './supabase'

/**
 * Google Gemini VPS signs its Google account in by itself on the worker VPS (`scripts/gemini-vps/login.py`), so the
 * session is born and used there alone and a signed-out cookie is replaced without the admin. Worker env:
 * - GEMINI_VPS_LOGIN, the command that runs login.py (`<venv>/bin/python <repo>/scripts/gemini-vps/login.py`);
 * - GEMINI_VPS_REMOTE_URL, where nginx serves noVNC for a person to help (`https://<domain>/gemini-login/`).
 */
const setting = (key: 'GEMINI_VPS_LOGIN' | 'GEMINI_VPS_REMOTE_URL') => process.env[key]?.trim() || null

interface LoginRow {
  email: string | null
  password_encrypted: string | null
  totp_encrypted: string | null
  status: LoginStatus
  message: string | null
  mode: LoginMode | null
  requested: LoginMode | null
  requested_at: string | null
  failures: number
  started_at: string | null
  finished_at: string | null
  succeeded_at: string | null
  remote_url: string | null
  remote_password_encrypted: string | null
  remote_until: string | null
}

const COLUMNS =
  'email, password_encrypted, totp_encrypted, status, message, mode, requested, requested_at, failures, started_at, finished_at, succeeded_at, remote_url, remote_password_encrypted, remote_until'

async function readLoginRow(): Promise<LoginRow | null> {
  return unwrap(await db().from('gemini_vps_login').select(COLUMNS).maybeSingle()) as LoginRow | null
}

const update = async (fields: Record<string, unknown>) =>
  unwrap(await db().from('gemini_vps_login').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', true))

export interface GeminiLoginInfo {
  email: string | null
  hasPassword: boolean
  hasTotp: boolean
  status: LoginStatus
  message: string | null
  mode: LoginMode | null
  requested: LoginMode | null
  startedAt: string | null
  finishedAt: string | null
  succeededAt: string | null
  /** The VPS browser's screen while a person may help; the link carries its one-time password. */
  remote: { link: string; password: string; until: string } | null
}

/** For the admin page: never the password or the authenticator key, only whether they are saved. */
export async function getGeminiLoginInfo(): Promise<GeminiLoginInfo | null> {
  const row = await readLoginRow()
  if (!row) return null
  const open = row.status === 'berjalan' && row.mode === 'bantuan' && row.remote_url && row.remote_password_encrypted && row.remote_until
  let remote: GeminiLoginInfo['remote'] = null
  if (open && Date.parse(row.remote_until!) > Date.now()) {
    const password = decryptToken(row.remote_password_encrypted!)
    remote = { link: remoteLink(row.remote_url!, password), password, until: row.remote_until! }
  }
  return {
    email: row.email,
    hasPassword: Boolean(row.password_encrypted),
    hasTotp: Boolean(row.totp_encrypted),
    status: row.status,
    message: row.message,
    mode: row.mode,
    requested: row.requested,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    succeededAt: row.succeeded_at,
    remote,
  }
}

/** Saves the account's sign-in encrypted and lets the worker try again at once. */
export async function saveGeminiLogin(adminId: string, form: LoginForm): Promise<void> {
  const fields: Record<string, unknown> = {
    id: true,
    email: form.email,
    status: 'diam',
    message: null,
    failures: 0,
    finished_at: null,
    started_at: null,
    updated_at: new Date().toISOString(),
    updated_by: adminId,
  }
  if (form.password) fields.password_encrypted = encryptToken(form.password)
  if (form.totp !== null) fields.totp_encrypted = form.totp ? encryptToken(form.totp) : null
  unwrap(await db().from('gemini_vps_login').upsert(fields))
}

export async function deleteGeminiLogin(): Promise<void> {
  unwrap(await db().from('gemini_vps_login').delete().eq('id', true))
}

/** Asks the worker for a sign-in, which it starts within a minute; `bantuan` works without a saved password. */
export async function requestGeminiLogin(adminId: string, mode: LoginMode): Promise<void> {
  const now = new Date().toISOString()
  const existing = await readLoginRow()
  if (existing) await update({ requested: mode, requested_at: now, updated_by: adminId })
  else unwrap(await db().from('gemini_vps_login').insert({ id: true, requested: mode, requested_at: now, updated_by: adminId }))
}

const toState = (row: LoginRow): LoginState => ({
  hasEmail: Boolean(row.email),
  hasPassword: Boolean(row.password_encrypted),
  status: row.status,
  requested: row.requested,
  failures: row.failures,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
})

/** Eight letters and digits: x11vnc reads at most 8 characters of a password. */
function remotePassword(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  return Array.from({ length: 8 }, () => letters[randomInt(letters.length)]).join('')
}

type ScriptAnswer = { status: 'ok'; cookie: string } | { status: 'needs_human' | 'error'; message: string }

/** Runs login.py with the sign-in on stdin and reads its one JSON line; stops it (SIGTERM, then SIGKILL) at `timeoutMs`. */
function runScript(command: string, input: object, timeoutMs: number): Promise<ScriptAnswer> {
  return new Promise((resolve) => {
    const child = spawn('/bin/sh', ['-c', `exec ${command}`], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk: Buffer) => { if (out.length < 1_000_000) out += chunk.toString('utf8') })
    child.stderr.on('data', (chunk: Buffer) => { err = (err + chunk.toString('utf8')).slice(-2_000) })
    const stop = setTimeout(() => {
      child.kill('SIGTERM')
      setTimeout(() => child.kill('SIGKILL'), 15_000).unref()
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(stop)
      resolve({ status: 'error', message: `Skrip login tidak bisa dijalankan (${error.name})` })
    })
    child.on('close', (code) => {
      clearTimeout(stop)
      for (const line of out.trim().split('\n').reverse()) {
        try {
          const parsed = JSON.parse(line) as ScriptAnswer
          if (parsed.status === 'ok' && typeof parsed.cookie === 'string') return resolve(parsed)
          if ((parsed.status === 'needs_human' || parsed.status === 'error') && typeof parsed.message === 'string') return resolve(parsed)
        } catch {
          // Not the answer line.
        }
      }
      if (err) console.warn('[gemini-login] skrip login:', err.trim().split('\n').slice(-3).join(' | '))
      resolve({ status: 'error', message: `Skrip login berhenti tanpa jawaban (kode ${code ?? 'sinyal'})` })
    })
    child.stdin.end(JSON.stringify(input))
  })
}

async function runLogin(row: LoginRow, mode: LoginMode): Promise<void> {
  const command = setting('GEMINI_VPS_LOGIN')!
  const startedAt = new Date()
  const base = setting('GEMINI_VPS_REMOTE_URL')
  if (mode === 'bantuan' && !base) {
    await update({ status: 'gagal', mode, requested: null, message: 'GEMINI_VPS_REMOTE_URL belum diisi di worker', finished_at: startedAt.toISOString() })
    return
  }
  const password = mode === 'bantuan' ? remotePassword() : null
  await update({
    status: 'berjalan',
    mode,
    requested: null,
    message: null,
    started_at: startedAt.toISOString(),
    finished_at: null,
    remote_url: password ? base : null,
    remote_password_encrypted: password ? encryptToken(password) : null,
    remote_until: password ? new Date(startedAt.getTime() + REMOTE_MINUTES * 60_000).toISOString() : null,
  })
  console.log(`[gemini-login] login ${mode} dimulai`)
  const answer = await runScript(
    command,
    {
      mode,
      email: row.email ?? '',
      password: row.password_encrypted ? decryptToken(row.password_encrypted) : '',
      totp: row.totp_encrypted ? decryptToken(row.totp_encrypted) : '',
      remotePassword: password,
      minutes: REMOTE_MINUTES,
    },
    LOGIN_RUN_MS[mode],
  )
  const finished = { finished_at: new Date().toISOString(), remote_url: null, remote_password_encrypted: null, remote_until: null }
  const header = answer.status === 'ok' ? readCookieHeader(answer.cookie) : null
  if (header) {
    // The worker's next turn puts it on the VPS and restarts Gemini-FastAPI with it.
    await saveGeminiCookie(null, header)
    await update({ ...finished, status: 'berhasil', message: null, failures: 0, succeeded_at: finished.finished_at })
    console.log(`[gemini-login] login ${mode} berhasil, cookie baru disimpan`)
    return
  }
  const message = answer.status === 'ok' ? 'Login selesai tapi cookie tidak berisi __Secure-1PSID' : answer.message
  await update({ ...finished, status: answer.status === 'needs_human' ? 'perlu_bantuan' : 'gagal', message, failures: row.failures + 1 })
  console.warn(`[gemini-login] login ${mode} belum berhasil: ${message}`)
}

let running = false
let signedOutChecks = 0

/**
 * The worker's turn after each Google Gemini VPS check: counts signed-out checks in a row and starts a sign-in when
 * `nextLogin` says so. The sign-in runs on in the background (up to 4 min, 21 with a person) while the loop goes on.
 */
export async function maybeStartGeminiLogin(signedOut: boolean): Promise<void> {
  signedOutChecks = signedOut ? signedOutChecks + 1 : 0
  if (!setting('GEMINI_VPS_LOGIN') || running) return
  const row = await readLoginRow()
  const mode = row && nextLogin(toState(row), signedOutChecks, running)
  if (!row || !mode) return
  running = true
  void runLogin(row, mode)
    .catch(async (error: unknown) => {
      console.error('[gemini-login] login gagal:', describeError(error))
      await update({ status: 'gagal', message: 'Login gagal berjalan di worker', finished_at: new Date().toISOString(), failures: row.failures + 1 }).catch(() => {})
    })
    .finally(() => {
      running = false
      signedOutChecks = 0
    })
}
