import { answer, readBody, uuid } from '@/lib/video/api'
import { requestRender } from '@/lib/video/requests'

export const POST = (request: Request, { params }: RouteContext<'/api/video/projects/[id]/render'>) => answer(request, async (scope) =>
  ({ jobId: await requestRender(scope, uuid((await params).id, 'project_missing'), await readBody(request)) }))
