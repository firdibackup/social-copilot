import { isUuid } from '@/lib/params'
import { answer, readBody, text } from '@/lib/video/api'
import { listLibrary, startVideoUpload, videoMediaByIds } from '@/lib/video/media'

/** `?ids=` reads those files, for following one that is being prepared; else the whole library, newest first. */
export const GET = (request: Request) => answer(request, async (scope) => {
  const query = new URL(request.url).searchParams
  if (query.has('ids')) return { media: await videoMediaByIds(scope.userId, (query.get('ids') ?? '').split(',').filter(isUuid).slice(0, 100)) }
  return { media: await listLibrary(scope) }
})

/** First step of an upload: the answer's link takes the file straight to Storage. */
export const POST = (request: Request) => answer(request, async (scope) => {
  const { name, type, bytes, recorded } = await readBody(request)
  return startVideoUpload(scope, { name: text(name, 300), type: text(type, 100), bytes: typeof bytes === 'number' && Number.isSafeInteger(bytes) ? bytes : 0, recorded: recorded === true })
})
