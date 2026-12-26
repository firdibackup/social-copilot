import { answer, readBody, uuid } from '@/lib/video/api'
import { requestReelPost } from '@/lib/video/requests'

/** A draft post of the last render, or a scheduled one when the owner picked a time. */
export const POST = (request: Request, { params }: RouteContext<'/api/video/projects/[id]/post'>) => answer(request, async (scope) =>
  requestReelPost(scope, uuid((await params).id, 'project_missing'), await readBody(request)))
