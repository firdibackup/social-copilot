import { getTranslations } from 'next-intl/server'
import { requireAccount } from '@/lib/auth'
import { getBrandVisual, listReferences } from '@/lib/brand'
import { pickRandom } from '@/lib/brand-options'
import { templateStyleForBrand } from '@/lib/design-styles'
import { describeError } from '@/lib/errors'
import { startingReference } from '@/lib/template-options'
import { listTemplatePacks } from '@/lib/templates'

/**
 * Loaded by the Acuan panel, not with the editor: it signs a URL for every reference image and template pack.
 * `starting` is the Acuan a new post starts with (see startingReference).
 */
export async function GET() {
  const t = await getTranslations('editor.routereferences')

  const { userId, accountId } = await requireAccount()
  const headers = { 'cache-control': 'private, no-store' }
  try {
    const [groups, packs, brand] = await Promise.all([listReferences(userId, accountId), listTemplatePacks(), getBrandVisual(userId, accountId)])
    const style = templateStyleForBrand(brand)
    const starting = startingReference(
      groups.map((group) => ({ id: group.id, source: group.source, slideCount: group.images.length })),
      packs,
      style,
      pickRandom,
      brand?.templatePack,
    )
    return Response.json({ groups, packs, style, starting }, { headers })
  } catch (error) {
    console.error('[buat] referensi gagal dimuat:', describeError(error))
    return Response.json({ error: t('message1') }, { status: 500, headers })
  }
}
