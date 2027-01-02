import { getTranslations } from 'next-intl/server'
import { listAssets, loadAssetsByIds, withGroupNames } from '@/lib/assets'
import { requireAccount } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { MAX_SLIDES } from '@/lib/image-options'
import { isUuid } from '@/lib/params'
import { MAX_SLIDE_PHOTOS } from '@/lib/slide-photos'

/**
 * Loaded when a photo picker opens or a script shows its photos, not on every draft navigation. `?ids=` adds the photos
 * a script names that are older than the newest ones: what then is not in the answer was deleted.
 */
export async function GET(request: Request) {
  const t = await getTranslations('editor.routeassets')

  const { userId, accountId } = await requireAccount()
  const headers = { 'cache-control': 'private, no-store' }
  const named = (new URL(request.url).searchParams.get('ids') ?? '').split(',').filter(isUuid).slice(0, MAX_SLIDES * MAX_SLIDE_PHOTOS)
  try {
    // Read apart, as in Aset: the newest 100 of each, so slides can't push the owner's photos out.
    const [mine, ai] = await Promise.all([listAssets(userId, accountId, 'mine'), listAssets(userId, accountId, 'ai')])
    const newest = [...mine, ...ai]
    const older = await loadAssetsByIds(userId, named.filter((id) => !newest.some((asset) => asset.id === id)))
    return Response.json(await withGroupNames(userId, [...newest, ...older]), { headers })
  } catch (error) {
    console.error('[buat] pustaka gagal dimuat:', describeError(error))
    return Response.json({ error: t('message1') }, { status: 500, headers })
  }
}
