import { requireAdmin } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { getGeminiLoginInfo } from '@/lib/gemini-login'

const NO_STORE = { 'cache-control': 'no-store' }

/**
 * Admin › Saluran gambar asks this every few seconds while the worker's Google sign-in is asked for or runs, so the
 * card follows it (and shows the VPS browser's link) without a reload. A route, so the poll never queues behind actions.
 */
export async function GET(): Promise<Response> {
  await requireAdmin()
  try {
    return Response.json(await getGeminiLoginInfo(), { headers: NO_STORE })
  } catch (error) {
    console.error('[admin] status login Google gagal dibaca:', describeError(error))
    return new Response(null, { status: 500, headers: NO_STORE })
  }
}
