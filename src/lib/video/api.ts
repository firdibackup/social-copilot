import 'server-only'
import type { AccountScope } from '../auth'
import { describeError } from '../errors'
import { isUuid } from '../params'
import { isSameOrigin } from '../same-origin'
import { VideoError } from './error'
import { videoErrorCode } from './error-code'
import type { VideoErrorCode } from './options'
import { requireVideo } from './require-video'

/** What every /api/video route shares: who may ask, how a body is read and how a refusal is answered. */

const STATUS: Partial<Record<VideoErrorCode, number>> = {
  server: 500, connection: 503, busy: 429, daily_limit: 429, quota: 402, trial: 402, trial_length: 402, storage: 402,
  project_missing: 404, asset_missing: 404, script_missing: 404, conflict: 409, reel_running: 409, reel_exists: 409, in_use: 409, already_published: 409, post_locked: 409,
  reels_closed: 403, publish_closed: 403, platform_locked: 409, plan_needed: 402,
}
const HEADERS = { 'cache-control': 'private, no-store' }
/** A document at its limits is about 400 KB. */
const BODY_MAX = 1_000_000

/** Runs a route for the signed-in account. A refusal is `{error: <code>}`; a write from another site is a 403. */
export async function answer(request: Request, run: (scope: AccountScope) => Promise<object>): Promise<Response> {
  if (request.method !== 'GET' && !isSameOrigin(request)) return Response.json({ error: 'refused' }, { status: 403, headers: HEADERS })
  const scope = await requireVideo()
  try {
    return Response.json(await run(scope), { headers: HEADERS })
  } catch (error) {
    const code = videoErrorCode(error)
    if (code === 'server') console.error('[video] permintaan gagal:', describeError(error))
    return Response.json({ error: code }, { status: STATUS[code] ?? 400, headers: HEADERS })
  }
}

/** The JSON object a request carries; `{}` for an empty body. */
export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text()
  if (text.length > BODY_MAX) throw new VideoError('invalid_doc', 'terlalu besar')
  if (!text) return {}
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new VideoError('invalid_doc', 'bukan JSON')
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new VideoError('invalid_doc', 'bukan objek')
  return value as Record<string, unknown>
}

export const text = (value: unknown, max: number): string => typeof value === 'string' ? value.trim().slice(0, max) : ''

export function uuid(value: unknown, missing: VideoErrorCode): string {
  if (!isUuid(value)) throw new VideoError(missing)
  return value
}
