import { answer, readBody, uuid } from '@/lib/video/api'
import { requestReel } from '@/lib/video/requests'

type Context = RouteContext<'/api/video/projects/[id]/script/approve'>

/** Setuju, buat video. */
export const POST = (request: Request, { params }: Context) => answer(request, async (scope) =>
  ({ jobId: await requestReel(scope, uuid((await params).id, 'project_missing'), await readBody(request)) }))
