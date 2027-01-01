import { answer, uuid } from '@/lib/video/api'
import { COVER_MAX_BYTES, readCoverChoice, removeCover, saveCover } from '@/lib/video/cover-store'
import { VideoError } from '@/lib/video/error'

type Context = RouteContext<'/api/video/projects/[id]/cover'>

/** The cover the browser drew from a template, with what it was made from. */
export const POST = (request: Request, { params }: Context) => answer(request, async (scope) => {
  const id = uuid((await params).id, 'project_missing')
  // Said before the body is read, so one that is far too large is never taken in.
  if (!(Number(request.headers.get('content-length')) <= COVER_MAX_BYTES)) throw new VideoError('too_big')
  const form = await request.formData().catch(() => { throw new VideoError('bad_file') })
  const file = form.get('file')
  if (!(file instanceof Blob) || !file.size) throw new VideoError('bad_file')
  if (file.size > COVER_MAX_BYTES) throw new VideoError('too_big')
  return { cover: await saveCover(scope, id, readCoverChoice(form.get('look')), new Uint8Array(await file.arrayBuffer())) }
})

/** Back to a frame of the video. */
export const DELETE = (request: Request, { params }: Context) => answer(request, async (scope) => {
  await removeCover(scope, uuid((await params).id, 'project_missing'))
  return {}
})
