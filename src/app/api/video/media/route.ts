import { listAssets } from '@/lib/assets'
import { isUuid } from '@/lib/params'
import { answer, readBody, text } from '@/lib/video/api'
import { listVideoMedia, startVideoUpload, videoMediaByIds } from '@/lib/video/media'

/** `?ids=` reads those files, for following one that is being prepared; `?dari=aset` the photos of the Aset page; else the video library. */
export const GET = (request: Request) => answer(request, async (scope) => {
  const query = new URL(request.url).searchParams
  if (query.has('ids')) return { media: await videoMediaByIds(scope.userId, (query.get('ids') ?? '').split(',').filter(isUuid).slice(0, 100)) }
  if (query.get('dari') === 'aset') return { media: await videoMediaByIds(scope.userId, (await listAssets(scope.userId, scope.accountId)).map((asset) => asset.id)) }
  return { media: await listVideoMedia(scope) }
})

/** First step of an upload: the answer's link takes the file straight to Storage. */
export const POST = (request: Request) => answer(request, async (scope) => {
  const { name, type, bytes, recorded } = await readBody(request)
  return startVideoUpload(scope, { name: text(name, 300), type: text(type, 100), bytes: typeof bytes === 'number' && Number.isSafeInteger(bytes) ? bytes : 0, recorded: recorded === true })
})
