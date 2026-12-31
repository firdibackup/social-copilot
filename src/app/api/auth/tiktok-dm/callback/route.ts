import { after } from 'next/server'
import { currentUser } from '@/lib/auth'
import { consumeOAuthState, getConnectedAccountId } from '@/lib/connection'
import { appUrl, settingsUrl } from '@/lib/env'
import { describeError } from '@/lib/errors'
import { mayUseTikTokDm, tiktokDmLogin, TikTokTakenError } from '@/lib/tiktok-connection'
import {
  exchangeTikTokDmCode,
  fetchTikTokDmUsername,
  hasTikTokDmScopes,
  subscribeTikTokDmWebhook,
} from '@/lib/tiktok-dm-api'

type CallbackErrorCode =
  | 'ditolak'
  | 'state_tidak_valid'
  | 'sesi_lain'
  | 'perlu_instagram'
  | 'izin_kurang'
  | 'gagal_token'
  | 'gagal_profil'
  | 'gagal_database'
  | 'akun_dipakai'
type CallbackResult = { ttdm: 'connected' } | { ttdm_error: CallbackErrorCode }

class CallbackFailure extends Error {
  constructor(readonly code: CallbackErrorCode) {
    super(code)
  }
}

/** Runs one step of the login; the real cause is logged here and only `code` reaches the browser. */
async function step<T>(code: CallbackErrorCode, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    console.error(`[tiktok-dm] callback ${code}:`, describeError(error))
    throw new CallbackFailure(code)
  }
}

async function completeLogin(userId: string, params: URLSearchParams): Promise<CallbackResult> {
  if (params.has('error')) return { ttdm_error: 'ditolak' }

  const state = params.get('state')
  const code = params.get('code')
  if (!state || !code) return { ttdm_error: 'state_tidak_valid' }
  // A state another user created fails here: their login must not land in this session.
  const stateResult = await step('gagal_database', () => consumeOAuthState(state, userId))
  if (stateResult === 'other_user') return { ttdm_error: 'sesi_lain' }
  if (stateResult !== 'ok') return { ttdm_error: 'state_tidak_valid' }

  const accountId = await step('gagal_database', () => getConnectedAccountId(userId))
  if (!accountId) return { ttdm_error: 'perlu_instagram' }
  if (!(await step('gagal_database', () => mayUseTikTokDm(userId)))) return { ttdm_error: 'ditolak' }

  const token = await step('gagal_token', () => exchangeTikTokDmCode(code))
  if (!hasTikTokDmScopes(token.scopes)) return { ttdm_error: 'izin_kurang' }
  const name = await step('gagal_profil', () => fetchTikTokDmUsername(token.accessToken, token.openId))
  const saved = await step('gagal_database', () =>
    tiktokDmLogin.saveConnection(userId, accountId, name, token).then(
      () => true,
      (error: unknown) => {
        if (error instanceof TikTokTakenError) return false
        throw error
      },
    ),
  )
  return saved ? { ttdm: 'connected' } : { ttdm_error: 'akun_dipakai' }
}

/** The app has one webhook for every account. Asked for again on each login, so a changed domain mends itself. */
async function subscribeWebhook(): Promise<void> {
  try {
    await subscribeTikTokDmWebhook(appUrl('/api/webhooks/tiktok'))
  } catch (error) {
    console.error('[tiktok-dm] webhook gagal didaftarkan:', describeError(error))
  }
}

/** TikTok redirects the signed-in user's browser here; the result is reported on the settings page. */
export async function GET(request: Request): Promise<Response> {
  const user = await currentUser()
  if (!user) return Response.redirect(appUrl('/masuk'), 303)
  const result = await completeLogin(user.id, new URL(request.url).searchParams).catch((error: unknown) => {
    if (error instanceof CallbackFailure) return { ttdm_error: error.code }
    throw error
  })
  if ('ttdm' in result) after(subscribeWebhook)
  return Response.redirect(settingsUrl(result), 303)
}
