import { answer, readBody, uuid } from '@/lib/video/api'
import { VIDEO_MAX_MS } from '@/lib/video/doc'
import { VideoError } from '@/lib/video/error'
import { cleanTitle, deleteVideoProject, getVideoProject, saveVideoProject, updateVideoProject } from '@/lib/video/projects'
import { docEndMs } from '@/lib/video/timeline'
import { parseVideoDoc } from '@/lib/video/validate'

type Context = RouteContext<'/api/video/projects/[id]'>
const CAPTION_MAX = 5000

export const GET = (request: Request, { params }: Context) => answer(request, async (scope) =>
  ({ project: await getVideoProject(scope, uuid((await params).id, 'project_missing')) }))

/** Saves the document when nobody saved since `revision`; else `conflict`, and nothing is written. */
export const PUT = (request: Request, { params }: Context) => answer(request, async (scope) => {
  const id = uuid((await params).id, 'project_missing')
  const { revision, doc } = await readBody(request)
  if (!Number.isInteger(revision)) throw new VideoError('invalid_doc', 'revisi')
  const parsed = parseVideoDoc(doc)
  if (docEndMs(parsed) > VIDEO_MAX_MS) throw new VideoError('over_limit')
  const next = await saveVideoProject(scope, id, revision as number, parsed)
  if (next === null) throw new VideoError('conflict')
  return { revision: next }
})

export const PATCH = (request: Request, { params }: Context) => answer(request, async (scope) => {
  const id = uuid((await params).id, 'project_missing')
  const { title, caption } = await readBody(request)
  const name = typeof title === 'string' ? cleanTitle(title) : ''
  await updateVideoProject(scope, id, { ...(name && { title: name }), ...(typeof caption === 'string' && { caption: caption.slice(0, CAPTION_MAX) }) })
  return { ok: true }
})

export const DELETE = (request: Request, { params }: Context) => answer(request, async (scope) => {
  await deleteVideoProject(scope, uuid((await params).id, 'project_missing'))
  return { ok: true }
})
