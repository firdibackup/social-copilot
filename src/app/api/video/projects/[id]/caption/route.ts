import { getLocale } from 'next-intl/server'
import { answer, readBody, uuid } from '@/lib/video/api'
import { captionCost, writeReelCaption } from '@/lib/video/caption-ai'
import { resolveLocale } from '@/i18n/locale-config'

type Context = RouteContext<'/api/video/projects/[id]/caption'>

/** Writes, polishes or corrects the caption. The answer only fills the box the owner can still change, with what the next one costs. */
export const POST = (request: Request, { params }: Context) => answer(request, async (scope) => {
  const id = uuid((await params).id, 'project_missing')
  const caption = await writeReelCaption(scope, id, await readBody(request), resolveLocale(await getLocale()))
  return { caption, captionCost: await captionCost(scope.userId, id) }
})
