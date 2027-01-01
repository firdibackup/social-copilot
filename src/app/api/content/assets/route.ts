
import { getTranslations } from 'next-intl/server'
import { listAssets } from '@/lib/assets'
import { requireAccount } from '@/lib/auth'
import { describeError } from '@/lib/errors'

/** Loaded when a photo picker opens, not on every draft navigation. */
export async function GET() {
  const t = await getTranslations('editor.routeassets')

  const { userId, accountId } = await requireAccount()
  const headers = { 'cache-control': 'private, no-store' }
  try {
    // Read apart, as in Aset: the newest 100 of each, so slides can't push the owner's photos out.
    const [mine, ai] = await Promise.all([listAssets(userId, accountId, 'mine'), listAssets(userId, accountId, 'ai')])
    return Response.json([...mine, ...ai], { headers })
  } catch (error) {
    console.error('[buat] pustaka gagal dimuat:', describeError(error))
    return Response.json({ error: t('message1') }, { status: 500, headers })
  }
}
