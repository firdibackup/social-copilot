import { answer, readBody, uuid } from '@/lib/video/api'
import { requestSaveScript, requestScript } from '@/lib/video/requests'

type Context = RouteContext<'/api/video/projects/[id]/script'>

/** Keeps what the owner changed in the script. */
export const PUT = (request: Request, { params }: Context) => answer(request, async (scope) => {
  await requestSaveScript(scope, uuid((await params).id, 'project_missing'), await readBody(request))
  return { ok: true }
})

/** Buat ulang. */
export const POST = (request: Request, { params }: Context) => answer(request, async (scope) =>
  ({ jobId: await requestScript(scope, uuid((await params).id, 'project_missing'), await readBody(request)) }))
