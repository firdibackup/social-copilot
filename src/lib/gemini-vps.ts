import 'server-only'
import { execFile } from 'node:child_process'
import { rename, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { decryptToken, encryptToken } from './crypto'
import { describeError } from './errors'
import { classifyGeminiVps } from './image-channel-options'
import { channelSkip, clearChannelSkip, countChannelImages, recordChannelFailure, recordChannelSuccess } from './image-channel-status'
import { nextGeminiUsage, parseGeminiUsage, readGeminiUsage, type GeminiUsage } from './gemini-usage-options'
import type { ImageRequest } from './nine-router'
import { db, unwrap } from './supabase'

/**
 * Google Gemini VPS: Gemini-FastAPI (github.com/Nativu5/Gemini-FastAPI) on the worker VPS, signed in to gemini.google.com
 * with a Google account's cookie, bound to 127.0.0.1 and asked in Gemini's API format. Set up through:
 * - GEMINI_VPS_URL, e.g. http://127.0.0.1:8010, and GEMINI_VPS_KEY, its API key;
 * - GEMINI_VPS_COOKIE_FILE, where the worker writes the cookie the admin saved, read by `scripts/gemini-vps/start.sh`;
 * - GEMINI_VPS_RESTART, the command that restarts it so it signs in with that cookie (`pm2 restart gemini-vps`).
 */
const setting = (key: 'GEMINI_VPS_URL' | 'GEMINI_VPS_KEY' | 'GEMINI_VPS_COOKIE_FILE' | 'GEMINI_VPS_RESTART') => process.env[key]?.trim() || null

export const geminiVpsConfigured = () => setting('GEMINI_VPS_URL') !== null && setting('GEMINI_VPS_KEY') !== null

/**
 * Images took 46–122 s on 2026-12-25, but a stalled one that Gemini-FastAPI recovers can take 3–5.5 min and was thrown
 * away at the old 170 s. Past this the caller moves on, while the request itself runs until the server answers.
 */
const IMAGE_TIMEOUT_MS = 300_000
/** Gemini-FastAPI's own `timeout` (450 s) plus a margin: the longest the server can work on one request. */
const SERVER_TIMEOUT_MS = 480_000
/** A slide keeps its claim alive meanwhile (processSlide's heartbeat), so this wait need not fit its 5 minutes. */
const TURN_WAIT_MS = 100_000
/**
 * With no other channel to move on to, the wait lasts out the request ahead: moving on only sent the slide back to the
 * queue, where it lost its place to the other post's next slide (2026-12-25, one slide waited 3 rounds of 100 s).
 */
const LAST_TURN_WAIT_MS = SERVER_TIMEOUT_MS + 30_000
const HEALTH_TIMEOUT_MS = 10_000

export class GeminiVpsError extends Error {
  override name = 'GeminiVpsError'

  /** `status` is Gemini-FastAPI's HTTP status, 0 when it couldn't be reached, 200 for an answer without an image. */
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null

const baseUrl = () => (setting('GEMINI_VPS_URL') ?? '').replace(/\/+$/, '')

/** Gemini's envelope `{ error: { message } }`, or FastAPI's `{ detail }`. */
function errorText(body: unknown, status: number): string {
  if (isObject(body) && isObject(body.error) && typeof body.error.message === 'string') return body.error.message
  if (isObject(body) && typeof body.detail === 'string') return body.detail
  return `HTTP ${status}`
}

function answerParts(body: unknown): Json[] {
  const candidate = isObject(body) && Array.isArray(body.candidates) ? body.candidates[0] : undefined
  const parts = isObject(candidate) && isObject(candidate.content) ? candidate.content.parts : undefined
  return Array.isArray(parts) ? parts.filter(isObject) : []
}

/** Reads a generateContent answer: the first inline image as base64, or an error with the text Gemini gave instead. */
export function readGeminiImage(body: unknown): string {
  const parts = answerParts(body)
  for (const part of parts) {
    const inline = isObject(part.inlineData) ? part.inlineData : isObject(part.inline_data) ? part.inline_data : null
    if (inline && typeof inline.data === 'string' && inline.data !== '') return inline.data
  }
  const text = parts.map((part) => (typeof part.text === 'string' ? part.text : '')).join(' ').trim()
  throw new GeminiVpsError(`Gemini menjawab tanpa gambar${text ? `: ${text.slice(0, 300)}` : ''}`, 200)
}

/** Another image still holds Google Gemini VPS after TURN_WAIT_MS. Not a failure of the channel. */
export class GeminiVpsBusy extends Error {
  override name = 'GeminiVpsBusy'
}

let lastTurn: Promise<void> = Promise.resolve()

/**
 * Waits until every earlier request has finished, first come first served, and returns the function that ends this
 * turn; throws GeminiVpsBusy after `waitMs`. One Google session serves every request, and when one stream stalls
 * Gemini-FastAPI closes that session, failing every request beside it (2026-12-25), so a process asks one at a time.
 */
export async function takeGeminiTurn(waitMs: number): Promise<() => void> {
  const before = lastTurn
  let end!: () => void
  const mine = new Promise<void>((resolve) => { end = resolve })
  lastTurn = before.then(() => mine)
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), waitMs) })
  const turn = await Promise.race([before.then(() => true as const), late])
  clearTimeout(timer)
  if (!turn) {
    end()
    throw new GeminiVpsBusy(`Google Gemini VPS masih membuat gambar lain setelah ${Math.round(waitMs / 1000)} detik`)
  }
  return end
}

/**
 * POSTs JSON through node:http rather than fetch: fetch (undici) gives up waiting for headers after 300 s, which ended
 * the turn while Gemini-FastAPI still worked on the image, and the next request then ran beside it (2026-12-25).
 */
function postJson(url: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const send = url.startsWith('https:') ? httpsRequest : httpRequest
    const request = send(url, { method: 'POST', headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) } }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('error', fail)
      response.on('end', () => {
        clearTimeout(timer)
        let parsed: unknown = null
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch {
          // Not JSON: errorText falls back to the status.
        }
        resolve({ status: response.statusCode ?? 0, body: parsed })
      })
    })
    const timer = setTimeout(() => request.destroy(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), timeoutMs)
    function fail(error: Error) {
      clearTimeout(timer)
      reject(error)
    }
    request.on('error', fail)
    request.end(body)
  })
}

async function sendGeminiVps(parts: Json[]): Promise<string> {
  const response = await postJson(
    `${baseUrl()}/v1beta/models/gemini-auto:generateContent`,
    { 'content-type': 'application/json', 'x-goog-api-key': setting('GEMINI_VPS_KEY') ?? '' },
    JSON.stringify({ contents: [{ role: 'user', parts }] }),
    SERVER_TIMEOUT_MS,
  ).catch((error: unknown) => {
    throw new GeminiVpsError(`Google Gemini VPS tidak bisa dihubungi (${isObject(error) && typeof error.name === 'string' ? error.name : 'unknown'})`, 0)
  })
  if (response.status < 200 || response.status > 299) throw new GeminiVpsError(errorText(response.body, response.status), response.status)
  return readGeminiImage(response.body)
}

/**
 * One image from Google Gemini VPS. Input images go as inline data; `ratio` is Gemini's closest aspect ratio. The
 * caller stops waiting after IMAGE_TIMEOUT_MS (or its signal), but the turn lasts until the server has answered:
 * the server keeps working on an abandoned request and can still close the session under the next one. `lastChannel`
 * (no channel left to move on to) waits for the turn as long as the request ahead can take.
 */
export async function requestGeminiVps(
  { prompt, images }: ImageRequest,
  ratio: string | null,
  { signal, lastChannel = false }: { signal?: AbortSignal; lastChannel?: boolean } = {},
): Promise<string> {
  const parts: Json[] = [{ text: `${prompt}\n\nGenerate the image now. Output one image${ratio ? ` in ${ratio} aspect ratio` : ''}.` }]
  for (const url of images) {
    const match = /^data:([^;,]+);base64,([\s\S]+)$/.exec(url)
    if (match) parts.push({ inlineData: { mimeType: match[1], data: match[2] } })
  }
  const endTurn = await takeGeminiTurn(lastChannel ? LAST_TURN_WAIT_MS : TURN_WAIT_MS)
  if (signal?.aborted) {
    endTurn()
    signal.throwIfAborted()
  }
  const answer = sendGeminiVps(parts)
  answer.then(endTurn, endTurn)
  const stop = signal ? AbortSignal.any([AbortSignal.timeout(IMAGE_TIMEOUT_MS), signal]) : AbortSignal.timeout(IMAGE_TIMEOUT_MS)
  const stopped = new Promise<never>((_, reject) => {
    stop.addEventListener('abort', () => reject(signal?.aborted ? signal.reason : new GeminiVpsError('Google Gemini VPS tidak bisa dihubungi (TimeoutError)', 0)), { once: true })
  })
  return Promise.race([answer, stopped])
}

export type GeminiVpsHealth = { reached: false } | { reached: true; signedIn: boolean }

/** `GET /health`: whether the server answers, and whether its Google account is signed in (503 when it isn't). */
export async function geminiVpsHealth(): Promise<GeminiVpsHealth> {
  try {
    const response = await fetch(`${baseUrl()}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) })
    const body: unknown = await response.json().catch(() => null)
    const clients = isObject(body) && isObject(body.clients) ? Object.values(body.clients) : []
    return { reached: true, signedIn: clients.some((up) => up === true) }
  } catch {
    return { reached: false }
  }
}

export interface GeminiCookieInfo {
  version: number
  updatedAt: string
  /** The version the worker last put on the VPS; below `version` while it still has to. */
  appliedVersion: number
  appliedAt: string | null
  /** The account's remaining credits as the worker last read them; null before the first reading of this cookie. */
  usage: GeminiUsage | null
}

interface CookieRow {
  cookie_encrypted: string
  version: number
  updated_at: string
  applied_version: number
  applied_at: string | null
  usage: unknown
}

async function readCookieRow(): Promise<CookieRow | null> {
  return unwrap(
    await db().from('gemini_vps_cookie').select('cookie_encrypted, version, updated_at, applied_version, applied_at, usage').maybeSingle(),
  ) as CookieRow | null
}

/** When the cookie was saved and applied; never the cookie itself. */
export async function getGeminiCookieInfo(): Promise<GeminiCookieInfo | null> {
  const row = await readCookieRow()
  return row && { version: row.version, updatedAt: row.updated_at, appliedVersion: row.applied_version, appliedAt: row.applied_at, usage: readGeminiUsage(row.usage) }
}

/**
 * Saves a new cookie (`readCookieHeader`'s output) encrypted and answers its version; the worker applies it within a
 * minute. `adminId` is null for a cookie the worker's own sign-in made (`gemini-login.ts`).
 */
export async function saveGeminiCookie(adminId: string | null, header: string): Promise<number> {
  const current = await readCookieRow()
  const version = (current?.version ?? 0) + 1
  unwrap(
    await db()
      .from('gemini_vps_cookie')
      .upsert({
        id: true,
        cookie_encrypted: encryptToken(header),
        version,
        updated_at: new Date().toISOString(),
        updated_by: adminId,
        applied_version: current?.applied_version ?? 0,
        usage: null,
      }),
  )
  return version
}

/**
 * Credits move only while images are drawn and when a window resets, and one reading asks Google twice: so every
 * minute after an image or a reset, else every 5 minutes.
 */
const USAGE_BUSY_MS = 50_000
const USAGE_IDLE_MS = 5 * 60_000
const USAGE_TIMEOUT_MS = 30_000

/**
 * Reads the account's remaining credits from `GET /carousely/usage` (`scripts/gemini-vps/serve.py`) and stores them with
 * what one image costs, learned from the images drawn since the last reading. Best effort: the page keeps the last one.
 */
async function refreshGeminiUsage(row: CookieRow): Promise<void> {
  const previous = readGeminiUsage(row.usage)
  const since = previous ? Date.now() - Date.parse(previous.checkedAt) : Infinity
  if (previous && since < USAGE_BUSY_MS) return
  try {
    if (previous && since < USAGE_IDLE_MS) {
      const reset = previous.windows.some((window) => window.resetAt !== null && Date.parse(window.resetAt) <= Date.now())
      if (!reset && (await countChannelImages('gemini_vps', previous.checkedAt, new Date().toISOString())) === 0) return
    }
    const response = await fetch(`${baseUrl()}/carousely/usage`, {
      headers: { 'x-goog-api-key': setting('GEMINI_VPS_KEY') ?? '' },
      signal: AbortSignal.timeout(USAGE_TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const reading = parseGeminiUsage(await response.json())
    if (!reading) return
    const checkedAt = new Date().toISOString()
    const images = previous ? await countChannelImages('gemini_vps', previous.checkedAt, checkedAt) : 0
    const usage = nextGeminiUsage(previous, reading, images, checkedAt)
    unwrap(await db().from('gemini_vps_cookie').update({ usage }).eq('id', true).eq('version', row.version))
  } catch (error) {
    console.warn('[gemini-vps] sisa kredit gagal dibaca:', describeError(error))
  }
}

const run = (command: string) =>
  new Promise<void>((resolve, reject) => {
    execFile('/bin/sh', ['-c', command], { timeout: 60_000 }, (error) => (error ? reject(error) : resolve()))
  })

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Gemini-FastAPI signs in on start; it took about 10 s on the Mac. */
async function waitForStart(): Promise<GeminiVpsHealth> {
  let health: GeminiVpsHealth = { reached: false }
  for (let tries = 0; tries < 12; tries++) {
    await pause(5_000)
    health = await geminiVpsHealth()
    if (health.reached && health.signedIn) return health
  }
  return health
}

/**
 * The worker's turn, every minute: puts a newly saved cookie on the VPS and restarts Gemini-FastAPI with it, then
 * records whether the server answers and is signed in, so the admin page can tell why it can't draw. Answers whether
 * the server answered with its Google account signed out (or without any cookie) and no newer cookie waits, which is
 * when the worker signs in again by itself (`maybeStartGeminiLogin`).
 */
export async function syncGeminiVps(): Promise<boolean> {
  if (!geminiVpsConfigured()) return false
  const row = await readCookieRow()
  let health: GeminiVpsHealth | null = null
  if (row && row.version > row.applied_version) {
    const file = setting('GEMINI_VPS_COOKIE_FILE')
    const restart = setting('GEMINI_VPS_RESTART')
    if (!file || !restart) {
      await recordChannelFailure('gemini_vps', { kind: 'belum_dipasang', until: null }, 'GEMINI_VPS_COOKIE_FILE atau GEMINI_VPS_RESTART belum diisi di worker', false)
      return false
    }
    try {
      await writeFile(`${file}.baru`, `${decryptToken(row.cookie_encrypted)}\n`, { mode: 0o600 })
      await rename(`${file}.baru`, file)
      await run(restart)
    } catch (error) {
      console.error('[gemini-vps] cookie gagal dipasang:', describeError(error))
      await recordChannelFailure('gemini_vps', { kind: 'lainnya', until: null }, 'Cookie gagal dipasang di VPS atau Gemini-FastAPI gagal dimulai ulang', false)
      return false
    }
    unwrap(await db().from('gemini_vps_cookie').update({ applied_version: row.version, applied_at: new Date().toISOString() }).eq('id', true))
    clearChannelSkip('gemini_vps')
    health = await waitForStart()
    console.log(`[gemini-vps] cookie versi ${row.version} dipasang, ${health.reached && health.signedIn ? 'masuk' : 'belum masuk'}`)
  }
  health ??= await geminiVpsHealth()
  if (!health.reached) {
    await recordChannelFailure('gemini_vps', classifyGeminiVps(0, ''), 'Gemini-FastAPI tidak menjawab /health', false)
  } else if (!row) {
    // Without a cookie the server runs as a guest, which /health reports as up but which can't draw.
    await recordChannelFailure('gemini_vps', { kind: 'cookie_kosong', until: null }, 'Belum ada cookie: Gemini-FastAPI berjalan sebagai tamu', false)
  } else if (!health.signedIn) {
    await recordChannelFailure('gemini_vps', { kind: 'cookie_ditolak', until: null }, 'Akun Google tidak masuk (health: client tidak aktif)', false)
  } else if (channelSkip('gemini_vps')?.kind !== 'limit_habis') {
    // A spent limit stays until its reset: health doesn't know about it.
    await recordChannelSuccess('gemini_vps', false)
  }
  if (health.reached && health.signedIn && row && row.version === row.applied_version) await refreshGeminiUsage(row)
  if (!health.reached) return false
  if (!row) return true
  if (health.signedIn) return false
  // A cookie the admin saved meanwhile goes first.
  const latest = await readCookieRow()
  return !latest || latest.version <= latest.applied_version
}
