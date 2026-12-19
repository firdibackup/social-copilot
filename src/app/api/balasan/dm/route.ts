import { currentUser } from '@/lib/auth'
import { getConnectedAccountId, markDmsWatched } from '@/lib/connection'
import { dmVersion } from '@/lib/dm'
import { describeError } from '@/lib/errors'

const NO_STORE = { 'cache-control': 'no-store' }

/**
 * The open DM tab asks this every 3 seconds: it tells the worker to keep looking for new DMs and answers whether the
 * page is out of date. A route rather than a server action, so it never waits behind a reply being sent.
 */
export async function GET(): Promise<Response> {
  const user = await currentUser()
  if (!user) return new Response(null, { status: 401 })
  try {
    const accountId = await getConnectedAccountId(user.id)
    if (!accountId) return new Response(null, { status: 404 })
    const [version] = await Promise.all([dmVersion(user.id, accountId), markDmsWatched(user.id)])
    return Response.json({ version }, { headers: NO_STORE })
  } catch (error) {
    console.error('[balasan] cek DM baru gagal:', describeError(error))
    return new Response(null, { status: 500 })
  }
}
