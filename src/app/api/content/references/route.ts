import { getTranslations } from 'next-intl/server'
import { listCaptions } from '@/lib/analytics'
import { requireAccount } from '@/lib/auth'
import { getBrandVisual, listReferences } from '@/lib/brand'
import { templateStyleForBrand } from '@/lib/design-styles'
import { describeError } from '@/lib/errors'
import { withTitles } from '@/lib/reference-titles'
import { listTemplatePacks } from '@/lib/templates'

/** Loaded by the Acuan panel, not with the editor: it signs a URL for every reference image and template pack. */
export async function GET() {
  const t = await getTranslations('editor.routereferences')

  const { userId, accountId } = await requireAccount()
  const headers = { 'cache-control': 'private, no-store' }
  try {
    const [groups, packs, brand] = await Promise.all([listReferences(userId, accountId), listTemplatePacks(), getBrandVisual(userId, accountId)])
    // A name is a help, not a need: without the captions the posts show their cover and number of slides.
    const captions = await listCaptions(userId, accountId, groups.flatMap((group) => (group.source === 'instagram' && group.permalink ? [group.permalink] : []))).catch(() => [])
    return Response.json({ groups: withTitles(groups, captions), packs, style: templateStyleForBrand(brand) }, { headers })
  } catch (error) {
    console.error('[buat] referensi gagal dimuat:', describeError(error))
    return Response.json({ error: t('message1') }, { status: 500, headers })
  }
}
