import { requireUser } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { listTemplatePacks } from '@/lib/templates'

/**
 * The design showcase of onboarding and Brand: every template pack with signed links to its slides. Any signed-in
 * user may read it, before an account exists too.
 */
export async function GET() {
  await requireUser()
  const headers = { 'cache-control': 'private, no-store' }
  try {
    return Response.json(await listTemplatePacks(), { headers })
  } catch (error) {
    console.error('[etalase] template gagal dimuat:', describeError(error))
    return Response.json({ error: 'templates_unavailable' }, { status: 500, headers })
  }
}
