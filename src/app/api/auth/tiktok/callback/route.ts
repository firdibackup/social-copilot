import { currentUser } from '@/lib/auth'
import { consumeOAuthState, getConnectedAccountId } from '@/lib/connection'
import { appUrl, settingsUrl } from '@/lib/env'
import { describeError } from '@/lib/errors'
import { exchangeTikTokCode, fetchTikTokName, TIKTOK_PUBLISH_SCOPE } from '@/lib/tiktok-api'
import { mayPostToTikTok, saveTikTokConnection, TikTokTakenError } from '@/lib/tiktok-connection'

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
type CallbackResult = { tt: 'connected' } | { tt_error: CallbackErrorCode }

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
    console.error(`[tiktok] callback ${code}:`, describeError(error))
    throw new CallbackFailure(code)
  }
}

async function completeLogin(userId: string, params: URLSearchParams): Promise<CallbackResult> {
  if (params.has('error')) return { tt_error: 'ditolak' }

  const state = params.get('state')
  const code = params.get('code')
  if (!state || !code) return { tt_error: 'state_tidak_valid' }
  // A state another user created fails here: their login must not land in this session.
  const stateResult = await step('gagal_database', () => consumeOAuthState(state, userId))
  if (stateResult === 'other_user') return { tt_error: 'sesi_lain' }
  if (stateResult !== 'ok') return { tt_error: 'state_tidak_valid' }

  const accountId = await step('gagal_database', () => getConnectedAccountId(userId))
  if (!accountId) return { tt_error: 'perlu_instagram' }
  if (!(await step('gagal_database', () => mayPostToTikTok(userId)))) return { tt_error: 'ditolak' }

  const token = await step('gagal_token', () => exchangeTikTokCode(code))
  // TikTok's login lets the user switch posting off; a connection without it could do nothing.
  if (!token.scopes.includes(TIKTOK_PUBLISH_SCOPE)) return { tt_error: 'izin_kurang' }
  const name = await step('gagal_profil', () => fetchTikTokName(token.accessToken))
  const saved = await step('gagal_database', () =>
    saveTikTokConnection(userId, accountId, name, token).then(
      () => true,
      (error: unknown) => {
        if (error instanceof TikTokTakenError) return false
        throw error
      },
    ),
  )
  return saved ? { tt: 'connected' } : { tt_error: 'akun_dipakai' }
}

/** TikTok redirects the signed-in user's browser here; the result is reported on the settings page. */
export async function GET(request: Request): Promise<Response> {
  const user = await currentUser()
  if (!user) return Response.redirect(appUrl('/masuk'), 303)
  const result = await completeLogin(user.id, new URL(request.url).searchParams).catch((error: unknown) => {
    if (error instanceof CallbackFailure) return { tt_error: error.code }
    throw error
  })
  return Response.redirect(settingsUrl(result), 303)
}
