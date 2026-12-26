import { answer, uuid } from '@/lib/video/api'
import { deleteVideoMedia, finishVideoUpload } from '@/lib/video/media'

type Context = RouteContext<'/api/video/media/[id]'>

/** Second step of an upload: the file is in Storage and can be prepared. */
export const POST = (request: Request, { params }: Context) => answer(request, async (scope) => {
  await finishVideoUpload(scope, uuid((await params).id, 'asset_missing'))
  return { ok: true }
})

export const DELETE = (request: Request, { params }: Context) => answer(request, async ({ userId }) => {
  await deleteVideoMedia(userId, uuid((await params).id, 'asset_missing'))
  return { ok: true }
})
