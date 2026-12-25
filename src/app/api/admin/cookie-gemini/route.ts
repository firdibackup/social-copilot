import { requireAdmin } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { getGeminiCookieInfo } from '@/lib/gemini-vps'
import { cookieProgress } from '@/lib/image-channel-options'
import { readChannelStatus } from '@/lib/image-channel-status'

const NO_STORE = { 'cache-control': 'no-store' }

/**
 * Admin › Saluran gambar asks this every few seconds after saving a cookie (`?versi=` is the saved version) until the
 * worker has applied it and checked the sign-in. A route rather than a server action, so the poll never queues behind
 * the page's own actions.
 */
export async function GET(request: Request): Promise<Response> {
  await requireAdmin()
  const saved = Number(new URL(request.url).searchParams.get('versi'))
  if (!Number.isInteger(saved) || saved < 1) return new Response(null, { status: 400 })
  try {
    const [cookie, status] = await Promise.all([getGeminiCookieInfo(), readChannelStatus('gemini_vps')])
    return Response.json(cookieProgress(saved, cookie, status), { headers: NO_STORE })
  } catch (error) {
    console.error('[admin] status cookie Gemini gagal dibaca:', describeError(error))
    return new Response(null, { status: 500, headers: NO_STORE })
  }
}
